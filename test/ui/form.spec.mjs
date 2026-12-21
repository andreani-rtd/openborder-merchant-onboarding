import { test, expect, open, fullDraft, stored, heading, next, STEP, PDF } from "./fixtures.mjs";

test("zone tabs are buttons that switch on a mouse click, with a separate delete button", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.shipping));
  await expect(page.locator("[data-zsel]")).toHaveCount(1);
  await expect(page.locator(".z2-chips .ms-chip")).toHaveCount(3);

  await page.locator("#z2add").click();
  await expect(page.locator("[data-zsel]")).toHaveCount(2);
  await expect(page.locator('[data-zsel="1"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator("#zaddc").selectOption("DE");
  await expect(page.locator(".z2-chips")).toContainText("Germany");

  // Click on the inner text of the first tab, as a mouse user would.
  await page.locator('[data-zsel="0"] small').click();
  await expect(page.locator('[data-zsel="0"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#zname")).toHaveValue("Standard international");
  await expect(page.locator(".z2-chips .ms-chip")).toHaveCount(2);
  expect(await page.locator('[data-zsel="0"]').evaluate((el) => el.tagName)).toBe("BUTTON");
  expect(await page.locator('[data-zdel="1"]').evaluate((el) => el.parentElement.querySelector("[data-zsel]") !== null && !el.closest("[data-zsel]"))).toBe(true);

  await page.locator('[data-zdel="1"]').click();
  await expect(page.locator("[data-zsel]")).toHaveCount(1);
  await expect(page.locator(".z2-chips .ms-chip")).toHaveCount(3);
  const s = await stored(page);
  expect(s.zones).toHaveLength(1);
  expect(s.zones[0].countries).toEqual(["GB", "DE", "FR"]);
});

test("a single zone picks up launch markets added later", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.markets));
  await page.locator("#msq_launch").click();
  await page.locator('[data-msopt="launch"][data-v="IT"]').click();
  await page.keyboard.press("Escape");
  await page.locator('#main .actions [data-go="4"]').click();
  const s = await stored(page);
  expect(s.zones[0].countries).toEqual(["GB", "DE", "FR", "IT"]);
});

test("with a multi-select open, the first click on Next works", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.markets));
  await page.locator("#msq_launch").click();
  await expect(page.locator('[data-mslist="launch"]')).toBeVisible();
  await page.locator('[data-msopt="launch"][data-v="ES"]').click();
  await expect(page.locator('[data-ms="launch"] .ms-chips')).toContainText("Spain");
  await expect(page.locator('[data-mslist="launch"]')).toBeVisible();
  await next(page).click();
  await expect(heading(page)).toHaveText("Fulfillment");
  expect((await stored(page)).markets).toContain("ES");
});

test("with a multi-select open, the first click on another button works", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.markets, (s) => { s.data.dt_fee = ""; }));
  await page.locator("#msq_launch").click();
  await page.locator('[data-msopt="launch"][data-v="NL"]').click();
  await page.locator('[data-seg="dt_fee"][data-v="merchant"]').click();
  await expect(page.locator('[data-seg="dt_fee"][data-v="merchant"]')).toHaveAttribute("aria-pressed", "true");
  const s = await stored(page);
  expect(s.data.dt_fee).toBe("merchant");
  expect(s.markets).toContain("NL");
});

test("Shopify Basic is blocked with an explanation", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.channel, (s) => { delete s.data.shopify_plan; }));
  await page.locator('[data-seg="shopify_plan"][data-v="Basic"]').click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Shopify Basic isn’t supported");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);

  await next(page).click();
  await expect(heading(page)).toHaveText("Your store and tools");
  await expect(page.getByRole("dialog")).toContainText("Shopify Basic isn’t supported");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

  // Jumping ahead from the review links is blocked too.
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("ob-onboarding-v6")); s.step = 10; localStorage.setItem("ob-onboarding-v6", JSON.stringify(s)); });
  await page.reload();
  await expect(page.locator("#launch")).toBeDisabled();

  await page.locator('[data-go="2"]').first().click();
  await page.locator('[data-seg="shopify_plan"][data-v="Grow"]').click();
  await next(page).click();
  await expect(heading(page)).toHaveText("Markets and checkout");
});

test("drafts saved by the previous form are migrated", async ({ page, app }) => {
  await page.goto(`${app.url}/?code=x`);
  await page.evaluate(() => localStorage.clear());
  await page.evaluate(() => localStorage.setItem("ob-onb-v5", JSON.stringify({
    started: true, step: 3,
    data: { company_name: "Old Draft", channel: "Shopify", hq_country: "United States", customer_pays: "Tax, Duties", fc_operator: "A 3PL", test_market: "GB" },
    markets: ["United Kingdom", "DE"], existing: [], z2: [{ name: "EU", countries: ["United Kingdom", "DE"], mode: "own", ownRates: [{ amount: "5", currency: "EUR", conditions: [] }] }],
  })));
  await page.reload();
  await expect(heading(page)).toHaveText("Markets and checkout");
  const s = await stored(page);
  expect(s.data).toMatchObject({ company_name: "Old Draft", channel: "shopify", hq_country: "US", customer_pays: ["Tax", "Duties"], fc_operator: "3pl", test_market: "GB" });
  expect(s.markets).toEqual(["GB", "DE"]);
  expect(s.zones[0]).toMatchObject({ name: "EU", countries: ["GB", "DE"], mode: "custom" });
  expect(await page.evaluate(() => localStorage.getItem("ob-onb-v5"))).toBeNull();
});

