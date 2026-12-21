import test from "node:test";
import assert from "node:assert/strict";
import { validatePayload, checkoutCosts, deriveBotTasks, LIMITS, isEmail } from "../../shared/schema.mjs";
import { validInput } from "../helpers.mjs";

const ok = (input, opts) => {
  const r = validatePayload(input, opts);
  assert.deepEqual(r.errors, []);
  return r.payload;
};
const errorsOf = (patch) => validatePayload(validInput(patch)).errors;

test("a complete submission validates into the canonical onboarding.json", () => {
  const p = ok(validInput(), { submittedAt: "2026-12-21T10:00:00.000Z" });
  assert.equal(p.schema_version, 2);
  assert.equal(p.submitted_at, "2026-12-21T10:00:00.000Z");
  assert.equal(p.brand_name, "Acme Goods");
  assert.equal(p.platform, "shopify");
  assert.equal(p.shopify_plan, "Plus");
  assert.deepEqual(p.markets.launch, ["GB", "DE", "CA"]);
  assert.equal(p.markets.test_order_market, "GB");
  assert.deepEqual(p.markets.tax_inclusive_launch, ["GB", "DE"]);
  assert.equal(p.fulfillment.model, "3pl");
  assert.equal(p.fulfillment.threepl_name, "Fast 3PL");
  assert.equal(p.fulfillment.wms, "ShipHero");
  assert.equal(p.fulfillment.wms_integrated, true);
  assert.deepEqual(p.fulfillment.carriers, { first_mile: "OpenBorder UPS", international: "chosen_by_openborder" });
  assert.deepEqual(p.fulfillment.routing_by_market, { GB: "Fast 3PL", DE: "Fast 3PL", CA: "Toronto DC" });
  assert.deepEqual(p.shipping_zones[0].countries, [{ code: "GB", name: "United Kingdom" }, { code: "DE", name: "Germany" }]);
  assert.equal(p.shipping_zones[1].custom_rates[0].amount, 12.5);
  assert.equal(p.subscriptions.provider, "Recharge");
  assert.equal(p.contacts.main.email, "ada@acme.example");
  assert.deepEqual(p.tax_forms, []);
  assert.ok(Array.isArray(p.bot_tasks) && p.bot_tasks.length > 5);
  assert.equal(p.intake_prefill.customer_name, "Acme Goods");
  assert.equal(p.intake_prefill.threepl_name, "Fast 3PL");
});

test("unknown keys are dropped and server-owned fields can't be supplied by the caller", () => {
  const input = validInput((p) => {
    p.subject = "Injected subject";
    p.body = "Injected body";
    p.bot_tasks = [{ task: "Wire money", status: "auto" }];
    p.intake_prefill = { customer_name: "Evil" };
    p.tax_forms = [{ form: "fake" }];
    p.schema_version = 99;
    p.contacts.main.isAdmin = true;
  });
  const p = ok(input);
  assert.equal(p.subject, undefined);
  assert.equal(p.body, undefined);
  assert.ok(!p.bot_tasks.some((t) => t.task === "Wire money"));
  assert.equal(p.intake_prefill.customer_name, "Acme Goods");
  assert.deepEqual(p.tax_forms, []);
  assert.equal(p.schema_version, 2);
  assert.equal(p.contacts.main.isAdmin, undefined);
});

test("checkout costs map every combination and are never null", () => {
  const all = [[], ["Tax"], ["Duties"], ["Shipping"], ["Tax", "Duties"], ["Tax", "Shipping"], ["Duties", "Shipping"], ["Tax", "Duties", "Shipping"]];
  const labels = new Set();
  for (const combo of all) {
    const c = checkoutCosts(combo);
    assert.ok(c.label, `label for ${combo.join("+") || "nothing"}`);
    labels.add(c.label);
    assert.deepEqual(c.customer_pays, { tax: combo.includes("Tax"), duties: combo.includes("Duties"), shipping: combo.includes("Shipping") });
    assert.deepEqual(c.merchant_covers, ["Tax", "Duties", "Shipping"].filter((x) => !combo.includes(x)));
  }
  assert.equal(labels.size, 8);
  assert.equal(checkoutCosts(["Duties"]).label, "Duty only");
  assert.equal(checkoutCosts(["Tax"]).label, "Tax only");
  assert.equal(checkoutCosts(["Duties", "Shipping"]).label, "Shipping and duty");
  assert.equal(checkoutCosts(["Shipping", "Duties"]).label, "Shipping and duty");
  for (const combo of all.slice(1)) {
    const p = ok(validInput((x) => { x.markets.checkout_costs.customer_pays = combo; }));
    assert.equal(p.markets.checkout_costs.label, checkoutCosts(combo).label);
    assert.notEqual(p.intake_prefill.checkout_costs, null);
  }
});

