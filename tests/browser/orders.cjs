// Run with "node tests/browser/orders.cjs" in an environment with Playwright
// and Chromium installed. CHROMIUM_PATH can point to a local browser binary.
// All requests are intercepted. No EVE account, network or dev server required.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const site = "http://localhost:8080/";
const html = fs.readFileSync(path.resolve(__dirname, "../../index.html"));
const station = 60008494;
const names = {
  [station]: "Amarr VIII (Oris) - Emperor Family Academy",
  22456: "Sabre", 29984: "Tengu", 34: "Tritanium",
  35: "Pyerite", 36: "Mexallon", 11399: "Morphite",
  999001: "Arch Angel EMP M",
};
const order = (order_id, type_id, price, is_buy_order = false) => ({
  order_id, type_id, price, is_buy_order, location_id: station,
  region_id: 10000043, volume_remain: 12, volume_total: 14,
});
const pilots = {
  11: [order(1, 22456, 65900000), order(2, 34, 5.90), order(3, 35, 19.02), order(8, 999001, 6900)],
  22: [order(4, 29984, 413200000, true), order(5, 34, 6), order(6, 36, 55.2, true), order(7, 11399, 63500)],
};
const jita = { 22456: 54000000, 29984: 540000000, 34: 4.5, 35: 16.5, 36: 68, 11399: 51400, 999001: 1165 };
const rivals = [
  order(101, 22456, 64250000), order(102, 29984, 428900000, true),
  order(103, 35, 19.02), order(104, 36, 51.14, true), order(105, 999001, 6897),
];
// Morphite is absent from the public feed. Both Tritanium listings are ours.
const book = [...pilots[11], ...pilots[22].filter(o => o.type_id !== 11399), ...rivals];
const purchase = {
  transaction_id: 6550000001, date: "2026-11-22T05:00:00Z", type_id: 22456, location_id: station,
  quantity: 14, unit_price: 54700000, is_buy: true, is_personal: true,
};
// At 6.6% fees the 6,896 target loses money. At 5% it exactly covers 6,551.20.
const ammoPurchase = { ...purchase, transaction_id: 6550000000, type_id: 999001, unit_price: 6551.20 };

async function mockSite(page, errors) {
  await page.addInitScript(() => {
    const chars = [11, 22].map(characterId => ({
      characterId, characterName: characterId === 11 ? "Nara Venn" : "Cass Arden",
      accessToken: "fixture", expiresAt: Date.now() + 3600000,
      scopes: ["esi-markets.read_character_orders.v1", "esi-wallet.read_character_wallet.v1"],
    }));
    localStorage.setItem("myOrders.ssoChars", JSON.stringify({ chars, active: 0 }));
    localStorage.setItem("myOrders.orderRules", JSON.stringify({ globalPct: 20, perItem: {} }));
    Object.defineProperty(navigator, "clipboard", { value: {
      async writeText(text) {
        if (window.rejectCopy) throw new DOMException("Blocked", "NotAllowedError");
        window.copied = text;
      },
    } });
  });
  await page.route("**/*", route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.href === site) return route.fulfill({ contentType: "text/html; charset=utf-8", body: html });
    if (req.resourceType() === "image") {
      return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
    }
    if (url.hostname === "esi.evetech.net") {
      const reply = json => route.fulfill({ json, headers: { "Access-Control-Allow-Origin": "*" } });
      const p = url.pathname;
      const character = p.match(/^\/characters\/(11|22)\/(.*)$/);
      if (character) {
        const [, id, endpoint] = character;
        if (!endpoint) return reply({ corporation_id: 1000 });
        if (endpoint === "orders/") return reply(pilots[id]);
        if (endpoint === "wallet/") return reply(12000000);
        if (endpoint === "wallet/transactions/") {
          return reply(id === "11" && !url.searchParams.has("from_id") ? [purchase, ammoPurchase] : []);
        }
      }
      if (p === "/universe/names/") return reply(req.postDataJSON().map(id => ({ id, name: names[id] })));
      const type = Number(url.searchParams.get("type_id"));
      if (p === "/markets/10000002/orders/") {
        return reply([{ ...order(200, type, jita[type]), location_id: 60003760 }]);
      }
      if (p === "/markets/10000043/orders/") return reply(book.filter(o => o.type_id === type));
    }
    errors.push("Unexpected request: " + url.href);
    return route.abort();
  });
}

