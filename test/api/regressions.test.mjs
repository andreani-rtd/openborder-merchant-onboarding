import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { validatePayload, isEmail, isCalendarDate, ACKNOWLEDGEMENTS, LIMITS } from "../../shared/schema.mjs";
import { docHtml, emailBody } from "../../netlify/lib/compose.mjs";
import { driveName, DRIVE_NAME_MAX } from "../../netlify/lib/google-drive.mjs";
import { readConfig } from "../../netlify/lib/config.mjs";
import { createHandler, SMTP_TIMEOUTS, DELIVERY_TIMEOUT_MS } from "../../netlify/functions/submit-onboarding.mjs";
import {
  JPG, OPS_ENV, PDF, PNG, call, googleEndpoints, makeRequest, mockGoogleSlackObgpt, opsHandler, parseDriveUpload, quietLogger, submission, tamEnv, validInput,
} from "../helpers.mjs";

const errorsOf = (patch) => validatePayload(validInput(patch)).errors;
const ok = (patch) => {
  const r = validatePayload(validInput(patch));
  assert.deepEqual(r.errors, []);
  return r.payload;
};
const canonical = (id) => ACKNOWLEDGEMENTS.find((a) => a.id === id).text;
const customRate = (p) => p.shipping_zones[1].custom_rates[0];

async function tamSetup(t, { env = {}, mockOpts, deps = {} } = {}) {
  const mock = await mockGoogleSlackObgpt(mockOpts);
  t.after(() => mock.close());
  const logger = quietLogger();
  const handler = createHandler({ env: tamEnv(mock, env), endpoints: googleEndpoints(mock), logger, now: () => new Date("2026-12-21T10:00:00Z"), ...deps });
  return { mock, logger, handler, uploads: () => mock.requests.filter((x) => x.path.startsWith("/upload")) };
}

/* ---------- acknowledgements ---------- */

test("acknowledgements: an empty list is refused", () => {
  assert.ok(errorsOf((p) => { p.acknowledgements = []; }).some((e) => /acknowledgements must all be accepted \(missing c1, c2, c3, c5, c6, c7, c8, c9\)/.test(e)));
});

test("acknowledgements: every one that applies must be present and accepted", () => {
  assert.ok(errorsOf((p) => { p.acknowledgements = p.acknowledgements.filter((a) => a.id !== "c7"); }).some((e) => /missing c7\)/.test(e)));
  assert.ok(errorsOf((p) => { p.acknowledgements[0].accepted = false; }).some((e) => /missing c1\)/.test(e)));
  assert.ok(errorsOf((p) => { p.acknowledgements[0].accepted = "true"; }).some((e) => /acknowledgements/.test(e)));
  // Grow needs the discount acknowledgement too.
  assert.ok(errorsOf((p) => { p.shopify_plan = "Grow"; }).some((e) => /missing c4\)/.test(e)));
});

test("acknowledgements: rewritten text, unknown ids and duplicates are refused", () => {
  assert.ok(errorsOf((p) => { p.acknowledgements[1].text = "Setup takes a day and is free forever."; }).some((e) => /text of “c2” was changed/.test(e)));
  assert.ok(errorsOf((p) => { p.acknowledgements.push({ id: "c99", text: "OpenBorder owes us money.", accepted: true }); }).some((e) => /“c99” isn’t one of ours/.test(e)));
  assert.ok(errorsOf((p) => { p.acknowledgements.push({ id: "c2", accepted: true }); }).some((e) => /“c2” is listed twice/.test(e)));
});

test("acknowledgements: the output always carries the canonical text, even when the caller sent the same text", () => {
  const p = ok((x) => { x.acknowledgements[1].text = canonical("c2"); });
  assert.deepEqual(p.acknowledgements.map((a) => a.id), ["c1", "c2", "c3", "c5", "c6", "c7", "c8", "c9"]);
  for (const a of p.acknowledgements) assert.deepEqual(a, { id: a.id, text: canonical(a.id), accepted: true });
  assert.match(emailBody(p), new RegExp(canonical("c9")));
});