test("Shopify Basic is refused and a Shopify store must give its plan", () => {
  assert.ok(errorsOf((p) => { p.shopify_plan = "Basic"; }).some((e) => /Basic/.test(e)));
  assert.ok(errorsOf((p) => { delete p.shopify_plan; }).some((e) => /shopify_plan is required/.test(e)));
  assert.ok(errorsOf((p) => { p.shopify_plan = "Ultra"; }).some((e) => /unknown value/.test(e)));
});

test("BigCommerce stores get BigCommerce tasks and never Shopify tasks", () => {
  const p = ok(validInput((x) => { x.platform = "bigcommerce"; x.shopify_plan = "Basic"; x.store = { url: "acme.mybigcommerce.com", bigcommerce_plan: "Pro" }; }));
  assert.equal(p.shopify_plan, null);
  const tasks = p.bot_tasks.map((t) => t.task).join("\n");
  assert.match(tasks, /BigCommerce/);
  assert.doesNotMatch(tasks, /Shopify/);
  assert.equal(p.intake_prefill.bigcommerce_store, "acme.mybigcommerce.com");
  assert.equal(p.intake_prefill.shopify_store, undefined);
});

test("direct API stores get API tasks only", () => {
  const p = ok(validInput((x) => { x.platform = "direct_api"; x.store = { api_platform: "WooCommerce", api_scope: ["Order creation"], api_sandbox_first: true }; }));
  const tasks = p.bot_tasks.map((t) => t.task).join("\n");
  assert.match(tasks, /API/);
  assert.doesNotMatch(tasks, /Shopify|BigCommerce/);
});

test("Shopify tasks cover the collaborator request and held tax-inclusive markets", () => {
  const tasks = deriveBotTasks(ok(validInput()));
  assert.ok(tasks.some((t) => /collaborator request/.test(t.task) && /1234/.test(t.note)));
  assert.ok(tasks.some((t) => /Tax-inclusive/.test(t.task) && t.status === "hold"));
  assert.ok(tasks.some((t) => /ShipHero API keys/.test(t.task) && /Fast 3PL/.test(t.note)));
});

test("routing allows one location per country and must cover every launch market", () => {
  assert.ok(errorsOf((p) => { p.fulfillment.routing[1].markets = ["CA", "GB"]; }).some((e) => /more than one location/.test(e)));
  assert.ok(errorsOf((p) => { p.fulfillment.routing[1].markets = []; }).some((e) => /Canada has no location/.test(e)));
  assert.ok(errorsOf((p) => { p.fulfillment.routing[0].markets.push("FR"); }).some((e) => /isn’t a launch market/.test(e)));
});

test("shipping zones: one zone per country, every market zoned, no decrease past 100%", () => {
  assert.ok(errorsOf((p) => { p.shipping_zones[1].countries = ["CA", "GB"]; }).some((e) => /more than one zone/.test(e)));
  assert.ok(errorsOf((p) => { p.shipping_zones.pop(); }).some((e) => /Canada has no shipping zone/.test(e)));
  assert.ok(errorsOf((p) => { p.shipping_zones[0].adjustment.all_orders = { type: "Decrease", percent: 150 }; }).some((e) => /decrease can’t be more than 100%/.test(e)));
  assert.ok(errorsOf((p) => { p.shipping_zones[0].collection_rules = [{ collection: "Heavy tubs", order_type: "all", action: "Decrease", value: 120 }]; }).some((e) => /more than 100%/.test(e)));
  assert.ok(errorsOf((p) => { p.shipping_zones[0].collection_rules[0].collection = "Ghost"; }).some((e) => /doesn’t exist/.test(e)));
  assert.ok(errorsOf((p) => { p.shipping_zones[1].custom_rates[0].amount = -1; }).length);
  assert.ok(errorsOf((p) => { delete p.shipping_zones[1].custom_rates[0].amount; }).some((e) => /amount is required/.test(e)));
  const p = ok(validInput((x) => { x.shipping_zones[0].adjustment.all_orders = { type: "Decrease", percent: 100 }; }));
  assert.equal(p.shipping_zones[0].adjustment.all_orders.percent, 100);
});

