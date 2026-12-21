import { test, expect, open, fullDraft, stored, heading, next, STEP, PDF } from "./fixtures.mjs";

test.describe("at 1280x1080", () => {
  test.use({ viewport: { width: 1280, height: 1080 } });

  test("Add location saves when Save is clicked with the market dropdown still open", async ({ page, app }) => {
    await open(page, app, fullDraft(STEP.routing, (s) => { s.routing = { mode: "specific", markets: ["GB"] }; }));
    await page.locator("#addloc").click();
    await page.locator("#ml_name").fill("EU warehouse");
    await page.locator("#msq_loc").click();
    await page.locator('[data-msopt="loc"][data-v="DE"]').click();
    await expect(page.locator('[data-mslist="loc"]')).toBeVisible();
    await page.locator("[data-msave]").click();
    await expect(page.locator(".modal-bg")).toHaveCount(0);
    const s = await stored(page);
    expect(s.locs).toHaveLength(1);
    expect(s.locs[0]).toMatchObject({ name: "EU warehouse", markets: ["DE"] });
    await expect(page.locator("tbody")).toContainText("EU warehouse");
  });
});

test("a press that starts inside the modal and ends on the backdrop doesn't close it", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.shipping));
  await page.locator("#addcoll").click();
  await page.locator("#cl_name").fill("Heavy tubs");
  const name = await page.locator("#cl_name").boundingBox();
  await page.mouse.move(name.x + 10, name.y + 10);
  await page.mouse.down();
  await page.mouse.move(5, 5);
  await page.mouse.up();
  await expect(page.locator(".modal-bg")).toHaveCount(1);
  await expect(page.locator("#cl_name")).toHaveValue("Heavy tubs");

  await page.mouse.click(5, 5);
  await expect(page.locator(".modal-bg")).toHaveCount(0);
});

test("typing a number and clicking Next straight away advances with one click", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.business));
  await page.locator("#fld_years_in_business").click();
  await page.keyboard.type("12");
  await expect(page.locator("#fld_years_in_business")).toBeFocused();
  await next(page).click();
  await expect(heading(page)).toHaveText("Who we’ll work with");
  expect((await stored(page)).data.years_in_business).toBe("12");
});

test("typing a zone adjustment and clicking Next straight away advances with one click", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.shipping));
  await page.locator('[data-zchk="adjOn"]').check();
  await page.locator("#za_allv").fill("15");
  await next(page).click();
  await expect(heading(page)).toHaveText("Your products");
  expect((await stored(page)).zones[0].adjValue).toBe("15");
});

test("launch markets can be picked with the keyboard", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.markets));
  await page.locator("#msq_launch").focus();
  await expect(page.locator('[data-mslist="launch"]')).toBeVisible();
  await page.keyboard.type("spain");
  // Arrows walk the visible rows: the region's "Select all", then its options.
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('[data-msgroup="launch"][data-g="European Union"]')).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const es = page.locator('[data-msopt="launch"][data-v="ES"]');
  await expect(es).toBeFocused();
  await expect(es).toHaveAttribute("role", "option");
  await expect(es).toHaveAttribute("tabindex", "-1");
  await page.keyboard.press("Enter");
  await expect(es).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('[data-ms="launch"] .ms-chips')).toContainText("Spain");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("#msq_launch")).toBeFocused();

  await page.locator("#msq_launch").fill("");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const ca = page.locator('[data-msopt="launch"][data-v="CA"]');
  await expect(ca).toBeFocused();
  await page.keyboard.press(" ");
  await expect(ca).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press(" ");
  await expect(ca).toHaveAttribute("aria-selected", "false");
  await page.keyboard.press("Enter");
  await expect(ca).toHaveAttribute("aria-selected", "true");

  await page.keyboard.press("Escape");
  await expect(page.locator("#msq_launch")).toBeFocused();
  await expect(page.locator('[data-mslist="launch"]')).toBeHidden();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("Tab");
  const s = await stored(page);
  expect(s.markets).toEqual(["GB", "DE", "FR", "ES", "CA"]);
});

test("the location modal's market list works from the keyboard, and Escape closes the list before the modal", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.routing, (s) => { s.routing = { mode: "specific", markets: ["GB"] }; }));
  await page.locator("#addloc").click();
  await page.locator("#ml_name").fill("EU warehouse");
  await page.locator("#msq_loc").focus();
  const de = page.locator('[data-msopt="loc"][data-v="DE"]');
  for (let i = 0; i < 10 && !(await de.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("ArrowDown");
  await expect(de).toBeFocused();
  await page.keyboard.press(" ");
  await expect(de).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-mslist="loc"]')).toBeHidden();
  await expect(page.locator("#msq_loc")).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.locator("[data-msave]").press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await stored(page)).locs[0]).toMatchObject({ name: "EU warehouse", markets: ["DE"] });
});