async function assertFits(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, label + " overflows horizontally by " + overflow + " px");
}

async function checkFilters(page, rows) {
  const counts = { all: 8, winning: 1, tied: 1, solo: 2, unreadable: 1, beaten: 3 };
  for (const [status, expected] of Object.entries(counts)) {
    await page.locator('[data-status="' + status + '"]:visible').first().click();
    assert.equal(await rows.count(), expected, status);
    if (status === "solo") assert.equal(await rows.filter({ hasText: "Tritanium" }).count(), 2);
    if (status === "unreadable") {
      assert.match(await rows.innerText(), /Morphite/);
      assert.equal(await rows.locator("[data-copy]").count(), 0, "an unreadable book cannot confirm a solo order");
    }
  }
  await page.fill("#order-search", "SaBrE");
  assert.equal(await rows.count(), 1);
  assert.match(await rows.innerText(), /Sabre/);
  await page.fill("#order-search", "");
  await page.selectOption("#order-side", "buy");
  assert.equal(await rows.count(), 1);
  assert.match(await rows.innerText(), /Tengu/);
  await page.selectOption("#order-side", "");
  await page.click('[data-status="solo"]');
  await page.selectOption("#orders-filter-character select", "11");
  assert.equal(await rows.count(), 1, "a filtered-out alt is still excluded from rival prices");
  await rows.locator(".copy-target").click();
  assert.equal(await page.evaluate(() => window.copied), "5.4", "solo sell uses 4.50 Jita plus 20%");
  await page.selectOption("#orders-filter-character select", "");
  await page.click('[data-status="beaten"]');
}

async function assertLossColor(button) {
  const { classes, color, loss } = await button.evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished));
    const style = getComputedStyle(el);
    const rgb = style.color.match(/\d+/g).map(n => Number(n).toString(16).padStart(2, "0"));
    return { classes: el.className, color: "#" + rgb.join(""), loss: style.getPropertyValue("--loss").trim().toLowerCase() };
  });
  assert.match(classes, /\bloss\b/);
  assert.equal(color, loss, "copy price uses the red loss color");
}

async function checkArchAngel(page, rows) {
  const ammo = rows.filter({ hasText: "Arch Angel EMP M" });
  assert.match(await ammo.locator(".mine").innerText(), /6,900/);
  assert.match(await ammo.locator(".rival").innerText(), /6,897/);
  assert.doesNotMatch(await ammo.innerText(), /Lower profit/);
  assert.match(await ammo.innerText(), /Loss after fees/);
  const copy = ammo.locator(".copy-target");
  await assertLossColor(copy);
  if (await page.evaluate(() => matchMedia("(hover: hover)").matches)) {
    await copy.hover();
    await assertLossColor(copy);
  }
  await copy.click();
  await assertLossColor(copy);
  assert.equal(await page.evaluate(() => window.copied), "6896", "undercut by one tick even when Jita is much cheaper");
  await ammo.locator(".row-open").click();
  const details = page.locator("#order-details");
  assert.match(await details.innerText(), /Jita target\s+1,398/);
  assert.match(await details.innerText(), /Breakeven price\s+7,015/);
  await assertLossColor(details.locator(".detail-copy"));
  assert.equal(await details.locator(".detail-copy").getAttribute("data-copy"), "6896");
  assert.equal(await details.locator('[data-copy="-4"]').count(), 1, "the adjustment is relative to the current listing");
  await details.locator('[data-action="close"]:visible').first().click();
}