test("acknowledgements: which ones apply follows the platform, plan and markets", () => {
  const p = ok((x) => {
    x.platform = "bigcommerce"; x.shopify_plan = null; x.store = { url: "acme.mybigcommerce.com", bigcommerce_plan: "Pro" };
    x.markets.launch = ["CA"]; x.markets.existing = []; x.markets.test_order_market = "CA";
    x.fulfillment.routing = [{ location: "Toronto DC", type: "primary", markets: ["CA"] }];
    x.shipping_zones = [{ ...x.shipping_zones[1] }];
    x.acknowledgements = ["c2", "c3", "c7", "c9"].map((id) => ({ id, accepted: true }));
  });
  assert.deepEqual(p.acknowledgements.map((a) => a.id), ["c2", "c3", "c7", "c9"]);
});

/* ---------- conditions and collection rules ---------- */

test("custom rate conditions: missing, unknown and non-string types are refused", () => {
  for (const type of [undefined, null, "", "Moon phase", 42, ["Weight based"], { type: "Weight based" }]) {
    const errors = errorsOf((p) => { customRate(p).conditions = [{ type, comparison: "Less than", value: "100", unit: "CAD" }]; });
    assert.ok(errors.some((e) => /conditions\[0\]\.type/.test(e)), `${JSON.stringify(type)}: ${errors}`);
  }
});

test("custom rate conditions: each type needs its own valid fields", () => {
  const bad = [
    { type: "Order type", value: "constructor" },
    { type: "Order type", value: "" },
    { type: "Product collection", value: "" },
    { type: "Product collection", value: "Nope" },
    { type: "Weight based", comparison: "Greater than", value: "abc", unit: "kg" },
    { type: "Weight based", comparison: "Greater than", value: "-1", unit: "kg" },
    { type: "Weight based", comparison: "Greater than", value: "5", unit: "furlongs" },
    { type: "Weight based", value: "5", unit: "kg" },
    { type: "Order value", comparison: "Less than", value: "100", unit: "kg" },
  ];
  for (const c of bad) assert.ok(errorsOf((p) => { customRate(p).conditions = [c]; }).some((e) => /conditions\[0\]/.test(e)), JSON.stringify(c));
});

test("custom rate conditions are normalized to exactly the fields their type uses", () => {
  const p = ok((x) => {
    customRate(x).conditions = [
      { type: "Order type", comparison: "Less than", value: "subscription", unit: "kg" },
      { type: "Product collection", comparison: "Greater than", value: "Heavy tubs", unit: "g" },
      { type: "Weight based", comparison: "Greater than", value: "2.5", unit: "kg" },
    ];
  });
  assert.deepEqual(p.shipping_zones[1].custom_rates[0].conditions, [
    { type: "Order type", value: "subscription" },
    { type: "Product collection", value: "Heavy tubs" },
    { type: "Weight based", comparison: "Greater than", value: "2.5", unit: "kg" },
  ]);
});

test("collection rules need a collection, order type, action and (unless free shipping) a value", () => {
  const rule = (p) => p.shipping_zones[0].collection_rules[0];
  assert.ok(errorsOf((p) => { delete rule(p).action; }).some((e) => /collection_rules\[0\]\.action is required/.test(e)));
  assert.ok(errorsOf((p) => { delete rule(p).order_type; }).some((e) => /order_type is required/.test(e)));
  assert.ok(errorsOf((p) => { Object.assign(rule(p), { action: "Increase", value: null }); }).some((e) => /needs a value/.test(e)));
  assert.equal(ok((p) => { rule(p).value = 7; }).shipping_zones[0].collection_rules[0].value, null);
  assert.ok(errorsOf((p) => { p.shipping_zones[0].adjustment.all_orders = {}; }).some((e) => /needs a type and a percentage/.test(e)));
});

