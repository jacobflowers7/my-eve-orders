// Preserve activity and cache controls when panels are opened and filtered.
const { run, check, summary } = require("./harness");

(async () => {
  const elements = {};
  const document = {
    querySelectorAll: () => [],
    getElementById: id => elements[id] ??= {
      value: "", innerHTML: "", style: {}, classList: { toggle() {}, add() {}, remove() {} },
      showModal() { this.open = true; },
      close() { this.open = false; },
    },
  };
  const result = await run(`
    await new Promise(resolve => setImmediate(resolve));
    ssoChars = [{ characterId: 1, characterName: "<Pilot>", scopes: ORDERS_SCOPES, stale: true }];
    updateSsoUI();
    ordersState.orders = [{ type_id: 34 }, { type_id: 35 }];
    saveOrderRules({globalPct:25,perItem:{35:12}});
    openPanel("pricing");
    const price = document.getElementById("orders-global-markup").value;
    const count = document.getElementById("markup-coverage").textContent;
    closePanel("pricing");
    ordersState.typeNames = { 34: "<Ore>", 35: "Pyerite" };
    ordersState.names = { 60000001: "<Station>" };
    idbTxAll = async () => [1,2,3].map(id => ({
      key: "1:" + id, transactionId: id, characterId: 1, typeId: id < 3 ? 34 : 35,
      date: "2026-01-0" + id, isBuy: id !== 2, quantity: 1, unitPrice: 5, locationId: 60000001,
    }));
    await openPurchaseHistory();
    const history = document.getElementById("purchase-history-body").innerHTML;
    const ids = () => phFilteredRows().map(o => o.transactionId).join();
    const newest = ids();
    setPhFilter("sort");
    const oldest = ids();
    setPhFilter("side","buy");
    setPhFilter("query","ore");
    const filtered = ids();
    closePurchaseHistory();
    return { price, count, history, newest, oldest, filtered };
  `, { document });
  check("pricing shows the saved default and skips overrides", result.price === 25 && result.count.includes("1 of 2"));
  check("stale roster entry prompts reconnect and escapes names",
        elements["sso-char-list"].innerHTML.includes("Reconnect") && elements["sso-char-list"].innerHTML.includes("&lt;Pilot&gt;"));
  check("history escapes names", ["Pilot", "Ore", "Station"].every(s => result.history.includes("&lt;" + s + "&gt;")));
  check("newest first is descending by date", result.newest === "3,2,1");
  check("oldest first reverses date order", result.oldest === "1,2,3");
  check("history text and side filters combine", result.filtered === "1");
  check("closing dialogs resets their open state", !elements.pricing.open && !elements["purchase-history-modal"].open);
  summary("support-panels");
})();
