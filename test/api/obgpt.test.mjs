import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createHandler } from "../../netlify/functions/submit-onboarding.mjs";
import { PDF, call, googleEndpoints, makeRequest, mockGoogleSlackObgpt, opsHandler, quietLogger, submission, tamEnv } from "../helpers.mjs";

const SECRET = "obgpt-shared-secret";

test("ops-bot hands the validated submission to OBGPT with an HMAC signature", async (t) => {
  const mock = await mockGoogleSlackObgpt();
  t.after(() => mock.close());
  const { handler, sent } = opsHandler({ OBGPT_WEBHOOK_URL: `${mock.base}/obgpt`, OBGPT_WEBHOOK_SECRET: SECRET }, { now: () => new Date("2026-12-21T10:00:00Z") });
  const r = await call(handler, makeRequest(submission(null, { files: [{ field: "w9", filename: "w9.pdf", base64: PDF.toString("base64") }] })));
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true, obgpt_handoff: "sent" });
  assert.equal(sent.length, 1);

  const req = mock.requests.find((x) => x.path === "/obgpt");
  const raw = req.body.toString("utf8");
  const expected = `sha256=${crypto.createHmac("sha256", SECRET).update(raw).digest("hex")}`;
  assert.equal(req.headers["x-obgpt-signature"], expected);
  assert.equal(req.headers["content-type"], "application/json");
  const body = JSON.parse(raw);
  assert.deepEqual(Object.keys(body).sort(), ["drive_links", "event", "mode", "payload", "submitted_at"]);
  assert.equal(body.event, "merchant_onboarding.submitted");
  assert.equal(body.mode, "ops-bot");
  assert.equal(body.submitted_at, "2026-12-21T10:00:00.000Z");
  assert.equal(body.drive_links, null);
  assert.equal(body.payload.brand_name, "Acme Goods");
  assert.equal(body.payload.tax_forms[0].form, "W-9");
  assert.ok(!raw.includes(PDF.toString("base64")), "tax form bytes are never sent");
  assert.ok(!/"base64"|"content"/.test(raw));
});

test("tam-doc includes the Drive links in the handoff", async (t) => {
  const mock = await mockGoogleSlackObgpt();
  t.after(() => mock.close());
  const handler = createHandler({ env: tamEnv(mock, { OBGPT_WEBHOOK_URL: `${mock.base}/obgpt` }), endpoints: googleEndpoints(mock), logger: quietLogger() });
  const r = await call(handler, makeRequest(submission()));
  assert.equal(r.json.obgpt_handoff, "sent");
  const req = mock.requests.find((x) => x.path === "/obgpt");
  assert.equal(req.headers["x-obgpt-signature"], undefined, "no signature without a secret");
  const body = JSON.parse(req.body);
  assert.equal(body.mode, "tam-doc");
  assert.match(body.drive_links.doc, /^https:\/\/drive\.google\.com\//);
  assert.match(body.drive_links.onboarding_json, /^https:\/\/drive\.google\.com\//);
  assert.deepEqual(body.drive_links.tax_forms, []);
});

test("an OBGPT error is logged and reported without failing the submission", async (t) => {
  const mock = await mockGoogleSlackObgpt({ obgpt: () => ({ status: 503, json: { error: "down" } }) });
  t.after(() => mock.close());
  const { handler, sent, logger } = opsHandler({ OBGPT_WEBHOOK_URL: `${mock.base}/obgpt` });
  const r = await call(handler, makeRequest(submission()));
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true, obgpt_handoff: "failed" });
  assert.equal(sent.length, 1);
  assert.ok(logger.lines.some((l) => /OBGPT handoff failed: HTTP 503/.test(l)));
});

test("a slow OBGPT times out within the bound", async (t) => {
  const mock = await mockGoogleSlackObgpt({ obgpt: () => ({ status: 200, json: {}, delay: 2000 }) });
  t.after(() => mock.close());
  const { handler, logger } = opsHandler({ OBGPT_WEBHOOK_URL: `${mock.base}/obgpt`, OBGPT_TIMEOUT_MS: "200" });
  const start = Date.now();
  const r = await call(handler, makeRequest(submission()));
  assert.ok(Date.now() - start < 1500, "returned before OBGPT answered");
  assert.deepEqual(r.json, { ok: true, obgpt_handoff: "failed" });
  assert.ok(logger.lines.some((l) => /timed out/.test(l)));
});

test("an unreachable OBGPT fails the handoff only", async () => {
  const { handler } = opsHandler({ OBGPT_WEBHOOK_URL: "http://127.0.0.1:9/obgpt" });
  const r = await call(handler, makeRequest(submission()));
  assert.deepEqual(r.json, { ok: true, obgpt_handoff: "failed" });
});

test("OBGPT redirects aren't followed", async (t) => {
  const mock = await mockGoogleSlackObgpt({ obgpt: () => ({ status: 307, headers: { Location: "http://169.254.169.254/latest" } }) });
  t.after(() => mock.close());
  const { handler } = opsHandler({ OBGPT_WEBHOOK_URL: `${mock.base}/obgpt` });
  const r = await call(handler, makeRequest(submission()));
  assert.equal(r.json.obgpt_handoff, "failed");
  assert.equal(mock.requests.filter((x) => x.path === "/obgpt").length, 1);
});

test("a non-https OBGPT URL is refused and logged", async () => {
  let fetched = false;
  const { handler, logger } = opsHandler({ OBGPT_WEBHOOK_URL: "http://obgpt.example/hook" }, { fetch: async () => { fetched = true; return new Response("{}"); } });
  const r = await call(handler, makeRequest(submission()));
  assert.deepEqual(r.json, { ok: true, obgpt_handoff: "not_configured" });
  assert.equal(fetched, false);
  assert.ok(logger.lines.some((l) => /OBGPT_WEBHOOK_URL/.test(l)));
});

test("without OBGPT_WEBHOOK_URL nothing is sent", async () => {
  let fetched = false;
  const { handler } = opsHandler({}, { fetch: async () => { fetched = true; return new Response("{}"); } });
  const r = await call(handler, makeRequest(submission()));
  assert.equal(r.json.obgpt_handoff, "not_configured");
  assert.equal(fetched, false);
});
