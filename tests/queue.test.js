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
    const floor = row(false, 4, .01, 5);
    return {
      sell: signal(sell), buy: signal(buy), outbid: signal(row(true, 10, 9, 7)),
      tie: signal(row(false, 10.001, 12, 13)), small: signal(row(true, 13, 10, 9.9999)),
      unknown: signal(none), solo: signal(closed),
      blank: queueRow(none, 0, false), item: queueRow(sell, 0, false),
      invalid: queueRow({ ...buy, target: -20 }, 0, false),
      floor: queueRow(floor, 0, false) + orderDetailsHtml(floor, 0, 1, rules, fees),
      loss: queueRow(loss, 0, false) + orderDetailsHtml(loss, 0, 1, rules, fees),
      missing: queueRow(row(false, 54, null, 65.9, false), 0, false),
      bid: orderDetailsHtml(row(true, 10, 9, 7), 0, 1, rules, fees),
      decimal: [copyValue(1234.567), isk(1234.567)],
      near: priceScale(sell), scale: priceScale(buy),
    };
  `);
  check("undercut shows a lower profit warning and Jita alongside the winning copy price",
        r.sell.label === "Undercut" && r.sell.warning === "Lower profit" && r.item.includes("Jita target 64.80") &&
        r.item.includes('data-copy="64.24"') && !r.item.includes('data-copy="64.8"'));
  check("outbid orders compare in the other direction", r.buy.label === "Outbid" && !r.buy.warning && r.outbid.warning === "Higher buy cost");
  check("adjusted buy shows the extra cost and winning price", r.bid.includes("5.05 ISK more") && r.bid.includes('data-copy="9.01"'));
  check("rounded target ties also warn after the one-tick adjustment", r.tie.warning === "Lower profit");
  check("an actual loss gets a stronger warning", r.loss.includes("Loss after fees") && r.loss.includes("incur a loss"));
  check("unreadable rivals retain the warning on the original markup", r.missing.includes("Rival unknown") && r.missing.includes('data-copy="64.8"'));
  check("sell floor gives an explanation without a target or delta to copy", r.floor.includes("No valid price") && !r.floor.includes("data-copy="));
  check("a small real gap is visible", r.small.gap === "<0.1%");
  check("unknown and solo remain distinct", r.unknown.label === "Unknown" && r.solo.label === "Solo");
  check("missing and nonpositive targets cannot be copied", !r.blank.includes("data-copy=") && !r.invalid.includes("data-copy="));
  check("queue escapes pilot, station and item names", r.item.includes("&lt;Pilot&gt;") && r.item.includes("Moon &amp; station") && !r.item.includes("<script>"));
  check("visible and copied values have matching cents", r.decimal.join("/") === "1234.57/1,234.57");
  check("price markers are suppressed if they would overlap", !r.near && r.scale.includes("price-scale"));
  summary("queue");
})();
