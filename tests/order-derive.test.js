// tests/order-derive.test.js
// Markup resolution + the one place margin math lives.
const { run, check, summary } = require("./harness");

(async () => {
  const r = await run(`
    // Rules: persistence + override resolution
    saveOrderRules({ globalPct: 20, perItem: { 35: 50 } });
    const rules = loadOrderRules();

    const fees = { brokerFee: 0.03, salesTax: 0.03 };   // fractions, currentFees() shape
    const sell = { is_buy_order: false, price: 130, volume_remain: 10, type_id: 34 };
    const buy  = { is_buy_order: true,  price: 90,  volume_remain: 10, type_id: 34 };
    const basis = { unitsOnHand: 100, totalCost: 10000, avgCost: 100, partial: false };
    const withCost = (avgCost, feeRates = { brokerFee: .03, salesTax: .036 }) =>
      deriveOrderRow({ ...sell, price: 100, volume_remain: 1000 }, {avgCost}, 100, rules, feeRates, 100.1, true);

    return {
      exact: withCost(93.4),
      breakPrices: [0.00934, 4.5, 93.4, 93.401, 934000, 54700000].map(c => withCost(c).breakeven),
      invalidCost: [0, -1, null, Infinity, NaN].map(c => withCost(c).breakeven),
      invalidFees: withCost(100, {brokerFee: .4, salesTax: .6}).breakeven,
      globalPct:   resolveMarkupPct(rules, 34),
      overridePct: resolveMarkupPct(rules, 35),
      sellRow:  deriveOrderRow(sell, basis, 100, rules, fees, null, true),
      buyRow:   deriveOrderRow(buy,  basis, 100, rules, fees, null, true),
      partial:  deriveOrderRow(sell, { ...basis, partial: true }, 100, rules, fees, null, true),
      unknown:  deriveOrderRow(sell, undefined, 100, rules, fees, null, true),
      noRef:    deriveOrderRow(sell, basis, null, rules, fees, null, true),
      zeroFees: deriveOrderRow(sell, basis, 100, rules, { brokerFee: 0, salesTax: 0 }, null, true),
      belowRef: deriveOrderRow({ ...sell, price: 90 }, basis, 100, rules, fees),
      // Rival pricing changes the target without changing the Jita reference.
      // It is the best RIVAL offer: our own orders are filtered out upstream,
      // so any value here belongs to another player. The 7th param says whether
      // the station's book could be read at all.
      beaten:     deriveOrderRow(sell, basis, 100, rules, fees, 110, true),
      sellAtBest: deriveOrderRow(sell, basis, 100, rules, fees, 130, true),   // rival on our exact price
      buyAtBest:  deriveOrderRow({ ...buy, price: 130 }, basis, 100, rules, fees, 130, true),
      buyOutbid:  deriveOrderRow({ ...buy, price: 130 }, basis, 100, rules, fees, 140, true),
      winning:    deriveOrderRow(sell, basis, 100, rules, fees, 150, true),   // cheapest, by 13.3%
      noBestRef:  deriveOrderRow(sell, basis, 100, rules, fees, null, false),
      // No rival offer, but the book WAS readable: nobody else is listed here.
      soloSell:   deriveOrderRow(sell, basis, 100, rules, fees, null, true),
      soloBuy:    deriveOrderRow({ ...buy, price: 130 }, basis, 100, rules, fees, null, true),
      stale:      deriveOrderRow(sell, basis, 100, rules, fees, 110, false),
      override:   deriveOrderRow({ ...sell, type_id: 35 }, basis, 100, rules, fees, 140, true),
      floor:      deriveOrderRow(sell, basis, 100, rules, fees, 0.01, true),
      noJita:     deriveOrderRow(sell, basis, null, rules, fees, 110, true),
      invalid:    deriveOrderRow(buy, basis, 100, { ...rules, globalPct: 100 }, fees, 90, true),
      competitiveBuy: deriveOrderRow(buy, basis, 100, rules, fees, 75, true),
      archAngel: deriveOrderRow({ ...sell, price: 6900 }, basis, 1165, rules, fees, 6897, true),
      noBenchmarkBid: deriveOrderRow(buy, null, null, rules, fees, 99.99, true),
      equalBenchmark: deriveOrderRow(sell, basis, 100, rules, fees, 120.1, true),
      soloOverride: deriveOrderRow({ ...sell, type_id: 35 }, basis, 100, rules, fees, null, true),
      ticks: [0.02, 5.63, 99.99, 100, 1000, 1000000, 64250000, 428900000, 1e13].map(price => [
        deriveOrderRow(sell, basis, price, rules, fees, price, true).target,
        deriveOrderRow(buy, basis, price, rules, fees, price, true).target,
      ]),
      rounded: [99.995, 108.04, 108.05, 12345678, 999950].map(price =>
        deriveOrderRow(sell, null, price, { ...rules, globalPct: 0 }, fees, null, true).target),
      roundedTie: deriveOrderRow(sell, basis, 99.99, rules, fees, 120, true),
    };
  `);

  check("global markup resolves", r.globalPct === 20);
  check("breakeven divides cost by the retained share and rounds up to the next market tick",
        r.sellRow.breakeven === 106.4 && r.zeroFees.breakeven === 100);
  check("breakeven is per unit and independent of rival, Jita, markup and market availability",
        [r.beaten, r.noJita, r.override, r.noBestRef, r.noRef].every(row => row.breakeven === 106.4));
  check("valid price ceiling works on both sides of a tick boundary and at high values",
        JSON.stringify(r.breakPrices) === "[0.01,4.82,100,100.1,1000000,58570000]");
  check("an exact breakeven tick produces no false loss from floating point error",
        r.exact.breakeven === 100 && r.exact.projEstProfit === 0 && r.exact.estProfit === 0);
  check("buy orders and partial or unknown costs have no breakeven",
        [r.buyRow, r.partial, r.unknown].every(row => row.breakeven === null));
  check("invalid costs and fees cannot produce a breakeven figure",
        r.invalidCost.every(value => value === null) && r.invalidFees === null);
  check("per-item override wins", r.overridePct === 50);
  check("losing markup undercuts the rival and keeps its Jita comparison",
        r.beaten.jitaTarget === 120 && r.beaten.target === 109.9);
  check("delta and impact use the actual copy price", r.beaten.delta === -20.1 && r.beaten.impact === 201);
  check("profit and margin use the actual copy price after fees",
        Math.abs(r.beaten.projEstProfit - 33.06) < 1e-9 && Math.abs(r.beaten.projMarginPct - 3.306) < 1e-9);
  check("outbid buy steps above the rival", r.buyOutbid.jitaTarget === 80 && r.buyOutbid.target === 140.1);
  check("Arch Angel EMP M copies 6896 even with a 1398 Jita target",
        r.archAngel.target === 6896 && r.archAngel.jitaTarget === 1398 &&
        r.archAngel.delta === -4 && r.archAngel.impact === 40);
  check("take just one tick even when markup beats the rival by more",
        r.winning.target === 149.9 && r.competitiveBuy.target === 75.01);
  check("a Jita target that wins by exactly one tick needs no further change", r.equalBenchmark.target === 120);
  check("item overrides feed the same competition check", r.override.jitaTarget === 150 && r.override.target === 139.9);
  check("only solo orders follow Jita and item overrides",
        r.soloBuy.target === 80 && r.soloSell.target === 120 && r.soloOverride.target === 150);
  check("an unreadable book never creates a copy price or delta",
        r.stale.target === null && r.stale.delta === null && r.noBestRef.target === null);
  check("a rival sets the price even with no usable Jita benchmark",
        r.noJita.target === 109.9 && r.noBenchmarkBid.target === 100 && r.invalid.target === 90.01 &&
        r.noJita.jitaTarget == null && r.invalid.jitaTarget == null);
  check("projected sell profit needs a cost and a target but no Jita reference",
        Math.abs(r.noJita.projEstProfit - 33.06) < 1e-9 && Math.abs(r.noJita.projMarginPct - 3.306) < 1e-9);
  check("no lower tick leaves current profit intact and target projections blank",
        r.floor.target === null && r.floor.delta === null && r.floor.impact === 0 &&
        r.floor.projEstProfit === null && r.floor.projMarginPct === null && r.floor.estProfit > 0);
  check("valid steps change on the correct side of powers of ten", JSON.stringify(r.ticks) === JSON.stringify([
    [0.01, 0.03], [5.62, 5.64], [99.98, 100], [99.99, 100.1], [999.9, 1001],
    [999900, 1001000], [64240000, 64260000], [428800000, 429000000], [9999000000000, 10010000000000],
  ]));
  check("Jita calculations round to a valid market price", JSON.stringify(r.rounded) === "[100,108,108.1,12350000,1000000]");
  check("rounding to a tie triggers one more tick", r.roundedTie.jitaTarget === 120 && r.roundedTie.target === 119.9);

  // sell: target = 100*1.2 = 120; delta = 120-130 = -10; impact = 100
  // net = 130*(1-0.06) = 122.2; margin = (122.2-100)/100*100 = 22.2
  check("sell target from ref*(1+markup)", r.sellRow.target === 120);
  check("sell delta", r.sellRow.delta === -10);
  check("impact = |delta|*qty", r.sellRow.impact === 100);
  check("sell margin net of fees", Math.abs(r.sellRow.marginPct - 22.2) < 1e-9);
  check("zero fees give gross margin", Math.abs(r.zeroFees.marginPct - 30) < 1e-9);
  // estProfit = (net - avgCost) * qty = (122.2 - 100) * 10 = 222
  check("sell est. profit = (net - avgCost) * qty remain", Math.abs(r.sellRow.estProfit - 222) < 1e-9);
  // projected: at Target (120) instead of price (130) — net = 120*0.94 = 112.8;
  // projMargin = (112.8-100)/100*100 = 12.8; projProfit = (112.8-100)*10 = 128
  check("sell proj. margin uses Target instead of actual price", Math.abs(r.sellRow.projMarginPct - 12.8) < 1e-9);
  check("sell proj. profit uses Target instead of actual price", Math.abs(r.sellRow.projEstProfit - 128) < 1e-9);
  // zero fees: net = target = avgCost*(1+markup) exactly, so proj. margin reduces to markup %
  check("zero fees: proj. margin equals markup % exactly", Math.abs(r.zeroFees.projMarginPct - 20) < 1e-9);

  // buy: target = 100*0.8 = 80; delta = 80-90 = -10; margin = (100-90)/100*100 = 10 (under ref = good)
  check("buy target from ref*(1-markup)", r.buyRow.target === 80);
  check("buy margin = % under reference", r.buyRow.marginPct === 10);
  check("buy orders get no est. profit — nothing has been sold", r.buyRow.estProfit === null);
  check("buy orders get no proj. margin/profit either", r.buyRow.projMarginPct === null && r.buyRow.projEstProfit === null);

  check("partial basis suppresses margin", r.partial.marginPct === null && r.partial.basisState === "partial");
  check("partial basis suppresses est. profit too", r.partial.estProfit === null);
  check("partial basis suppresses proj. margin/profit too", r.partial.projMarginPct === null && r.partial.projEstProfit === null);
  check("unknown basis: n/a margin, avgCost null", r.unknown.marginPct === null &&
        r.unknown.avgCost === null && r.unknown.basisState === "unknown");
  check("unknown basis: est. profit also null", r.unknown.estProfit === null);
  check("unknown basis: proj. margin/profit also null", r.unknown.projMarginPct === null && r.unknown.projEstProfit === null);
  check("no ref: target/delta/margin all null, still listed", r.noRef.target === null &&
        r.noRef.delta === null && r.noRef.marginPct === null && r.noRef.impact === 0);
  check("no ref: est. profit also null", r.noRef.estProfit === null);
  check("no ref: proj. margin/profit also null", r.noRef.projMarginPct === null && r.noRef.projEstProfit === null);

  // vsJitaPct: current price vs Jita ref, direction-agnostic, no cost-basis dependency —
  // price=130, ref=100 → (130-100)/100*100 = 30 (priced 30% above Jita)
  check("vsJitaPct: price above ref is positive", r.sellRow.vsJitaPct === 30);
  check("vsJitaPct: price below ref is negative", r.belowRef.vsJitaPct === -10);
  check("vsJitaPct: needs no cost basis (unknown basis still populates)", r.unknown.vsJitaPct === 30);
  check("vsJitaPct: null when ref is missing", r.noRef.vsJitaPct === null);

  // vsBestPct: price=130, bestRef=110 → (130-110)/110*100 = 18.18...
  check("vsBestPct computed from bestRef, not the Jita ref", Math.abs(r.beaten.vsBestPct - 18.1818) < 1e-3);
  // bestRef is the best RIVAL offer, so landing on exactly 0 means a competitor
  // is sitting on our exact price — a tie, which is not a win.
  check("vsBestPct: sell level with a rival is exactly 0", r.sellAtBest.vsBestPct === 0);
  check("vsBestPct: buy level with a rival is exactly 0", r.buyAtBest.vsBestPct === 0);
  // Buys read negative when beaten — someone is bidding above us.
  check("vsBestPct: outbid buy is negative", Math.abs(r.buyOutbid.vsBestPct - (-7.1428)) < 1e-3);
  check("vsBestPct: a beaten sell reads positive", r.beaten.vsBestPct > 0);
  // Winning carries the headroom now: 130 against a rival at 150 → -13.3%
  check("vsBestPct: a winning sell reads negative — that is our headroom",
        Math.abs(r.winning.vsBestPct - (-13.3333)) < 1e-3);
  check("vsBestPct: null when bestRef missing (station book unreadable)", r.noBestRef.vsBestPct === null);
  check("vsBestPct: omitted bestRef arg is also null, doesn't crash", r.belowRef.vsBestPct === null);

  // vsBestState: the five states the column renders from, decided here so the
  // render and the export cannot drift apart.
  check("vsBestState: beaten when a rival is ahead of us", r.beaten.vsBestState === "beaten");
  check("vsBestState: tied when a rival sits on our exact price", r.sellAtBest.vsBestState === "tied");
  check("vsBestState: tied on the buy side too", r.buyAtBest.vsBestState === "tied");
  check("vsBestState: beaten when outbid", r.buyOutbid.vsBestState === "beaten");
  check("vsBestState: winning when we are ahead of every rival", r.winning.vsBestState === "winning");
  check("vsBestState: solo when a readable book holds no rival", r.soloSell.vsBestState === "solo");
  check("vsBestState: unreadable when the station's book can't be read",
        r.noBestRef.vsBestState === "unreadable");

  // isSolo: distinguishes "nobody else is here" from "best against real rivals"
  check("isSolo: true when a readable book holds no rival order", r.soloSell.isSolo === true);
  check("isSolo: true for a solo buy order too", r.soloBuy.isSolo === true);
  check("isSolo: false when tied against a real competitor", r.sellAtBest.isSolo === false);
  check("isSolo: false when beaten (not the best at all)", r.beaten.isSolo === false);
  check("isSolo: false when the book is unreadable — absence of rivals proves nothing",
        r.noBestRef.isSolo === false);
  check("isSolo: false when the readability arg is omitted, doesn't crash", r.belowRef.isSolo === false);
  summary("order-derive");
})();
