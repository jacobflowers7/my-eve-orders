// tests/orders-export.test.js
// buildOrdersExportPlan is pure — no SheetJS calls — so the export's layout
// and formula strings are fully testable without loading the vendored library.
const { run, check, summary } = require("./harness");

(async () => {
  const r = await run(`
    return {
      colLetters: [0, 1, 25, 26].map(xlsxColLetter),      // A, B, Z, AA
      addr: xlsxAddr(0, 0),                                 // A1
      addrRow5col6: xlsxAddr(5, 6),                          // G6
      addrAbs: xlsxAddrAbs(2, 1),                            // $B$3
    };
  `);
  check("col letters: 0→A, 1→B, 25→Z, 26→AA", JSON.stringify(r.colLetters) === '["A","B","Z","AA"]');
  check("addr(0,0) is A1", r.addr === "A1");
  check("addr(5,6) is G6", r.addrRow5col6 === "G6");
  check("absolute addr uses $ on both parts", r.addrAbs === "$B$3");

  const r2 = await run(`
    const rules = { globalPct: 20, perItem: { 35: 50 } };
    const fees  = { brokerFee: 0.03, salesTax: 0.03 };
    const typeNames = { 34: "Tritanium", 35: "Pyerite" };
    const locNames  = { 60003760: "Jita IV - Moon 4" };

    const sell = { order_id: 1, type_id: 34, price: 130, volume_remain: 10, volume_total: 20,
                   is_buy_order: false, location_id: 60003760, characterName: "Alpha" };
    const buy  = { order_id: 2, type_id: 35, price: 90, volume_remain: 5, volume_total: 5,
                   is_buy_order: true, location_id: 60003760, characterName: "Alpha" };
    const noBasisSell = { order_id: 3, type_id: 34, price: 50, volume_remain: 1, volume_total: 1,
                          is_buy_order: false, location_id: 60003760, characterName: "Beta" };

    const rows = [
      { o: sell, ref: 100, bestRef: 105, avgCost: 100, basisState: "known" },
      { o: buy,  ref: 100, bestRef: null, avgCost: null, basisState: "unknown" },
      { o: noBasisSell, ref: 100, bestRef: null, avgCost: null, basisState: "unknown" },
      { o: sell, ref: 100, bestRef: 105, avgCost: 100, basisState: "known", vsBestState: "unreadable" },
      { o: sell, ref: null, bestRef: 105, avgCost: 100, basisState: "known", vsBestState: "beaten" },
      { o: sell, ref: 100, bestRef: 105, avgCost: 100, basisState: "partial" },
      { o: buy, ref: 100, bestRef: 105, avgCost: 100, basisState: "known" },
    ];

    const plan = buildOrdersExportPlan(rows, rules, fees, typeNames, locNames);
    const byCell = (r, c) => plan.formulas.find(x => x.r === r && x.c === c);
    return {
      header: plan.aoa[4],
      settingsRow: plan.aoa[2],
      sellDataRow: plan.aoa[5],
      buyDataRow: plan.aoa[6],
      noBasisRow: plan.aoa[7],
      // row 5 = sell (has global markup, no override) → markup formula present
      sellMarkupFormula: byCell(5, 12),
      // row 6 = buy with an override (type 35) → no markup formula, literal in AOA instead
      buyMarkupFormula: byCell(6, 12),
      sellTargetFormula: byCell(5, 13),
      buyTargetFormula: byCell(6, 13),
      unreadableRival: plan.aoa[8][10],
      unreadableTargetFormula: byCell(8, 13),
      noRefProjProfitFormula: byCell(9, 19),
      breakeven: rows.map((_, i) => byCell(5 + i, 20)?.f ?? plan.aoa[5 + i][20]),
      sellMarginFormula: byCell(5, 16),
      buyMarginFormula: byCell(6, 16),
      noBasisMarginFormula: byCell(7, 16),
      sellEstProfitFormula: byCell(5, 17),
      buyEstProfitFormula: byCell(6, 17),
      noBasisEstProfitFormula: byCell(7, 17),
      sellProjMarginFormula: byCell(5, 18),
      buyProjMarginFormula: byCell(6, 18),
      noBasisProjMarginFormula: byCell(7, 18),
      sellProjProfitFormula: byCell(5, 19),
      buyProjProfitFormula: byCell(6, 19),
      noBasisProjProfitFormula: byCell(7, 19),
      vsJitaFormula: byCell(5, 9),
      vsBestFormula: byCell(5, 11),
      deltaFormula: byCell(5, 14),
      impactFormula: byCell(5, 15),
    };
  `);

  check("breakeven is appended to the existing columns", JSON.stringify(r2.header) ===
    JSON.stringify(["Character","Item","Side","Station","Qty Remain","Qty Total","Your Price",
      "Avg Cost","Jita Ref","vs Jita %","Best Rival Offer","vs Best %","Markup %",
      "Target","Delta","Impact","Margin %","Est. Profit","Proj. Margin %","Proj. Profit","Breakeven price"]));
  check("settings row holds global markup and fees as percent values",
        JSON.stringify(r2.settingsRow) === '["Global Markup %",20,"Broker Fee %",3,"Sales Tax %",3]');

  check("sell row: static snapshot values", JSON.stringify(r2.sellDataRow.slice(0, 9)) ===
    JSON.stringify(["Alpha", "Tritanium", "Sell", "Jita IV - Moon 4", 10, 20, 130, 100, 100]));
  check("sell row includes the best rival offer", r2.sellDataRow[10] === 105);
  check("a missing rival price leaves the Excel comparison blank", r2.buyDataRow[10] === "");
  check("sell row: no per-item override → markup cell blank in AOA (formula fills it)", r2.sellDataRow[12] === "");
  check("buy row: per-item override → literal 50 in AOA, no formula for that cell",
        r2.buyDataRow[12] === 50 && r2.buyMarkupFormula === undefined);

  check("sell markup formula references the global settings cell", r2.sellMarkupFormula.f === "$B$3");
  const sell = r2.sellTargetFormula.f, buy = r2.buyTargetFormula.f;
  const sellJita = "ROUND(I6*(100+M6),MIN(0,3-INT(LOG10(I6*(100+M6)))))/100";
  const buyJita  = "ROUND(I7*(100-M7),MIN(0,3-INT(LOG10(I7*(100-M7)))))/100";
  check("only the solo branch depends on a positive marked-up Jita reference",
        sell.startsWith('IF(OR(K6="",K6<=0),IF(OR(I6="",I6<=0),"",IF(ROUND(I6*(100+M6),0)<=0,"",') &&
        buy.startsWith('IF(OR(K7="",K7<=0),IF(OR(I7="",I7<=0),"",IF(ROUND(I7*(100-M7),0)<=0,"",'));
  check("without competition the markup rounds to four significant digits with a one-cent tick floor",
        sell.includes(`"",${sellJita}))),`) && buy.includes(`"",${buyJita}))),`));
  const sellTick = "MAX(0,ROUNDUP(LOG10(ROUND(K6*100,0)),0)-4)";
  const buyTick = "MAX(0,INT(LOG10(ROUND(K7*100,0)))-3)";
  check("a sell steps one tick below the rival and blanks at the one-cent floor or beyond safe cents",
        sell.endsWith(`,IF(OR(K6<=0.01,K6>90071992547409),"",(ROUNDUP(ROUND(K6*100,0),-${sellTick})-10^${sellTick})/100))`));
  const nextBid = `(ROUNDDOWN(ROUND(K7*100,0),-${buyTick})+10^${buyTick})/100`;
  check("a buy steps one full tick above the rival regardless of Jita",
        buy.endsWith(`,IF(${nextBid}>90071992547409,"",${nextBid}))`));
  check("an unreadable market suppresses stale rivals and the Jita fallback",
        r2.unreadableRival === "" && r2.unreadableTargetFormula.f.startsWith('IF(OR(K9="",K9<=0),"",'));
  check("a sell with a rival can project profit even with no Jita reference",
        r2.noRefProjProfitFormula.f.includes('N10=""') && !r2.noRefProjProfitFormula.f.includes('I10'));
  check("target and next bid stay within the app's safe integer range in cents",
        sell.includes(`${sellJita}>90071992547409`) && (buy.match(/>90071992547409/g) || []).length === 2);
  check("sell margin (known basis) references fee cells", r2.sellMarginFormula.f.includes("$D$3") && r2.sellMarginFormula.f.includes("$F$3"));
  // The sheet must blank the same cells the app blanks. deriveOrderRow suppresses
  // sell margin when there's no Jita ref or a non-positive avg cost, so the
  // formula has to guard the ref cell (I) and H<=0 — otherwise the export shows a
  // margin the app itself reports as n/a, or #DIV/0! on a zero basis.
  check("sell margin blanks when the Jita ref cell is empty", r2.sellMarginFormula.f.includes('I6=""'));
  check("sell margin blanks on a non-positive avg cost", r2.sellMarginFormula.f.includes("H6<=0"));
  check("buy margin needs no cost basis, just a positive reference", r2.buyMarginFormula.f === 'IF(OR(I7="",I7<=0),"",(I7-G7)/I7*100)');
  check("no-basis sell gets a literal n/a, not a formula", r2.noBasisRow[16] === "n/a" && r2.noBasisMarginFormula === undefined);
  check("sell est. profit (known basis) is net proceeds minus avg cost, times qty remain",
        r2.sellEstProfitFormula.f === 'IF(OR(G6="",H6="",H6<=0,I6=""),"",((G6*(1-$D$3/100-$F$3/100))-H6)*E6)');
  check("buy orders get no est. profit — nothing has been sold", r2.buyEstProfitFormula === undefined && r2.buyDataRow[17] === "");
  check("no-basis sell gets a literal n/a for est. profit too", r2.noBasisRow[17] === "n/a" && r2.noBasisEstProfitFormula === undefined);
  // Projections use Target (N) even if a rival is the only price source.
  check("sell proj. margin (known basis) uses Target instead of Your Price",
        r2.sellProjMarginFormula.f === 'IF(OR(N6="",H6="",H6<=0),"",((N6*(1-$D$3/100-$F$3/100))-H6)/H6*100)');
  check("sell proj. profit (known basis) uses Target instead of Your Price",
        r2.sellProjProfitFormula.f === 'IF(OR(N6="",H6="",H6<=0),"",((N6*(1-$D$3/100-$F$3/100))-H6)*E6)');
  check("buy orders get no proj. margin/profit — nothing has been sold",
        r2.buyProjMarginFormula === undefined && r2.buyProjProfitFormula === undefined &&
        r2.buyDataRow[18] === "" && r2.buyDataRow[19] === "");
  check("no-basis sell gets a literal n/a for proj. margin/profit too",
        r2.noBasisRow[18] === "n/a" && r2.noBasisRow[19] === "n/a" &&
        r2.noBasisProjMarginFormula === undefined && r2.noBasisProjProfitFormula === undefined);
  check("vs Jita % formula is direction-agnostic (price vs ref)", r2.vsJitaFormula.f === 'IF(OR(I6="",I6<=0),"",(G6-I6)/I6*100)');
  check("vs Best % formula references the best-offer column", r2.vsBestFormula.f === 'IF(OR(K6="",K6<=0),"",(G6-K6)/K6*100)');
  check("delta formula rounds target minus price to cents", r2.deltaFormula.f === 'IF(N6="","",ROUND(N6-G6,2))');
  check("impact formula is abs(delta) times qty remain", r2.impactFormula.f === 'IF(O6="","",ABS(O6)*E6)');
  const [known, buyUnknown, unknown, unreadable, noRef, partial, buyKnown] = r2.breakeven;
  check("breakeven stays blank for buys and incomplete costs", [buyUnknown, unknown, partial, buyKnown].every(v => v === ""));
  check("breakeven guards invalid costs, fees and prices outside safe cents",
        known?.includes('OR(H6="",H6<=0,$D$3<0,$F$3<0,$D$3+$F$3>=100)') && known.includes(">90071992547409"));
  const gross = "H6/(1-$D$3/100-$F$3/100)";
  const magnitude = `INT(LOG10(${gross}))`;
  check("breakeven preserves exact ticks and rounds fractional ticks upward at EVE precision",
        known?.includes(`ROUNDUP(ROUND(${gross},13-${magnitude}),MIN(2,3-${magnitude}))`));
  check("breakeven is per unit and independent of Jita, markup and rival data",
        known && !/[EGIKMN]6/.test(known) && unreadable === known.replaceAll("H6", "H9") && noRef === known.replaceAll("H6", "H10"));
  summary("orders-export");
})();