test("Doc and email rendering never throw on odd conditions, even ones that skipped validation", () => {
  const p = ok();
  p.shipping_zones[1].custom_rates[0].conditions = [{ type: 42 }, {}, null, { type: "Order type", value: "constructor" }, { type: "Weight based", value: 3 }];
  p.shipping_zones[0].collection_rules = [{ collection: "X", order_type: "__proto__", action: null, value: null }];
  p.shipping_zones[0].adjustment = { mode: "by_order_type", by_order_type: { toString: {} } };
  const html = docHtml(p, []);
  assert.match(html, /order type is constructor/);
  assert.doesNotMatch(html, /function|\[native code\]/);
  assert.doesNotThrow(() => emailBody(p));
});

test("tam-doc: an invalid condition is refused before anything reaches Google", async (t) => {
  const { mock, handler } = await tamSetup(t);
  for (const type of [undefined, "Moon phase", 7]) {
    const r = await call(handler, makeRequest(submission((p) => { customRate(p).conditions = [{ type, value: "x" }]; }, {
      files: [{ field: "w9", filename: "w9.pdf", base64: PDF.toString("base64") }],
    })));
    assert.equal(r.status, 400, r.text);
    assert.equal(r.headers.get("content-type"), "application/json");
  }
  assert.equal(mock.requests.length, 0);
});

test("an unexpected error anywhere returns a clean JSON 500 and sends nothing", async () => {
  const { handler, sent, logger } = opsHandler({}, { now: () => new Date(Number.NaN) });
  const r = await call(handler, makeRequest(submission()));
  assert.equal(r.status, 500);
  assert.equal(r.headers.get("content-type"), "application/json");
  assert.match(r.json.error, /Submissions aren’t available right now/);
  assert.doesNotMatch(r.text, /RangeError|Invalid time|at /);
  assert.ok(logger.lines.some((l) => /failed unexpectedly/.test(l)));
  assert.equal(sent.length, 0);
});

/* ---------- Drive file names ---------- */

test("Drive names keep the tax form's extension however long the brand and filename are", () => {
  const brand = "B".repeat(LIMITS.brandName);
  for (const ext of ["pdf", "png", "jpg", "jpeg"]) {
    const filename = `${"f".repeat(100 - ext.length - 1)}.${ext}`;
    const n = driveName(`${brand} - W-8BEN`, filename);
    assert.ok(n.length <= DRIVE_NAME_MAX, `${n.length}`);
    assert.ok(n.endsWith(` - ${filename}`), n);
  }
  assert.equal(driveName("Acme - W-9", "w9.pdf"), "Acme - W-9 - w9.pdf");
  assert.equal(driveName("x".repeat(300)).length, DRIVE_NAME_MAX);
});

test("tam-doc uploads tax forms under names that end in their real extension", async (t) => {
  const { handler, uploads } = await tamSetup(t);
  const long = `${"scan of our signed tax form ".repeat(6)}`;
  const r = await call(handler, makeRequest(submission((p) => { p.brand_name = "Acme ".repeat(30).trim(); }, {
    files: [
      { field: "w9", filename: `${long}.PDF`, base64: PDF.toString("base64") },
      { field: "w8", filename: `${long}.jpeg`, base64: JPG.toString("base64") },
    ],
  })));
  assert.equal(r.status, 200, r.text);
  const [w9, w8] = uploads().slice(0, 2).map(parseDriveUpload);
  assert.match(w9.meta.name, /\.pdf$/);
  assert.match(w8.meta.name, /\.jpeg$/);
  for (const u of [w9, w8]) assert.ok(u.meta.name.length <= DRIVE_NAME_MAX);
  assert.equal(w9.contentType, "application/pdf");
  assert.equal(w8.contentType, "image/jpeg");
});

