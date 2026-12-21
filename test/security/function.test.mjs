import test from "node:test";
import assert from "node:assert/strict";
import { createHandler, MAX_BODY_BYTES } from "../../netlify/functions/submit-onboarding.mjs";
import { accessCodeMatches, createRateLimiter } from "../../netlify/lib/security.mjs";
import { CODE, OPS_ENV, call, makeRequest, opsHandler, quietLogger, submission } from "../helpers.mjs";

test("every method except POST gets 405 with Allow: POST and no diagnostics", async () => {
  const { handler, sent } = opsHandler();
  for (const method of ["GET", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    const r = await call(handler, makeRequest(null, { method, raw: method === "GET" || method === "HEAD" ? undefined : "{}" }));
    assert.equal(r.status, 405, method);
    assert.equal(r.headers.get("allow"), "POST");
    assert.doesNotMatch(r.text, /SMTP|GOOGLE|SUBMIT_MODE|configured|ops-bot/i);
  }
  assert.equal(sent.length, 0);
});

test("responses are JSON, uncached and nosniff", async () => {
  const { handler } = opsHandler();
  const r = await call(handler, makeRequest(submission()));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "application/json");
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
});

test("no ONBOARDING_ACCESS_CODE fails closed with 503", async () => {
  for (const code of [undefined, "", "   "]) {
    const { handler, sent, logger } = opsHandler({ ONBOARDING_ACCESS_CODE: code });
    const r = await call(handler, makeRequest(submission(), { headers: { "x-onboarding-code": code ?? "" } }));
    assert.equal(r.status, 503);
    assert.doesNotMatch(r.text, /ONBOARDING_ACCESS_CODE/);
    assert.ok(logger.lines.some((l) => /ONBOARDING_ACCESS_CODE/.test(l)));
    assert.equal(sent.length, 0);
  }
});

test("SUBMIT_MODE only accepts ops-bot or tam-doc; anything else is a generic 500", async () => {
  for (const mode of [undefined, "", "OPS", "tam", "ops-bot ; rm", "email"]) {
    const { handler, sent, logger } = opsHandler({ SUBMIT_MODE: mode });
    const r = await call(handler, makeRequest(submission()));
    assert.equal(r.status, 500, String(mode));
    assert.doesNotMatch(r.text, /SUBMIT_MODE|ops-bot|tam-doc/);
    assert.ok(logger.lines.some((l) => /SUBMIT_MODE/.test(l)));
    assert.equal(sent.length, 0);
  }
});

test("missing mode settings are logged by name and the caller gets a generic 500", async () => {
  const { handler, logger } = opsHandler({ BOT_SMTP_PASSWORD: "" });
  const r = await call(handler, makeRequest(submission()));
  assert.equal(r.status, 500);
  assert.doesNotMatch(r.text, /BOT_SMTP/);
  assert.ok(logger.lines.some((l) => /BOT_SMTP_PASSWORD/.test(l)));

  const tam = createHandler({ env: { SUBMIT_MODE: "tam-doc", ONBOARDING_ACCESS_CODE: CODE }, logger: quietLogger() });
  assert.equal((await call(tam, makeRequest(submission()))).status, 500);
});

test("only application/json is accepted", async () => {
  const { handler } = opsHandler();
  for (const ct of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/json-patch+json", null]) {
    const r = await call(handler, makeRequest(submission(), { headers: { "content-type": ct } }));
    assert.equal(r.status, 415, String(ct));
  }
  assert.equal((await call(handler, makeRequest(submission(), { headers: { "content-type": "application/json; charset=UTF-8" } }))).status, 200);
});

test("cross-origin and origin-less requests are refused", async () => {
  const { handler, sent } = opsHandler();
  const cases = [
    { origin: null },
    { origin: "https://evil.example" },
    { origin: "null" },
    { origin: "https://onboarding.example.evil.example" },
    { "sec-fetch-site": "cross-site" },
    { "sec-fetch-site": "same-site" },
  ];
  for (const headers of cases) assert.equal((await call(handler, makeRequest(submission(), { headers }))).status, 403, JSON.stringify(headers));
  assert.equal(sent.length, 0);
  assert.equal((await call(handler, makeRequest(submission(), { headers: { "sec-fetch-site": null } }))).status, 200);
});

test("ALLOWED_ORIGINS adds extra trusted origins", async () => {
  const { handler } = opsHandler({ ALLOWED_ORIGINS: "https://preview.example, https://other.example" });
  const r = await call(handler, makeRequest(submission(), { headers: { origin: "https://other.example" } }));
  assert.equal(r.status, 200);
});

test("rate limiting is per IP and answers 429 with Retry-After", async () => {
  const { handler } = opsHandler({ RATE_LIMIT_MAX: "2", RATE_LIMIT_WINDOW_SECONDS: "60" });
  const ip = { ip: "198.51.100.1" };
  assert.equal((await call(handler, makeRequest(submission()), ip)).status, 200);
  assert.equal((await call(handler, makeRequest(submission()), ip)).status, 200);
  const r = await call(handler, makeRequest(submission()), ip);
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers.get("retry-after")) > 0);
  assert.equal((await call(handler, makeRequest(submission()), { ip: "198.51.100.2" })).status, 200);
  // Invalid requests count too, so guessing access codes is throttled.
  const bad = await call(handler, makeRequest(submission(), { headers: { "x-onboarding-code": "guess" } }), { ip: "198.51.100.2" });
  assert.equal(bad.status, 403);
  assert.equal((await call(handler, makeRequest(submission(), { headers: { "x-onboarding-code": "guess2" } }), { ip: "198.51.100.2" })).status, 429);
});

