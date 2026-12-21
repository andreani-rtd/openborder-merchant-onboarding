import test from "node:test";
import assert from "node:assert/strict";
import { validateTaxForms } from "../../netlify/lib/files.mjs";
import { isSameOrigin } from "../../netlify/lib/security.mjs";
import { PDF, URL_, call, makeRequest, opsHandler, submission } from "../helpers.mjs";

const b64 = PDF.toString("base64");
const PROTO_NAMES = ["w9.constructor", "w9.__proto__", "w9.toString", "w9.valueOf", "w9.hasOwnProperty", "w9.isPrototypeOf", "constructor", "__proto__"];

test("filenames ending in Object.prototype names are refused, not crashed on", () => {
  for (const filename of PROTO_NAMES) {
    const r = validateTaxForms([{ field: "w9", filename, base64: b64 }]);
    assert.deepEqual(r, { ok: false, status: 400, error: "Tax forms must be PDF, PNG or JPG" }, filename);
  }
  for (const filename of [42, null, ["w9.pdf"], { toString: () => "w9.pdf" }]) {
    assert.equal(validateTaxForms([{ field: "w9", filename, base64: b64 }]).status, 400, String(filename));
  }
});

test("the function answers prototype-named files with a JSON 400 and sends nothing", async () => {
  const { handler, sent, logger } = opsHandler();
  for (const filename of PROTO_NAMES) {
    const r = await call(handler, makeRequest(submission(null, { files: [{ field: "w9", filename, base64: b64 }] })));
    assert.equal(r.status, 400, filename);
    assert.equal(r.headers.get("content-type"), "application/json");
    assert.equal(r.json.error, "Tax forms must be PDF, PNG or JPG");
  }
  assert.equal(sent.length, 0);
  assert.ok(!logger.lines.some((l) => /TypeError|failed unexpectedly/.test(l)));
});

test("a tax form field must be a plain string, so [\"w9\"] can't slip past the duplicate check", () => {
  const form = (field) => ({ field, filename: "w9.pdf", base64: b64 });
  assert.equal(validateTaxForms([form(["w9"])]).status, 400);
  assert.equal(validateTaxForms([form("w9"), form(["w9"])]).status, 400);
  assert.equal(validateTaxForms([form(["w9"]), form("w9")]).status, 400);
  assert.equal(validateTaxForms([form({ toString: () => "w9" })]).status, 400);
  assert.equal(validateTaxForms([form("toString")]).status, 400);
  assert.equal(validateTaxForms([form("w9"), form("w9")]).status, 400);
  assert.equal(validateTaxForms([[form("w9")]]).status, 400);
  assert.equal(validateTaxForms([form("w9"), form("w8")]).ok, true);
});

test("ALLOWED_ORIGINS callers may be same-site or cross-site; every other origin still fails closed", () => {
  const req = (origin, site) => new Request(URL_, { method: "POST", headers: { origin, ...(site ? { "sec-fetch-site": site } : {}) } });
  const extra = ["https://preview.example"];
  for (const site of [undefined, "same-origin", "same-site", "cross-site"]) assert.equal(isSameOrigin(req("https://preview.example", site), extra), true, String(site));
  assert.equal(isSameOrigin(req("https://preview.example", "none"), extra), false);
  for (const site of ["same-site", "cross-site"]) {
    assert.equal(isSameOrigin(req("https://evil.example", site), extra), false, site);
    assert.equal(isSameOrigin(req("https://onboarding.example", site), extra), false, `self ${site}`);
    assert.equal(isSameOrigin(req("https://preview.example", site), []), false, `unlisted ${site}`);
  }
  assert.equal(isSameOrigin(req("https://onboarding.example", "same-origin"), extra), true);
});

test("end to end, a listed origin's cross-site submission is accepted", async () => {
  const { handler, sent } = opsHandler({ ALLOWED_ORIGINS: "https://preview.example" });
  const r = await call(handler, makeRequest(submission(), { headers: { origin: "https://preview.example", "sec-fetch-site": "cross-site" } }));
  assert.equal(r.status, 200, r.text);
  assert.equal(sent.length, 1);
  const evil = await call(handler, makeRequest(submission(), { headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" } }));
  assert.equal(evil.status, 403);
});