test("a PNG tax form keeps .png in Drive", async (t) => {
  const { handler, uploads } = await tamSetup(t);
  const r = await call(handler, makeRequest(submission(null, { files: [{ field: "w9", filename: "w9.png", base64: PNG.toString("base64") }] })));
  assert.equal(r.status, 200);
  assert.equal(parseDriveUpload(uploads()[0]).meta.name, "Acme Goods - W-9 - w9.png");
});

/* ---------- SKU exclusion list ---------- */

test("the SKU exclusion list takes thousands of SKUs and refuses (never truncates) too many", () => {
  const skus = (n) => Array.from({ length: n }, (_, i) => `SKU-${String(i).padStart(6, "0")}`);
  const p = ok((x) => { x.products.skus_not_for_international = skus(4000); });
  assert.equal(p.products.skus_not_for_international.length, 4000);
  assert.ok(errorsOf((x) => { x.products.skus_not_for_international = skus(LIMITS.skuExclusions + 1); }).some((e) => /at most 5000 entries/.test(e)));
  assert.ok(errorsOf((x) => { x.products.skus_not_for_international = ["S".repeat(LIMITS.sku + 1)]; }).some((e) => /100 characters or fewer/.test(e)));
});

test("a full SKU exclusion list fits under the onboarding.json cap end to end", async () => {
  const { handler, sent } = opsHandler();
  const skus = Array.from({ length: LIMITS.skuExclusions }, (_, i) => `SKU-${String(i).padStart(5, "0")}`);
  assert.ok(skus.join("\n").length <= LIMITS.skuExclusionChars);
  const r = await call(handler, makeRequest(submission((p) => { p.products.skus_not_for_international = skus; })));
  assert.equal(r.status, 200, r.text);
  const json = JSON.parse(sent[0].mail.attachments[0].content);
  assert.equal(json.products.skus_not_for_international.length, LIMITS.skuExclusions);
});

/* ---------- delivery timeouts ---------- */

test("SMTP connections have connection, greeting and socket timeouts", async () => {
  const { handler, sent } = opsHandler();
  assert.equal((await call(handler, makeRequest(submission()))).status, 200);
  const o = sent[0].opts;
  assert.equal(o.connectionTimeout, SMTP_TIMEOUTS.connectionTimeout);
  assert.equal(o.greetingTimeout, SMTP_TIMEOUTS.greetingTimeout);
  assert.equal(o.socketTimeout, SMTP_TIMEOUTS.socketTimeout);
  for (const v of Object.values(SMTP_TIMEOUTS)) assert.ok(v >= 10_000 && v <= 15_000);
  assert.ok(DELIVERY_TIMEOUT_MS + 10_000 < 65_000);
});

test("a stalled SMTP server is cut off at the delivery deadline", async (t) => {
  // Accepts the TCP connection and never says hello.
  const sockets = new Set();
  const server = net.createServer((s) => { sockets.add(s); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { for (const s of sockets) s.destroy(); server.close(); });
  const logger = quietLogger();
  const handler = createHandler({ env: { ...OPS_ENV, BOT_SMTP_HOST: "127.0.0.1", BOT_SMTP_PORT: String(server.address().port) }, logger, deliveryTimeoutMs: 300 });
  const started = Date.now();
  const r = await call(handler, makeRequest(submission()));
  assert.equal(r.status, 502);
  assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`);
  assert.ok(logger.lines.some((l) => /Onboarding delivery \(ops-bot\) failed/.test(l)));
});

test("Google and Slack requests all carry an abort signal", async (t) => {
  const mock = await mockGoogleSlackObgpt();
  t.after(() => mock.close());
  const seen = [];
  const handler = createHandler({
    env: tamEnv(mock), endpoints: googleEndpoints(mock), logger: quietLogger(),
    fetch: (url, init) => { seen.push({ url: String(url), signal: init?.signal }); return fetch(url, init); },
  });
  assert.equal((await call(handler, makeRequest(submission()))).status, 200);
  assert.deepEqual(seen.map((s) => new URL(s.url).pathname), ["/token", "/upload/drive/v3/files", "/upload/drive/v3/files", "/upload/drive/v3/files", "/slack"]);
  for (const s of seen) assert.ok(s.signal instanceof AbortSignal, s.url);
});

test("a stalled Drive upload is cut off at the delivery deadline", async (t) => {
  const { handler, logger } = await tamSetup(t, {
    mockOpts: { upload: () => ({ delay: 5000, json: { id: "late", webViewLink: "https://drive.google.com/file/d/late/view" } }) },
    deps: { deliveryTimeoutMs: 300 },
  });
  const started = Date.now();
  const r = await call(handler, makeRequest(submission()));
  assert.equal(r.status, 502);
  assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`);
  assert.ok(logger.lines.some((l) => /Onboarding delivery \(tam-doc\) failed/.test(l)));
});

