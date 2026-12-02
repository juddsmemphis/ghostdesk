// Usage: node browse.js '<json {url, actions?}>'. Drives the already-running Chromium over CDP and prints the page text.
const { chromium } = require("playwright");

(async () => {
  const { url, actions = [] } = JSON.parse(process.argv[2]);
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
  const ctx = browser.contexts()[0];
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  if (url) await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  for (const a of actions) {
    if (a.type === "fill") {
      // A Vault login carries the site it belongs to; check the page we are on *now*, after any redirects or clicks.
      if (a.site) {
        const host = new URL(page.url()).hostname.toLowerCase().replace(/^www\./, "");
        if (host !== a.site && !host.endsWith("." + a.site)) throw new Error(`refused to fill a Vault value on ${host}: it belongs to ${a.site}`);
      }
      await page.fill(a.selector, a.value ?? "", { timeout: 10000 });
    }
    else if (a.type === "click") await page.click(a.selector, { timeout: 10000 });
    else if (a.type === "press") await page.press(a.selector, a.value ?? "Enter", { timeout: 10000 });
    else if (a.type === "submit") await page.locator(a.selector).evaluate((f) => f.requestSubmit());
    await page.waitForLoadState("domcontentloaded").catch(() => {});
  }
  const text = (await page.innerText("body").catch(() => "")).slice(0, 6000);
  console.log(JSON.stringify({ url: page.url(), title: await page.title(), text }));
  process.exit(0); // detach without closing the user's browser
})().catch((e) => { console.error(e.message); process.exit(1); });
