// Pricing decisions must agree with the decimal amount that reaches the clipboard.
const { run, check, summary } = require("./harness");

(async () => {
  const r = await run(`
    const rules = {globalPct: 20, perItem: {}}, fees = {brokerFee: .03, salesTax: .03};
    const row = (buy, ref, rival, current, readable = true, basis) => {
      const o = { type_id: 34, price: current, is_buy_order: buy, volume_remain: 5, volume_total: 8,
                  location_id: 20, characterId: 1, characterName: "<Pilot>" };
      return {o, ref, bestRef: rival, ...deriveOrderRow(o, basis, ref, rules, fees, rival, readable)};
    };
    ordersState.typeNames[34] = 'Ore"><script>';
    ordersState.names[20] = "Moon & station";
    const sell = row(false, 54, 64.25, 65.9);
    const buy = row(true, 540, 428.9, 413.2);
    const none = row(false, null, null, 6, false);
    const closed = row(false, 5, null, 6);
    const loss = row(false, 54, 60, 65.9, true, {avgCost: 57});
    const atCost = row(false, 90, 100.1, 101, true, {avgCost: 94});
    const overCost = row(false, 90, 100.2, 101, true, {avgCost: 94});
    const underCost = row(false, null, 100, 101, true, {avgCost: 94});
    const soloLoss = row(false, 75, null, 101, true, {avgCost: 94});
    const partial = row(false, 54, 60, 65.9, true, {avgCost: 57, partial: true});
    const floor = row(false, 4, .01, 5);
    const archAngel = row(false, 1165, 6897, 6900);
    const missing = row(false, 54, null, 65.9, false);
    return {
      sell: signal(sell), buy: signal(buy), outbid: signal(row(true, 10, 9, 7)),
      tie: signal(row(false, 10.001, 12, 13)), small: signal(row(true, 13, 10, 9.9999)),
      unknown: signal(none), solo: signal(closed),
      blank: queueRow(none, 0, false), item: queueRow(sell, 0, false),
      invalid: queueRow({ ...buy, target: -20 }, 0, false),
      floor: queueRow(floor, 0, false) + orderDetailsHtml(floor, 0, 1, rules, fees),
      loss: queueRow(loss, 0, false) + orderDetailsHtml(loss, 0, 1, rules, fees),
      thresholds: [underCost, atCost, overCost, soloLoss, partial, buy, floor, missing]
        .map(r => ({target:r.target, breakeven:r.breakeven, tone:signal(r).targetTone})),
      missing: queueRow(missing, 0, false) + orderDetailsHtml(missing, 0, 1, rules, fees),
      archAngel: queueRow(archAngel, 0, false) + orderDetailsHtml(archAngel, 0, 1, rules, fees),
      noJita: orderDetailsHtml(row(false, null, 6897, 6900), 0, 1, rules, fees),
      goodBid: orderDetailsHtml(buy, 0, 1, rules, fees),
      bid: orderDetailsHtml(row(true, 10, 9, 7), 0, 1, rules, fees),
      decimal: [copyValue(1234.567), isk(1234.567)],
      near: priceScale(sell), scale: priceScale(archAngel),
    };
  `);
  check("undercut shows a lower profit warning and Jita alongside the winning copy price",
        r.sell.label === "Undercut" && r.sell.warning === "Lower profit" && r.item.includes("Jita target 64.80") &&
        r.item.includes('data-copy="64.24"') && !r.item.includes('data-copy="64.8"'));
  check("outbid orders compare in the other direction", r.buy.label === "Outbid" && !r.buy.warning && r.outbid.warning === "Higher buy cost");
  check("adjusted buy shows the extra cost and winning price", r.bid.includes("5.05 ISK more") && r.bid.includes('data-copy="9.01"'));
  check("rounded target ties also warn after the one-tick adjustment", r.tie.warning === "Lower profit");
  check("an actual loss gets a stronger warning", r.loss.includes("Loss after fees") && r.loss.includes("incur a loss"));
  check("loss stays copyable and is highlighted in Focus and Details",
        r.loss.includes('class="copy-target loss"') && r.loss.includes('class="btn detail-copy loss"') &&
        r.loss.includes('class="loss">Loss after fees') && r.loss.includes('data-copy="59.99"'));
  const [under, exact, over, solo, ...unavailable] = r.thresholds;
  check("a target one tick below breakeven is red even without Jita",
        under.breakeven === 100 && under.target === 99.99 && under.tone === "loss");
  check("at and above breakeven, missing the markup stays amber",
        exact.target === exact.breakeven && over.target > over.breakeven &&
        exact.tone === "caution" && over.tone === "caution");
  check("solo sell prices can also lose money", solo.target < solo.breakeven && solo.tone === "loss");
  check("no loss highlight for partial costs, buys or missing targets",
        unavailable.every(r => r.tone !== "loss"));
  check("a better sell price warns of no sacrifice and copies one tick below the best rival",
        r.archAngel.includes('data-copy="6896"') && r.archAngel.includes("Jita target 1,398") &&
        !r.archAngel.includes('data-copy="1398"') && !/Lower profit|less profit/.test(r.archAngel));
  check("a better bid is never flagged as a higher cost", r.goodBid.includes('data-copy="429"') && !/Higher buy cost|more to buy/.test(r.goodBid));
  check("missing Jita doesn't imply a loss or block an undercut", r.noJita.includes('data-copy="6896"') && !r.noJita.includes("less profit"));
  check("unreadable station asks for refresh instead of offering the markup", r.missing.includes("Refresh") && !r.missing.includes('data-copy='));
  check("sell floor gives an explanation without a target or delta to copy", r.floor.includes("No valid price") && !r.floor.includes("data-copy="));
  check("a small real gap is visible", r.small.gap === "<0.1%");
  check("unknown and solo remain distinct", r.unknown.label === "Unknown" && r.solo.label === "Solo");
  check("missing and nonpositive targets cannot be copied", !r.blank.includes("data-copy=") && !r.invalid.includes("data-copy="));
  check("queue escapes pilot, station and item names", r.item.includes("&lt;Pilot&gt;") && r.item.includes("Moon &amp; station") && !r.item.includes("<script>"));
  check("visible and copied values have matching cents", r.decimal.join("/") === "1234.57/1,234.57");
  check("price markers are suppressed if they would overlap", !r.near && r.scale.includes("price-scale"));
  summary("queue");
})();
