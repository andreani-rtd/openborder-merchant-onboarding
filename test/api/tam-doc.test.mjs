import test from "node:test";
import assert from "node:assert/strict";
import { createHandler } from "../../netlify/functions/submit-onboarding.mjs";
import { DRIVE_SCOPE } from "../../netlify/lib/google-drive.mjs";
import { JPG, PDF, call, googleEndpoints, makeRequest, mockGoogleSlackObgpt, parseDriveUpload, quietLogger, submission, tamEnv } from "../helpers.mjs";

async function setup(t, { env = {}, mockOpts } = {}) {
  const mock = await mockGoogleSlackObgpt(mockOpts);
  t.after(() => mock.close());
  const logger = quietLogger();
  const handler = createHandler({ env: tamEnv(mock, env), endpoints: googleEndpoints(mock), logger, now: () => new Date("2026-12-21T10:00:00Z") });
  return { mock, logger, handler };
}

test("tam-doc uploads tax forms, onboarding.json, intake-prefill.json and a structured Doc, then posts to Slack", async (t) => {
  const { mock, handler } = await setup(t, { env: { TAX_FORMS_DRIVE_FOLDER_ID: "folder-tax" } });
  const r = await call(handler, makeRequest(submission(null, { files: [{ field: "w9", filename: "w9.pdf", base64: PDF.toString("base64") }] })));
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.ok, true);

  const token = mock.requests.find((x) => x.path === "/token");
  const assertion = new URLSearchParams(token.body.toString()).get("assertion");
  const claims = JSON.parse(Buffer.from(assertion.split(".")[1], "base64url").toString());
  assert.equal(claims.scope, DRIVE_SCOPE);
  assert.equal(DRIVE_SCOPE, "https://www.googleapis.com/auth/drive.file");
  assert.equal(claims.iss, "svc@project.iam.gserviceaccount.com");

  const uploads = mock.requests.filter((x) => x.path === "/upload/drive/v3/files").map(parseDriveUpload);
  assert.equal(uploads.length, 4);
  const [tax, full, prefill, doc] = uploads;
  assert.deepEqual(tax.meta, { name: "Acme Goods - W-9 - w9.pdf", parents: ["folder-tax"] });
  assert.deepEqual(tax.content, PDF);
  assert.equal(full.meta.name, "Acme Goods - onboarding.json (2026-12-21)");
  assert.deepEqual(full.meta.parents, ["folder-main"]);
  const onboarding = JSON.parse(full.content.toString("utf8"));
  assert.equal(onboarding.brand_name, "Acme Goods");
  assert.equal(onboarding.tax_forms[0].form, "W-9");
  assert.equal(JSON.parse(prefill.content.toString("utf8")).customer_name, "Acme Goods");
  assert.equal(doc.meta.mimeType, "application/vnd.google-apps.document");
  assert.equal(doc.contentType, "text/html; charset=UTF-8");
  const html = doc.content.toString("utf8");
  assert.match(html, /<h2[^>]*>Your business<\/h2>/);
  assert.match(html, /href="https:\/\/drive\.google\.com\/file\/d\/file2\/view">onboarding\.json/);

  // Nothing ever changes sharing.
  assert.ok(mock.requests.every((x) => !/permissions/.test(x.path)));
  assert.ok(mock.requests.every((x) => !/allowFileDiscovery|"type":"domain"|"role":"reader"/.test(x.body.toString("latin1"))));
  assert.ok(mock.requests.filter((x) => x.path.startsWith("/upload")).every((x) => x.headers.authorization === "Bearer test-token"));

  const slack = mock.requests.find((x) => x.path === "/slack");
  const text = JSON.parse(slack.body.toString()).text;
  assert.match(text, /New merchant onboarding form: Acme Goods/);
  assert.match(text, /<https:\/\/drive\.google\.com\/file\/d\/file4\/view\|Open the onboarding doc>/);
});

test("tax forms go to the onboarding folder when no tax folder is set", async (t) => {
  const { mock, handler } = await setup(t);
  const r = await call(handler, makeRequest(submission(null, { files: [{ field: "w9", filename: "scan.jpg", base64: JPG.toString("base64") }] })));
  assert.equal(r.status, 200);
  const tax = parseDriveUpload(mock.requests.find((x) => x.path.startsWith("/upload")));
  assert.deepEqual(tax.meta.parents, ["folder-main"]);
  assert.equal(tax.contentType, "image/jpeg");
});

test("Slack text is escaped and a Slack failure doesn't fail the submission", async (t) => {
  const { mock, handler, logger } = await setup(t, { mockOpts: { slack: () => ({ status: 500, body: "nope" }) } });
  const r = await call(handler, makeRequest(submission((p) => { p.brand_name = "<!channel> *Acme*"; })));
  assert.equal(r.status, 200);
  const text = JSON.parse(mock.requests.find((x) => x.path === "/slack").body.toString()).text;
  assert.match(text, /&lt;!channel&gt; ＊Acme＊/);
  assert.doesNotMatch(text, /<!channel>/);
  assert.ok(logger.lines.some((l) => /Slack post failed: HTTP 500/.test(l)));
});

test("a missing Slack webhook is logged and the Doc is still saved", async (t) => {
  const { handler, logger, mock } = await setup(t, { env: { SLACK_WEBHOOK_URL: "" } });
  const r = await call(handler, makeRequest(submission()));
  assert.equal(r.status, 200);
  assert.equal(mock.requests.filter((x) => x.path.startsWith("/upload")).length, 3);
  assert.ok(logger.lines.some((l) => /SLACK_WEBHOOK_URL/.test(l)));
});

test("a Drive failure returns 502 without leaking details", async (t) => {
  const { handler, logger } = await setup(t, { mockOpts: { upload: () => ({ status: 403, json: { error: { message: "The user does not have sufficient permissions for file folder-main." } } }) } });
  const r = await call(handler, makeRequest(submission()));
  assert.equal(r.status, 502);
  assert.doesNotMatch(r.text, /permissions|folder-main/);
  assert.ok(logger.lines.some((l) => /Drive upload failed \(403\)/.test(l)));
});

test("Drive file names are single-line", async (t) => {
  const { mock, handler } = await setup(t);
  const r = await call(handler, makeRequest(submission((p) => { p.brand_name = "Acme/..\\Goods\r\nX"; })));
  assert.equal(r.status, 200);
  for (const u of mock.requests.filter((x) => x.path.startsWith("/upload")).map(parseDriveUpload)) {
    assert.doesNotMatch(u.meta.name, /[\r\n/\\]/);
  }
});
