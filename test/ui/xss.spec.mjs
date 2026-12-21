import { test, expect, open, fullDraft, heading, next, TITLES } from "./fixtures.mjs";

const X = `"><img src=x onerror="window.__xss=1"><script>window.__xss=2</script><svg onload="window.__xss=3">'`;

test("tampered localStorage drafts render as text everywhere", async ({ page, app }) => {
  const draft = fullDraft(0, (s) => {
    Object.assign(s.data, { company_name: X, legal_name: X, pc_name: X, shopify_store: X, consol_carrier_name: X, tax_id: X, wms: X, fc_operator: X, made_in: X, test_market: X, channel: X });
    s.data.contains = [X];
    s.contacts = [{ name: X, email: X, phone: X, role: X, access: X }];
    s.existing = [X, "GB"];
    s.markets = ["GB", X];
    s.routing = { mode: "specific", markets: [X, "GB"] };
    s.locs = [{ name: X, city: X, country: X, wms: X, markets: ["GB", X] }];
    s.zones = [{ id: X, name: X, countries: ["GB", X], mode: X, adjOn: true, adjType: X, adjValue: X, collOn: true, collRules: [{ id: X, coll: X, cart: X, action: X, value: X }], ownRates: [{ id: X, name: X, amount: X, currency: X, conditions: [{ id: X, type: X, value: X }] }] }];
    s.collections = [{ id: X, name: X, skus: [X] }];
    s.lostFiles = [{ field: "w9", name: X }];
    s.attachedNames = { w9: X };
    s.subm = { state: "error", msg: X };
  });
  await open(page, app, draft);
  await expect(page.locator("#top-name")).toContainText("<img src=x");

  const assertClean = async () => {
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(await page.locator("body img, body script, body svg:not(.arrow):not([viewBox])").count()).toBe(0);
    expect(await page.evaluate(() => [...document.querySelectorAll("body *")].some((el) => [...el.attributes].some((a) => /^on/i.test(a.name))))).toBe(false);
  };
  await assertClean();
  for (let i = 0; i < TITLES.length; i++) {
    await page.evaluate((n) => { const s = JSON.parse(localStorage.getItem("ob-onboarding-v6")); s.step = n; localStorage.setItem("ob-onboarding-v6", JSON.stringify(s)); }, i);
    await page.reload();
    await expect(heading(page)).toHaveText(TITLES[i]);
    await assertClean();
  }
  // The collection modal renders stored values too.
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("ob-onboarding-v6")); s.step = 6; localStorage.setItem("ob-onboarding-v6", JSON.stringify(s)); });
  await page.reload();
  const edit = page.locator("[data-editcoll]").first();
  if (await edit.count()) { await edit.click(); await assertClean(); await page.keyboard.press("Escape"); }
  await expect(next(page)).toBeVisible();
});