async function checkCopy(page, sabre, tengu) {
  const copy = sabre.locator('[data-copy="64240000"]');
  assert.match(await sabre.innerText(), /Lower profit/);
  assert.equal(await sabre.locator(".copy-target.loss").count(), 0, "lower profit still covers cost");
  assert.match(await sabre.innerText(), /Jita target 64,800,000/);
  assert.equal(await sabre.locator('[data-copy="64800000"]').count(), 0);
  await copy.click();
  await page.locator("#copy-message").filter({ hasText: /copied/i }).waitFor({ state: "attached" });
  assert.equal(await page.evaluate(() => window.copied), "64240000");
  assert.match(await copy.innerText(), /64,240,000/);
  await page.evaluate(() => { window.rejectCopy = true; });
  await tengu.locator('[data-copy="429000000"]').click();
  await page.locator("#manual-price").waitFor();
  assert.equal(await page.inputValue("#manual-price"), "429000000");
  assert.equal(await page.evaluate(() => window.copied), "64240000", "failed write keeps previous clipboard");
  await page.evaluate(() => { window.rejectCopy = false; });
  await page.click('[data-action="retry-copy"]');
  await page.locator("#copy-fallback").waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => window.copied), "429000000");
  await page.evaluate(() => { window.rejectCopy = true; });
  await copy.click();
  await page.locator("#manual-price").waitFor();
  await page.click('[data-status="all"]');
  assert.equal(await page.isVisible("#copy-fallback"), false, "changing the queue clears stale clipboard retries");
  await page.evaluate(() => { window.rejectCopy = false; });
  await page.click('[data-status="beaten"]');
}

async function checkDetails(page, sabre) {
  await sabre.locator('[data-action="details"]').click();
  const details = page.locator("#order-details");
  await details.waitFor();
  assert.match(await details.innerText(), /10,000 ISK\) below the best rival/);
  assert.match(await details.innerText(), /6,276,480 ISK less profit after fees/);
  assert.match(await details.innerText(), /Breakeven price\s+58,570,000/);
  assert.match(await details.innerText(), /Jita target\s+64,800,000/);
  await details.locator('[data-copy="-1660000"]').click();
  assert.equal(await page.evaluate(() => window.copied), "-1660000");
  await details.locator(".detail-copy").click();
  assert.equal(await page.evaluate(() => window.copied), "64240000");
  await assertFits(page, "Details");
  await details.locator('[data-action="cost"]').click();
  await page.locator("#cost-basis-modal-body").filter({ hasText: "54,700,000" }).waitFor();
  await page.keyboard.press("Escape");
  await page.locator("#cost-basis-modal-body").waitFor({ state: "hidden" });
  await details.locator("#detail-markup").fill("18");
  await details.locator('#detail-pricing button[type="submit"]').click();
  assert.match(await details.innerText(), /Jita target\s+63,720,000/);
  assert.equal(await details.locator(".detail-copy").getAttribute("data-copy"), "64240000", "markup changes only the benchmark");
  assert.doesNotMatch(await details.innerText(), /less profit|64,800,000/);
  await details.locator('[data-action="close"]:visible').first().click();
  await sabre.locator('[data-copy="64240000"]').waitFor();
  assert.doesNotMatch(await sabre.innerText(), /Lower profit/);
}

async function checkBuyAdjustment(page, tengu) {
  await tengu.locator('[data-action="details"]').click();
  const details = page.locator("#order-details");
  await details.locator("#detail-markup").fill("25");
  await details.locator('#detail-pricing button[type="submit"]').click();
  assert.match(await details.innerText(), /288,000,000 ISK more/);
  assert.match(await details.innerText(), /Jita target\s+405,000,000/);
  assert.match(await details.locator(".detail-copy").getAttribute("aria-label"), /Higher buy cost/);
  await details.locator(".detail-copy").click();
  assert.equal(await page.evaluate(() => window.copied), "429000000", "one bid tick above 428,900,000");
  await details.locator('[data-action="reset-markup"]').click();
  assert.match(await details.innerText(), /Jita target\s+432,000,000/);
  assert.equal(await details.locator(".detail-copy").getAttribute("data-copy"), "429000000");
  await details.locator('[data-action="close"]:visible').first().click();
  assert.doesNotMatch(await tengu.innerText(), /Higher buy cost/);
}

