import test from "node:test";
import assert from "node:assert/strict";
import { createHandler } from "../../netlify/functions/submit-onboarding.mjs";
import { OPS_ENV, PDF, call, makeRequest, mockSmtp, opsHandler, quietLogger, submission } from "../helpers.mjs";

test("ops-bot emails Operations over SMTP with server-composed content and attachments", async (t) => {
  const smtp = await mockSmtp();
  t.after(() => smtp.close());
  const logger = quietLogger();
  const handler = createHandler({
    env: { ...OPS_ENV, BOT_SMTP_HOST: "127.0.0.1", BOT_SMTP_PORT: String(smtp.port), ONBOARDING_TO: "ops@openborder.example" },
    logger,
    now: () => new Date("2026-12-21T10:00:00Z"),
  });
  const body = submission(null, {
    subject: "Caller subject", body: "Caller body",
    files: [{ field: "w9", filename: "Our W-9.pdf", base64: PDF.toString("base64") }],
  });
  body.payload.bot_tasks = [{ task: "Caller task" }];
  const r = await call(handler, makeRequest(body));
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { ok: true, obgpt_handoff: "not_configured" });

  assert.equal(smtp.messages.length, 1);
  const { mail, envelope, user } = smtp.messages[0];
  assert.equal(user, "bot@openborder.example");
  assert.deepEqual(envelope.rcptTo.map((x) => x.address), ["ops@openborder.example"]);
  assert.equal(mail.subject, "Merchant onboarding: Acme Goods (test in United Kingdom)");
  assert.equal(mail.replyTo.value[0].address, "ada@acme.example");
  assert.deepEqual(mail.from.value[0], { address: "bot@openborder.example", name: "OpenBorder Onboarding Bot" });
  assert.doesNotMatch(mail.text, /Caller (subject|body|task)/);
  assert.match(mail.text, /^YOUR BUSINESS$/m);
  assert.match(mail.text, /^Attached: onboarding\.json/m);

  const byName = Object.fromEntries(mail.attachments.map((a) => [a.filename, a]));
  assert.deepEqual(Object.keys(byName).sort(), ["W-9 - Our W-9.pdf", "intake-prefill.json", "onboarding.json"]);
  const onboarding = JSON.parse(byName["onboarding.json"].content.toString("utf8"));
  assert.equal(byName["onboarding.json"].content.toString("utf8").includes("\n"), false, "onboarding.json is compact");
  assert.equal(onboarding.brand_name, "Acme Goods");
  assert.equal(onboarding.submitted_at, "2026-12-21T10:00:00.000Z");
  assert.equal(onboarding.tax_forms[0].form, "W-9");
  assert.equal(onboarding.tax_forms[0].size_bytes, PDF.length);
  assert.ok(!onboarding.bot_tasks.some((x) => x.task === "Caller task"));
  assert.equal(JSON.parse(byName["intake-prefill.json"].content).customer_name, "Acme Goods");
  assert.deepEqual(byName["W-9 - Our W-9.pdf"].content, PDF);
  assert.equal(byName["W-9 - Our W-9.pdf"].contentType, "application/pdf");
});

test("SMTP uses implicit TLS only on port 465 and requires STARTTLS on 587", async () => {
  for (const [port, secure, requireTLS] of [["465", true, false], ["587", false, true], [undefined, true, false]]) {
    const { handler, sent } = opsHandler(port ? { BOT_SMTP_PORT: port } : {});
    const r = await call(handler, makeRequest(submission()));
    assert.equal(r.status, 200);
    assert.equal(sent[0].opts.secure, secure);
    assert.equal(sent[0].opts.requireTLS, requireTLS);
    assert.equal(sent[0].opts.disableFileAccess, true);
    assert.equal(sent[0].opts.disableUrlAccess, true);
  }
});

test("an SMTP failure returns 502 and logs the cause server-side", async () => {
  const logger = quietLogger();
  const handler = createHandler({
    env: OPS_ENV, logger,
    createTransport: () => ({ sendMail: async () => { throw new Error("535 auth failed"); } }),
  });
  const r = await call(handler, makeRequest(submission()));
  assert.equal(r.status, 502);
  assert.doesNotMatch(r.text, /535/);
  assert.ok(logger.lines.some((l) => /535 auth failed/.test(l)));
});