test("tax form names like w9.constructor and w9.__proto__ are rejected without a page error", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.billing));
  for (const name of ["w9.constructor", "w9.__proto__", "w9.toString", "w9.hasOwnProperty"]) {
    await page.locator("#fld_w9").setInputFiles({ name, mimeType: "application/pdf", buffer: PDF });
    await expect(page.locator('[data-err="w9"]')).toHaveText("Use a PDF, PNG or JPG file.");
  }
  expect(await page.evaluate(() => Object.prototype.polluted)).toBeUndefined();
});

test("drafts naming prototype properties as countries are ignored", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.markets, (s) => {
    s.markets = ["GB", "constructor", "__proto__", "toString"];
    s.existing = ["constructor"];
    s.locs = [{ name: "X", country: "constructor", markets: ["__proto__", "GB"] }];
    s.data.hq_country = "constructor";
  }));
  await expect(heading(page)).toHaveText("Markets and checkout");
  const s = await stored(page);
  expect(s.markets).toEqual(["GB"]);
  expect(s.existing).toEqual([]);
  expect(s.locs[0].country).toBe("");
});

test("deleting a collection used by a rate flags the rate instead of applying it to every order", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.shipping));
  await page.locator("#addcoll").click();
  await page.locator("#cl_name").fill("Heavy tubs");
  await page.locator("#cl_skus").fill("TUB-001");
  await page.getByRole("button", { name: "Create collection" }).click();
  await page.locator('[data-zmode="custom"]').click();
  await page.locator("#zra0").fill("9");
  await page.locator('[data-zaddcond="0"]').click();
  await page.locator('[data-zc="0:0:type"]').selectOption("Product collection");
  const id = (await stored(page)).collections[0].id;
  await page.locator('[data-zc="0:0:value"]').selectOption(id);
  await expect(page.locator("#main")).not.toContainText("pick a collection");

  await page.locator(`[data-delcoll="${id}"]`).click();
  const z = (await stored(page)).zones[0];
  expect(z.ownRates[0].conditions).toEqual([expect.objectContaining({ type: "Product collection", value: "" })]);
  await expect(page.locator("#main")).not.toContainText("this rate applies to every order");
  await expect(page.locator('[role="status"]')).toContainText("Heavy tubs");
  await expect(page.locator("#main")).toContainText("Rate 1: pick a collection for the condition.");

  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("ob-onboarding-v6")); s.step = 10; localStorage.setItem("ob-onboarding-v6", JSON.stringify(s)); });
  await page.reload();
  await expect(page.locator("#main .note.warn").first()).toContainText("Shipping rates");
  await expect(page.locator("#launch")).toBeDisabled();
});

test("a long SKU exclusion list is kept whole, and an over-long one shows an error instead of being cut", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.products));
  const skus = Array.from({ length: 1500 }, (_, i) => `SKU-${String(i).padStart(6, "0")}`).join("\n");
  expect(skus.length).toBeGreaterThan(4000);
  await page.locator("#fld_no_intl_products").fill(skus);
  await expect(page.locator('[data-err="no_intl_products"]')).toBeHidden();
  expect((await stored(page)).data.no_intl_products).toBe(skus);
  await page.reload();
  await expect(page.locator("#fld_no_intl_products")).toHaveValue(skus);

  // No maxlength, so a paste is never cut short; the over-long value is pasted in one go.
  await expect(page.locator("#fld_no_intl_products")).not.toHaveAttribute("maxlength", /.*/);
  const huge = Array.from({ length: 6000 }, (_, i) => `SKU-${String(i).padStart(6, "0")}`).join("\n");
  await page.locator("#fld_no_intl_products").evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); }, huge);
  await expect(page.locator('[data-err="no_intl_products"]')).toContainText("under 50,000 characters");
  expect((await stored(page)).data.no_intl_products).toBe(huge);
  await page.reload();
  await expect(page.locator("#fld_no_intl_products")).toHaveValue(huge);
  await expect(page.locator('[data-err="no_intl_products"]')).toBeVisible();
});

test("submitting sends canonical acknowledgement ids only", async ({ page, app }) => {
  await open(page, app, fullDraft(STEP.review));
  const req = page.waitForRequest((r) => r.url().endsWith("/submit-onboarding"));
  await page.locator("#launch").click();
  const body = JSON.parse((await req).postData());
  expect(body.payload.acknowledgements.map((a) => a.id)).toEqual(["c1", "c2", "c3", "c5", "c6", "c7", "c8", "c9"]);
  expect(body.payload.acknowledgements.every((a) => a.accepted === true && a.text === undefined)).toBe(true);
  await expect(page.locator("#main h1")).toContainText("We’ve got everything");
});