test("Start over asks for confirmation", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.team));
  await page.locator("#reset").click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  expect((await stored(page)).data.company_name).toBe("Acme Goods");
  await expect(heading(page)).toHaveText("Who we’ll work with");

  await page.locator("#reset").click();
  await page.getByRole("dialog").getByRole("button", { name: "Clear my answers" }).click();
  await expect(heading(page)).toContainText("your brand");
  expect((await stored(page)).data.company_name).toBeUndefined();
});

test("modals are attached to the page and fully removed on close", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.shipping));
  for (let i = 0; i < 3; i++) {
    await page.locator("#addcoll").click();
    await expect(page.locator(".modal-bg")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.locator(".modal-bg")).toHaveCount(0);
  }
  await expect(page.locator("#modal-root")).toHaveCount(0);
});

test("merchants enter their own collections, and deleting one removes its collection rates and flags rates that used it", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.shipping));
  await expect(page.getByText(/Daily Greens/)).toHaveCount(0);
  await page.locator("#addcoll").click();
  await page.locator("#cl_name").fill("Heavy tubs");
  await page.locator("#cl_skus").fill("TUB-001\nTUB-002\nTUB-001");
  await page.getByRole("button", { name: "Create collection" }).click();
  await expect(page.locator(".coll")).toContainText("2 SKUs");

  await page.locator('[data-zchk="collOn"]').check();
  await page.locator("#z2addcr").click();
  await page.locator('[data-zmode="custom"]').click();
  await page.locator('[data-zaddcond="0"]').click();
  await page.locator('[data-zc="0:0:type"]').selectOption("Product collection");
  const id = (await stored(page)).collections[0].id;
  await page.locator('[data-zc="0:0:value"]').selectOption(id);
  let z = (await stored(page)).zones[0];
  expect(z.collRules).toHaveLength(1);
  expect(z.ownRates[0].conditions[0].value).toBe(id);

  await page.locator(`[data-delcoll="${id}"]`).click();
  z = (await stored(page)).zones[0];
  expect(z.collRules).toHaveLength(0);
  expect(z.ownRates[0].conditions).toEqual([expect.objectContaining({ type: "Product collection", value: "" })]);
});

test("a decrease over 100% is flagged and blocks the step", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.shipping));
  await page.locator('[data-zchk="adjOn"]').check();
  await page.locator("#za_allt").selectOption("Decrease");
  await page.locator("#za_allv").fill("150");
  await page.locator("#za_allv").blur();
  await expect(page.locator("#main")).toContainText("a decrease must be between 0 and 100%");
  await expect(page.locator("#main")).not.toContainText("becomes $-");
  await page.locator("#za_allv").fill("25");
  await page.locator("#za_allv").blur();
  await expect(page.locator("#main")).toContainText("A $20.00 OpenBorder rate becomes $15.00.");
});

test("each country ships from one location", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.routing, (s) => { s.routing = { mode: "specific", markets: ["GB"] }; }));
  await page.locator("#addloc").click();
  await page.locator("#ml_name").fill("EU warehouse");
  await page.locator("#msq_loc").click();
  await expect(page.locator('[data-msopt="loc"][data-v="GB"]')).toHaveAttribute("aria-disabled", "true");
  await page.locator('[data-msopt="loc"][data-v="GB"]').click({ force: true });
  await page.locator('[data-msopt="loc"][data-v="DE"]').click();
  await page.locator('[data-msopt="loc"][data-v="FR"]').click();
  await page.getByRole("button", { name: "Add location" }).click();
  const s = await stored(page);
  expect(s.locs[0].markets).toEqual(["DE", "FR"]);
  await expect(page.locator("tbody")).toContainText("EU warehouse");
  await next(page).click();
  await expect(heading(page)).toHaveText("Shipping rates");
});

test("email and number fields are validated as you type", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.team));
  await page.locator("#fld_pc_email").fill("ada@");
  await expect(page.locator('[data-err="pc_email"]')).toBeVisible();
  await page.locator("#fld_pc_email").fill("ada@acme.example");
  await expect(page.locator('[data-err="pc_email"]')).toBeHidden();
  await page.locator('[data-go="0"]').click();
  await page.locator("#fld_years_in_business").fill("-3");
  await expect(page.locator('[data-err="years_in_business"]')).toBeVisible();
});

test("an attached tax form is flagged after a reload and cleared when the tax country changes", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.billing));
  await page.locator("#fld_w9").setInputFiles({ name: "fake.pdf", mimeType: "application/pdf", buffer: Buffer.from("<html>not a pdf") });
  await expect(page.locator('[data-err="w9"]')).toContainText("doesn’t look like a real PDF");
  await page.locator("#fld_w9").setInputFiles({ name: "w9.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(page.getByText("w9.pdf")).toBeVisible();

  await page.reload();
  await expect(page.locator("#main")).toContainText("We couldn’t keep w9.pdf after the page reloaded");
  await page.reload();
  await expect(page.locator("#main")).toContainText("We couldn’t keep w9.pdf");

  await page.locator("#fld_tax_country").selectOption("GB");
  await expect(page.locator("#main")).not.toContainText("w9.pdf");
  await expect(page.locator("#fld_w8")).toHaveCount(1);
  expect((await stored(page)).lostFiles).toEqual([]);
});
