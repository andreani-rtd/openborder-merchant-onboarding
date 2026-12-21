import { readFile } from "node:fs/promises";
import { test, expect, open, fullDraft, stored, heading, next, TITLES, STEP, PDF, CODE } from "./fixtures.mjs";

test("the access code moves from the URL into sessionStorage", async ({ page, app }) => {
  await page.goto(`${app.url}/?code=${CODE}&utm=x`);
  await expect(heading(page)).toContainText("ready to sell worldwide");
  expect(new URL(page.url()).searchParams.get("code")).toBeNull();
  expect(new URL(page.url()).searchParams.get("utm")).toBe("x");
  expect(await page.evaluate(() => sessionStorage.getItem("ob-access-code"))).toBe(CODE);
});

test("end to end: walk every step, attach a W-9, submit and receive the email", async ({ page, app, smtp }) => {
  const before = smtp.messages.length;
  await open(page, app, fullDraft(0));
  for (let i = 0; i < TITLES.length - 1; i++) {
    await expect(heading(page)).toHaveText(TITLES[i]);
    if (i === STEP.billing) {
      await page.locator("#fld_w9").setInputFiles({ name: "w9.pdf", mimeType: "application/pdf", buffer: PDF });
      await expect(page.getByText("w9.pdf")).toBeVisible();
    }
    await next(page).click();
  }
  await expect(heading(page)).toHaveText("Review and submit");
  await expect(page.locator(".review")).toContainText("W-9: w9.pdf");

  const downloadPromise = page.waitForEvent("download");
  await page.locator("#download").click();
  const download = await downloadPromise;
  const copy = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(copy.brand_name).toBe("Acme Goods");
  expect(copy.bot_tasks).toBeUndefined();
  expect(copy.markets.checkout_costs.label).toBe("Shipping, tax, duty");

  const submit = page.locator("#launch");
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(heading(page)).toContainText("We’ve got everything");
  expect((await stored(page)).launched).toBe(true);

  await expect.poll(() => smtp.messages.length).toBe(before + 1);
  const { mail } = smtp.messages.at(-1);
  expect(mail.subject).toBe("Merchant onboarding: Acme Goods (test in United Kingdom)");
  const names = mail.attachments.map((a) => a.filename).sort();
  expect(names).toEqual(["W-9 - w9.pdf", "intake-prefill.json", "onboarding.json"]);
  const onboarding = JSON.parse(mail.attachments.find((a) => a.filename === "onboarding.json").content.toString());
  expect(onboarding.markets.launch).toEqual(["GB", "DE", "FR"]);
  expect(onboarding.shipping_zones).toHaveLength(1);
  expect(onboarding.shipping_zones[0].countries.map((c) => c.code)).toEqual(["GB", "DE", "FR"]);
  expect(onboarding.fulfillment.routing_by_market).toEqual({ GB: "Your warehouse", DE: "Your warehouse", FR: "Your warehouse" });
  expect(onboarding.tax_forms[0].form).toBe("W-9");
  expect(onboarding.acknowledgements.every((a) => a.accepted)).toBe(true);
});

test("a reload while submitting recovers to a usable Submit button", async ({ page, app, smtp }) => {
  await open(page, app, fullDraft(STEP.review));
  let pending;
  await page.route("**/.netlify/functions/submit-onboarding", (route) => { pending = route; });
  await page.locator("#launch").click();
  await expect(page.locator("#launch")).toHaveText("Submitting…");
  await expect(page.locator("#launch")).toBeDisabled();
  // Older versions saved "sending" and stayed stuck after a reload; make sure a saved one recovers.
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("ob-onboarding-v6")); s.subm = { state: "sending" }; localStorage.setItem("ob-onboarding-v6", JSON.stringify(s)); });

  await page.reload();
  await pending?.abort().catch(() => {});
  await page.unroute("**/.netlify/functions/submit-onboarding");
  await expect(page.locator("#launch")).toHaveText("Submit to OpenBorder");
  await expect(page.locator("#launch")).toBeEnabled();

  const before = smtp.messages.length;
  await page.locator("#launch").click();
  await expect(heading(page)).toContainText("We’ve got everything");
  await expect.poll(() => smtp.messages.length).toBe(before + 1);
});

test("a failed submission shows the server's message and keeps the answers", async ({ page, app, allowConsole }) => {
  allowConsole.push(/status of 429/);
  await open(page, app, fullDraft(STEP.review));
  await page.route("**/.netlify/functions/submit-onboarding", (route) => route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: "Too many submissions." }) }));
  await page.locator("#launch").click();
  await expect(page.getByRole("alert")).toContainText("Too many submissions.");
  await expect(page.locator("#launch")).toBeEnabled();
  expect((await stored(page)).data.company_name).toBe("Acme Goods");
});

test("without an access code the form explains it can't be submitted", async ({ page, app }) => {
  await page.goto(app.url);
  await page.evaluate((s) => localStorage.setItem("ob-onboarding-v6", JSON.stringify(s)), fullDraft(STEP.review));
  await page.reload();
  await expect(page.locator("#main")).toContainText("opened without the personal link");
  await expect(page.locator("#launch")).toBeDisabled();
});