test("OBGPT_TIMEOUT_MS is clamped to 100..10000 ms", () => {
  const t = (v) => readConfig({ OBGPT_TIMEOUT_MS: v }).obgpt.timeoutMs;
  assert.equal(t(undefined), 5000);
  assert.equal(t("2500"), 2500);
  assert.equal(t("999999999"), 10_000);
  assert.equal(t("10001"), 10_000);
  assert.equal(t("0"), 100);
  assert.equal(t("5"), 100);
  assert.equal(t("-5"), 5000);
  assert.equal(t("abc"), 5000);
});

/* ---------- stricter schema checks ---------- */

test("text fields must be strings: a numeric brand_name is refused", () => {
  for (const v of [12345, 0, true, ["Acme"], { name: "Acme" }]) {
    assert.ok(errorsOf((p) => { p.brand_name = v; }).some((e) => /brand_name must be text/.test(e)), JSON.stringify(v));
  }
  assert.ok(errorsOf((p) => { p.store.collaborator_code = 1234; }).some((e) => /store.collaborator_code must be text/.test(e)));
  assert.equal(ok((p) => { p.business.years_in_business = "4"; }).business.years_in_business, 4);
});

test("emails with misplaced dots or hyphens are refused", () => {
  for (const bad of ["a..b@acme.example", ".ab@acme.example", "ab.@acme.example", "ab@acme..example", "ab@.acme.example", "ab@acme.example.",
    "ab@-acme.example", "ab@acme-.example", "ab@sub.-acme.example", "ab@acme.e", "ab@acme.123", "a b@acme.example", "ab@acme_x.example"]) {
    assert.equal(isEmail(bad), false, bad);
  }
  for (const good of ["ada@acme.example", "first.last+tag@sub-domain.acme.co.uk", "a_b-c@x1.io", "A.B@ACME.EXAMPLE"]) assert.equal(isEmail(good), true, good);
});

test("the email check stays fast on hostile input", () => {
  const inputs = [
    `${"a.".repeat(31)}a@${"b-".repeat(90)}!`, `a@${"a.".repeat(120)}`, `a@${"a-".repeat(125)}`, `${"a".repeat(64)}@${"a".repeat(63)}.${"a".repeat(120)}1`,
    `a@${"a".repeat(61)}-.${"b".repeat(61)}-.${"c".repeat(61)}-.c1`,
  ];
  for (const s of inputs) {
    const started = process.hrtime.bigint();
    for (let i = 0; i < 200; i++) isEmail(s);
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    assert.ok(ms < 200, `${ms} ms for ${s.slice(0, 30)}…`);
  }
});

test("impossible calendar dates are refused", () => {
  for (const d of ["2027-02-31", "2027-02-29", "2027-04-31", "2027-13-01", "2027-00-10", "2027-01-00", "2027-1-01", "0099-01-01"]) {
    assert.equal(isCalendarDate(d), false, d);
    assert.ok(errorsOf((p) => { p.markets.switch_deadline = d; }).some((e) => /switch_deadline must be a date/.test(e)), d);
  }
  for (const d of ["2028-02-29", "2027-12-31", "2027-03-01"]) assert.equal(isCalendarDate(d), true, d);
});