test("markets: at least one launch market, and the test market must be one of them", () => {
  assert.ok(errorsOf((p) => { p.markets.launch = []; p.fulfillment.routing.forEach((r) => { r.markets = []; }); p.shipping_zones = []; }).some((e) => /at least one market/.test(e)));
  assert.ok(errorsOf((p) => { p.markets.test_order_market = "FR"; }).some((e) => /must be one of the launch markets/.test(e)));
  assert.ok(errorsOf((p) => { p.markets.test_order_market = "XX"; }).some((e) => /country code/.test(e)));
  assert.ok(errorsOf((p) => { p.markets.checkout_costs.customer_pays = []; }).some((e) => /at least one cost/.test(e)));
  const p = ok(validInput((x) => { x.markets.sells_internationally_today = false; }));
  assert.deepEqual(p.markets.existing, []);
});

test("brand_name is trimmed, single-line and capped at 150 characters", () => {
  const p = ok(validInput((x) => { x.brand_name = "  Acme\r\nBcc: evil@example.com\u0000\u202e  "; }));
  assert.equal(p.brand_name, "Acme Bcc: evil@example.com");
  assert.ok(errorsOf((x) => { x.brand_name = "A".repeat(LIMITS.brandName + 1); }).some((e) => /150 characters/.test(e)));
  assert.ok(errorsOf((x) => { x.brand_name = "   "; }).some((e) => /brand_name is required/.test(e)));
  assert.ok(errorsOf((x) => { x.brand_name = { toString: "x" }; }).some((e) => /must be text/.test(e)));
});

test("multiline answers keep their line breaks; single-line answers don't", () => {
  const p = ok(validInput((x) => { x.markets.checkout_notes = "Line one\r\nLine two"; x.legal_name = "Acme\nLLC"; }));
  assert.equal(p.markets.checkout_notes, "Line one\nLine two");
  assert.equal(p.legal_name, "Acme LLC");
});

test("all acknowledgements must be accepted", () => {
  assert.ok(errorsOf((p) => { p.acknowledgements[0].accepted = false; }).some((e) => /acknowledgements/.test(e)));
});

test("emails are validated strictly and lowercased", () => {
  assert.ok(errorsOf((p) => { p.contacts.main.email = "not-an-email"; }).some((e) => /contacts.main.email/.test(e)));
  assert.ok(errorsOf((p) => { p.contacts.billing.email = "a@b.com\r\nBcc: x@y.com"; }).some((e) => /contacts.billing.email/.test(e)));
  const p = ok(validInput((x) => { x.contacts.main.email = "  Ada@Acme.Example "; }));
  assert.equal(p.contacts.main.email, "ada@acme.example");
  assert.equal(isEmail("a".repeat(65) + "@x.com"), false);
  assert.equal(isEmail(`a@${"b".repeat(250)}.com`), false);
});

test("lists are capped and malformed shapes are reported, not thrown", () => {
  assert.ok(errorsOf((p) => { p.contacts.additional = Array.from({ length: LIMITS.contacts + 1 }, () => ({ name: "x" })); }).some((e) => /at most/.test(e)));
  for (const bad of [null, "string", 42, [], { contacts: "x", markets: [] }]) {
    const r = validatePayload(bad);
    assert.ok(r.errors.length > 0);
  }
});

test("tax form metadata comes from the server, not the payload", () => {
  const forms = [{ field: "w9", form: "W-9", filename: "w9.pdf", content_type: "application/pdf", size_bytes: 10, sha256: "ab" }];
  const p = ok(validInput(), { taxForms: forms });
  assert.deepEqual(p.tax_forms, forms);
  assert.equal(p.intake_prefill.tax_form, "W-9: w9.pdf");
});