async function checkPanels(page, sabre) {
  for (const [button, content] of [
    ['#navigation [data-panel="pricing"]', "#broker-fee"],
    ['[data-panel="characters"]', "#sso-char-list"],
    ['[data-panel="wallets"]', "#dash-wallets"],
    ["#purchase-history-btn", "#purchase-history-body"],
  ]) {
    if (!await page.locator(button).isVisible()) await page.click("#menu-toggle");
    await page.click(button);
    await page.locator(content).waitFor();
    if (content === "#broker-fee") {
      const fee = page.locator("#broker-fee"), tax = page.locator("#sales-tax");
      const threshold = sabre.locator(".breakeven");
      const ammo = page.locator("#queue-list .order-row").filter({ hasText: "Arch Angel EMP M" });
      await tax.fill("3");
      await tax.press("Tab");
      assert.equal(await threshold.textContent(), "58,200,000", "tax changes the breakeven");
      await fee.fill("2");
      await fee.press("Tab");
      assert.equal(await threshold.textContent(), "57,580,000", "broker fee changes the breakeven");
      assert.equal(await ammo.locator(".breakeven").textContent(), "6,896");
      assert.equal(await ammo.locator(".copy-target.loss").count(), 0, "exact breakeven clears red");
      assert.doesNotMatch(await ammo.textContent(), /Loss after fees/);
      assert.equal(await sabre.locator(".copy-target").getAttribute("data-copy"), "64240000");
      await fee.fill("3");
      await tax.fill("3.6");
      await tax.press("Tab");
      assert.equal(await threshold.textContent(), "58,570,000");
      await assertLossColor(ammo.locator(".copy-target"));
    }
    if (content === "#purchase-history-body") await page.locator(content).filter({ hasText: "Sabre" }).waitFor();
    await assertFits(page, content);
    await page.keyboard.press("Escape");
    await page.locator(content).waitFor({ state: "hidden" });
  }
}

async function checkDelayedWallet(page) {
  // The order book is usable before the independent balance request finishes.
  await page.evaluate(() => {
    const balances = fetchWalletBalances;
    fetchWalletBalances = () => new Promise(resolve => {
      window.finishBalances = () => { fetchWalletBalances = balances; resolve(balances()); };
    });
    window.lastRefresh = ordersState.loadedAt;
  });
  await page.click("#orders-refresh-btn");
  await page.waitForFunction(() => window.lastRefresh !== ordersState.loadedAt);
  await page.locator(".order-row .row-open").first().click();
  const input = page.locator("#detail-markup");
  await input.fill("23");
  await page.evaluate(() => window.finishBalances());
  await page.waitForFunction(() => !document.querySelector("#orders-refresh-btn").disabled);
  assert.equal(await input.inputValue(), "23", "pending markup survives late wallet data");
  assert.equal(await input.evaluate(el => el === document.activeElement), true);
  await page.keyboard.press("Escape");
}