test("the rate limiter window resets", () => {
  let t = 0;
  const rl = createRateLimiter({ max: 1, windowMs: 1000, now: () => t });
  assert.equal(rl.hit("a").allowed, true);
  assert.equal(rl.hit("a").allowed, false);
  t = 1000;
  assert.equal(rl.hit("a").allowed, true);
});

test("body size is checked in UTF-8 bytes before parsing", async () => {
  const { handler } = opsHandler();
  // Under the limit in characters, over it in bytes.
  const chars = Math.floor(MAX_BODY_BYTES / 3) + 10;
  const raw = JSON.stringify({ payload: { brand_name: "€".repeat(chars) } });
  assert.ok(raw.length < MAX_BODY_BYTES && Buffer.byteLength(raw) > MAX_BODY_BYTES);
  assert.equal((await call(handler, makeRequest(null, { raw }))).status, 413);
  const big = await call(handler, makeRequest(null, { raw: "{}", headers: { "content-length": String(MAX_BODY_BYTES + 1) } }));
  assert.equal(big.status, 413);
});

test("invalid JSON and non-object bodies are 400", async () => {
  const { handler } = opsHandler();
  for (const raw of ["{", "null", "[]", "42", '"x"']) assert.equal((await call(handler, makeRequest(null, { raw }))).status, 400, raw);
});

test("the honeypot drops the submission while looking successful", async () => {
  const { handler, sent, logger } = opsHandler();
  const r = await call(handler, makeRequest(submission(null, { website2: "http://spam.example" })));
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true });
  assert.equal(sent.length, 0);
  assert.ok(logger.lines.some((l) => /honeypot/.test(l)));
});

test("the access code is required, compared in constant time, and read from the header or body", async () => {
  const { handler, sent } = opsHandler();
  assert.equal((await call(handler, makeRequest(submission(), { headers: { "x-onboarding-code": null } }))).status, 403);
  assert.equal((await call(handler, makeRequest(submission(), { headers: { "x-onboarding-code": "wrong" } }))).status, 403);
  assert.equal((await call(handler, makeRequest(submission(), { headers: { "x-onboarding-code": `${CODE}x` } }))).status, 403);
  assert.equal((await call(handler, makeRequest(submission(), { headers: { "x-onboarding-code": "" } }))).status, 403);
  assert.equal(sent.length, 0);
  assert.equal((await call(handler, makeRequest(submission(null, { accessCode: CODE }), { headers: { "x-onboarding-code": null } }))).status, 200);
  assert.equal((await call(handler, makeRequest(submission(null, { accessCode: { length: 1 } }), { headers: { "x-onboarding-code": null } }))).status, 403);
  assert.equal((await call(handler, makeRequest(submission()))).status, 200);
  assert.equal(accessCodeMatches("a".repeat(10_000), "b"), false);
  assert.equal(accessCodeMatches(CODE, CODE), true);
  assert.equal(accessCodeMatches(undefined, CODE), false);
});

test("payload validation errors are 400 with details, and the server never sends", async () => {
  const { handler, sent } = opsHandler();
  const r = await call(handler, makeRequest(submission((p) => { p.shopify_plan = "Basic"; })));
  assert.equal(r.status, 400);
  assert.ok(r.json.details.some((d) => /Basic/.test(d)));
  assert.equal(sent.length, 0);
});

test("the serialized onboarding.json is capped", async () => {
  const { handler, sent } = opsHandler();
  const r = await call(handler, makeRequest(submission((p) => {
    p.product_collections.push(...Array.from({ length: 10 }, (_, i) => ({ name: `C${i}`, skus: Array.from({ length: 500 }, (_, j) => `SKU-${i}-${j}-${"X".repeat(60)}`) })));
  })));
  assert.equal(r.status, 413, r.text);
  assert.equal(sent.length, 0);
});

test("Reply-To only uses a strictly valid address and resists header injection and regex DoS", async () => {
  const { handler, sent } = opsHandler();
  for (const email of ["ada@acme.example\r\nBcc: victim@example.com", "ada@acme.example\nX: y", "\"x\"@acme.example", "a b@acme.example", `${"a".repeat(65)}@acme.example`]) {
    const r = await call(handler, makeRequest(submission((p) => { p.contacts.main.email = email; })));
    assert.equal(r.status, 400, JSON.stringify(email));
  }
  const long = `${"a".repeat(60)}@${"a.".repeat(100_000)}x`;
  const start = Date.now();
  const r = await call(handler, makeRequest(submission((p) => { p.contacts.main.email = long; })));
  assert.equal(r.status, 400);
  assert.ok(Date.now() - start < 500, "rejected quickly");
  const pathological = `a@${"a.".repeat(120)}`;
  const t2 = Date.now();
  assert.equal((await call(handler, makeRequest(submission((p) => { p.contacts.main.email = pathological; })))).status, 400);
  assert.ok(Date.now() - t2 < 500);
  assert.equal(sent.length, 0);

  await call(handler, makeRequest(submission()));
  assert.equal(sent[0].mail.replyTo, "ada@acme.example");
  assert.doesNotMatch(sent[0].mail.subject, /[\r\n]/);
});

test("a brand name with newlines can't inject email headers", async () => {
  const { handler, sent } = opsHandler();
  const r = await call(handler, makeRequest(submission((p) => { p.brand_name = "Acme\r\nBcc: victim@example.com"; })));
  assert.equal(r.status, 200);
  assert.doesNotMatch(sent[0].mail.subject, /[\r\n]/);
  assert.equal(sent[0].mail.bcc, undefined);
});
