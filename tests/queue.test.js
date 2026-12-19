// Pricing decisions must agree with the decimal amount that reaches the clipboard.
const { run, check, summary } = require("./harness");

(async () => {
  const r = await run(`
    const row = (buy, ref, rival, current, state = "beaten") => ({
      o: { type_id: 34, price: current, is_buy_order: buy, volume_remain: 5, volume_total: 8,
           location_id: 20, characterId: 1, characterName: "<Pilot>" },
      ref, target: ref == null ? null : ref * (buy ? .8 : 1.2), bestRef: rival, vsBestState: state,
      vsBestPct: rival == null ? null : (current - rival) / rival * 100,
    });
    ordersState.typeNames[34] = 'Ore"><script>';
    ordersState.names[20] = "Moon & station";
    const sell = row(false, 54, 64.25, 65.9);
    const buy = row(true, 540, 428.9, 413.2);
    const none = row(false, null, null, 6, "unreadable");
    const closed = row(false, 5, null, 6, "solo");
    return {
      sell: signal(sell), buy: signal(buy), outbid: signal(row(true, 10, 9, 7)),
      tie: signal(row(false, 10.001, 12, 13)), small: signal(row(true, 13, 10, 9.9999)),
      unknown: signal(none), solo: signal(closed),
      blank: queueRow(none, 0, false), item: queueRow(sell, 0, false),
      invalid: queueRow({ ...buy, target: -20 }, 0, false),
      decimal: [copyValue(1234.567), isk(1234.567)],
      near: priceScale(row(false, 10.001, 12, 13)), scale: priceScale(sell),
    };
  `);
  check("undercut warns when target still trails", r.sell.label === "Undercut" && r.sell.warning === "Still above rival");
  check("outbid orders compare in the other direction", r.buy.label === "Outbid" && !r.buy.warning && r.outbid.warning === "Still below rival");
  check("rounded target ties even if raw projection differs", r.tie.warning === "Ties best rival");
  check("a small real gap is visible", r.small.gap === "<0.1%");
  check("unknown and solo remain distinct", r.unknown.label === "Unknown" && r.solo.label === "Solo");
  check("missing and nonpositive targets cannot be copied", !r.blank.includes("data-copy=") && !r.invalid.includes("data-copy="));
  check("queue escapes pilot, station and item names", r.item.includes("&lt;Pilot&gt;") && r.item.includes("Moon &amp; station") && !r.item.includes("<script>"));
  check("visible and copied values have matching cents", r.decimal.join("/") === "1234.57/1,234.57");
  check("price markers are suppressed if they would overlap", !r.near && r.scale.includes("price-scale"));
  summary("queue");
})();