async function exercise(browser, width) {
  const mobile = width < 600;
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 900 }, isMobile: mobile, hasTouch: mobile,
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  await mockSite(page, errors);
  await page.goto(site);
  await page.click("#orders-refresh-btn");
  const rows = page.locator("#queue-list .order-row");
  const sabre = rows.filter({ hasText: "Sabre" });
  const tengu = rows.filter({ hasText: "Tengu" });
  await sabre.waitFor();
  await page.waitForFunction(() => !document.querySelector("#orders-refresh-btn").disabled);
  assert.equal(await rows.count(), 3, "starts with beaten orders only");
  assert.match(await sabre.innerText(), /Undercut/i);
  assert.match(await tengu.innerText(), /Outbid/i);
  if (!mobile) {
    assert.equal(await sabre.locator(".breakeven").innerText(), "58,570,000");
    assert.equal(await tengu.locator(".breakeven").innerText(), "—");
  }
  await assertFits(page, "Focus");
  if (!mobile) await checkFilters(page, rows);
  await checkArchAngel(page, rows);
  await checkCopy(page, sabre, tengu);
  await checkDetails(page, sabre);
  await checkBuyAdjustment(page, tengu);
  await checkPanels(page, sabre);
  if (!mobile) await checkDelayedWallet(page);
  if (mobile) {
    await page.click("#filter-toggle");
    await page.selectOption("#mobile-competition", "solo");
    assert.equal(await rows.count(), 2);
    assert.equal(await rows.locator('[data-copy="5.4"]').count(), 2);
    await page.selectOption("#mobile-competition", "unreadable");
    assert.match(await rows.innerText(), /Morphite/);
    assert.equal(await rows.locator("[data-copy]").count(), 0);
    await page.selectOption("#mobile-competition", "beaten");
  }
  const tableButton = page.locator('[data-view="table"]:visible').first();
  if (!await tableButton.isVisible()) await page.click("#filter-toggle");
  await tableButton.click();
  await page.locator("#orders-table").waitFor();
  const row = page.locator("#orders-tbody tr").filter({ hasText: "Sabre" });
  assert.equal(await row.locator("td").count(), 18, "advanced view includes breakeven");
  assert.equal(await row.locator(".target-value").innerText(), "64,240,000");
  const tableRows = page.locator("#orders-tbody tr");
  const header = page.locator('th[data-sort-key="breakeven"]');
  assert.equal(await header.innerText(), "Breakeven price");
  const column = await header.evaluate(th => th.cellIndex);
  assert.equal(await row.locator("td").nth(column).innerText(), "58,570,000");
  assert.equal(await tableRows.filter({hasText: "Tengu"}).locator("td").nth(column).innerText(), "—");
  await header.click();
  assert.match(await tableRows.first().innerText(), /Sabre/, "sorting keeps unavailable prices last");
  assert.equal(await tableRows.filter({ hasText: "Morphite" }).locator(".target-value").count(), 0);
  const ammoTarget = tableRows.filter({ hasText: "Arch Angel EMP M" }).locator(".target-value");
  await assertLossColor(ammoTarget);
  await ammoTarget.scrollIntoViewIfNeeded();
  const warningVisible = await ammoTarget.evaluate(button => {
    const warning = button.closest("td").querySelector(".target-note .loss").getBoundingClientRect();
    const item = button.closest("tr").querySelector(".col-name").getBoundingClientRect();
    return warning.left >= item.right && warning.right <= button.closest("#table-content").getBoundingClientRect().right;
  });
  assert.ok(warningVisible, "the pinned item leaves the loss warning visible");
  await ammoTarget.click();
  await assertLossColor(ammoTarget);
  assert.equal(await page.evaluate(() => window.copied), "6896", "table copies the same price as Focus and Details");
  await assertFits(page, "Table");
  const pyerite = page.locator("#orders-tbody tr").filter({ hasText: "Pyerite" });
  await pyerite.locator(".target-value").click();
  assert.equal(await page.evaluate(() => window.copied), "19.01", "table undercuts the tied rival");
  await pyerite.locator(".table-detail").click();
  assert.equal(await page.innerText("#detail-title"), "Pyerite", "open a tied order outside the repricing queue");
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#orders-table"), true, "return to the advanced table");
  if (!mobile) {
    await page.click("#column-button");
    await page.getByRole("button", { name: "Compact", exact: true }).click();
    assert.equal(await row.locator("td:visible").count(), 9);
    await page.click("#column-button");
    await page.getByRole("checkbox", {name:"Breakeven price"}).check();
    assert.equal(await row.locator("td").nth(column).isVisible(), true);
    await page.getByRole("button", { name: "All columns", exact: true }).click();
    assert.equal(await row.locator("td:visible").count(), 18);
    await page.click('[data-status="beaten"]');
    assert.equal(await tableRows.count(), 3);
    const download = page.waitForEvent("download");
    await page.click("#orders-export-btn");
    const file = await download;
    assert.match(file.suggestedFilename(), /\.xlsx$/);
    assert.equal(await file.failure(), null);
    const workbook = fs.readFileSync(await file.path()).toString("base64");
    const result = await page.evaluate(data => {
      const wb = XLSX.read(data, { type: "base64" });
      const ws = wb.Sheets["My Orders"];
      return { history: !!wb.Sheets["Purchase History"], orders: XLSX.utils.decode_range(ws["!ref"]).e.r - 4,
               formula: ws.N6.f, breakeven: ws.U6.f, lastHeader: ws.U5.v };
    }, workbook);
    assert.equal(result.history, true);
    assert.equal(result.orders, 8, "export includes orders outside the current filter");
    assert.match(result.formula, /K6/, "export uses the best rival");
    assert.match(result.formula, /I6.*M6/, "live target formula preserved");
    assert.equal(result.lastHeader, "Breakeven price");
    assert.match(result.breakeven, /H6.*\$D\$3.*\$F\$3/, "breakeven uses average cost and both fee settings");
  }
  assert.deepEqual(errors, []);
  await page.close();
  console.log("Order workflow passed at " + width + "px");
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    await exercise(browser, 1440);
    await exercise(browser, 390);
    await exercise(browser, 320);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
