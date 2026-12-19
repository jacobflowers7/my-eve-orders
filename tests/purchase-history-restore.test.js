// Exercise the file picker through commit and reload, including the bundled
// SheetJS reader and writer. No browser profile or EVE account is involved.
const fs = require("fs");
const path = require("path");
const { run, check, summary } = require("./harness");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const lib = html.match(/<script id="xlsx-lib">([\s\S]*?)<\/script>/)[1];
global.XLSX = new Function("module", "exports", lib + "\nreturn XLSX;")();

// Keep writes pending until the transaction completes. Failed transactions
// expose none of the pending records, even when a put() succeeded earlier.
function storage(failure) {
  const stores = { walletTx: new Map(), costBaseline: new Map() };
  return {
    stores,
    close() {},
    transaction(names, mode) {
      const writes = [];
      const tx = {
        objectStore(name) {
          if (![names].flat().includes(name)) throw new Error("Store outside transaction");
          return {
            put(row) {
              if (failure === "put" && name === "costBaseline") throw new Error("Cannot save average");
              writes.push(() => stores[name].set(row.key, row));
            },
            getAll() { return { result: [...stores[name].values()] }; },
          };
        },
        abort() { tx.aborted = true; },
      };
      setImmediate(() => {
        if (tx.aborted || (mode === "readwrite" && failure === "abort")) return tx.onabort?.();
        if ((mode === "readwrite" && failure === "error") || (mode === "readonly" && failure === "read")) {
          tx.error = new Error("Storage failed");
          return tx.onerror?.();
        }
        writes.forEach(commit => commit());
        tx.oncomplete?.();
      });
      return tx;
    },
  };
}

const fixture = `
  await new Promise(resolve => setImmediate(resolve)); // finish startup before substituting storage
  const rows = [1, 2].map(i => ({
    key: "11:" + i, characterId: 11, transactionId: i, typeId: 34,
    date: "2026-08-10T12:00:00Z", quantity: 2, unitPrice: 5, isBuy: true,
    locationId: 1029384756110 + i,
  }));
  const oldOrders = [["Item", "Avg Cost"], ["Tritanium", 77], ["Pyerite", 88]];
  const baseline = parseCostBaselineFromOrders(oldOrders);
  ordersState.typeNames = { 34: "Tritanium", 35: "Pyerite" };
  const backup = buildPurchaseHistoryExport(rows, {}, null, baseline);
  const file = { name: "backup.json", text: async () => JSON.stringify(backup) };
`;

(async () => {
  // A missing onabort handler could otherwise leave an unresolved promise
  // with no active Node handles, exiting the test with status 0.
  setTimeout(() => { throw new Error("Restore did not settle"); }, 5000);
  const basis = await run(fixture + `
    const apply = ledger => applyCostBaseline(computeCostBasis(ledger), baseline, ordersState.typeNames);
    return { empty: apply([]), sells: apply([{...rows[0], isBuy: false}]), live: apply(rows) };
  `);
  check("an empty ledger can price an active order from an older export",
        basis.empty[34]?.avgCost === 77 && basis.empty[34].fromBaseline && basis.empty[34].unitsOnHand === 0);
  check("a sell-only ledger can use the imported average", basis.sells[34]?.avgCost === 77);
  check("a real average takes precedence over a matching import",
        basis.live[34].avgCost === 5 && !basis.live[34].fromBaseline);

  const messages = [];
  global.alert = message => messages.push(message);
  for (const failure of ["unavailable", "error", "abort", "put", "read"]) {
    messages.length = 0;
    global.testDB = failure === "unavailable" ? null : storage(failure);
    const ledger = await run(fixture + `
      if (testDB) idbOpen = async () => testDB;
      ordersState.ledger = [{key:"original"}];
      await handlePurchaseHistoryFile({files: [file]});
      return ordersState.ledger;
    `);
    check(failure + " prevents a successful restore message",
          messages.length === 1 && messages[0].startsWith(failure === "read" ? "History saved" : "Could not import"));
    check(failure + " preserves the last loaded history", ledger[0]?.key === "original");
    if (failure === "put")
      check("failure saving averages also rolls back the transactions", testDB.stores.walletTx.size === 0);
  }

  messages.length = 0;
  global.testDB = storage();
  const restored = await run(fixture + `
    idbOpen = async () => testDB;
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, purchaseHistoryWorksheet(rows), "Purchase History");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(oldOrders), "My Orders");
    const bytes = XLSX.write(wb, {type: "array", bookType: "xlsx"});
    await handlePurchaseHistoryFile({files: [{name:"backup.xlsx", arrayBuffer: async () => bytes}]});
    return { ids: ordersState.ledger.map(r => r.locationId), basis: ordersState.basis };
  `);
  check("XLSX bytes round-trip distinct 13-digit structure IDs",
        JSON.stringify(restored.ids) === "[1029384756111,1029384756112]");
  check("the workbook restores both real purchases and fallback averages before reporting success",
        restored.basis[34]?.avgCost === 5 && restored.basis[35]?.avgCost === 88 &&
        messages.length === 1 && messages[0].includes("Import complete"));

  messages.length = 0;
  global.testDB = storage();
  const averagesOnly = await run(fixture + `
    idbOpen = async () => testDB;
    backup.transactions = [];
    await handlePurchaseHistoryFile({files: [file]});
    let downloaded;
    downloadJsonFile = (name, text) => { downloaded = JSON.parse(text); };
    await exportPurchaseHistoryJson();
    return downloaded;
  `);
  check("a backup containing only recovered averages can be restored and backed up again",
        averagesOnly?.transactions.length === 0 && averagesOnly.costBaseline[0].avgCost === 77);

  global.testDB = storage("abort");
  const sync = await run(fixture + `
    idbOpen = async () => testDB;
    ssoChars = [{characterId: 11, characterName: "Alpha", scopes: [WALLET_SCOPE]}];
    localStorage.setItem(WALLET_GAPS_KEY, JSON.stringify({11: [201]}));
    fetchWalletTxPages = async (_, __, fromId) => ({ rows: fromId ? [] : rows, complete: true });
    const out = await syncAllWalletTx();
    return { ...out, gaps: JSON.parse(localStorage.getItem(WALLET_GAPS_KEY)) };
  `);
  check("a failed sync write keeps fetched data visible with a warning",
        sync.ledger.length === 2 && sync.warnings.some(w => w.includes("could not be saved")));
  check("a failed sync write does not advance the persisted resume point", sync.gaps[11]?.[0] === 201);

  messages.length = 0;
  global.testDB = storage("read");
  const panel = await run(fixture + `
    idbOpen = async () => testDB;
    const body = {};
    const getElement = document.getElementById;
    document.getElementById = id => id === "purchase-history-body" ? body : getElement(id);
    await openPurchaseHistory();
    await exportPurchaseHistoryJson();
    await exportPurchaseHistoryExcel();
    return body.textContent;
  `);
  check("the history panel distinguishes failed reads from empty history", panel.includes("Could not read"));
  check("both backup actions report failed reads", messages.length === 2 && messages.every(m => m.includes("Could not read")));

  summary("purchase-history-restore");
})();
