import test from "node:test";
import assert from "node:assert/strict";
import { validateTaxForms, safeFilename, FILE_MAX_BYTES } from "../../netlify/lib/files.mjs";
import { JPG, PDF, PNG, call, makeRequest, opsHandler, submission } from "../helpers.mjs";

const b64 = (buf) => buf.toString("base64");
const form = (o = {}) => ({ field: "w9", filename: "w9.pdf", base64: b64(PDF), ...o });

test("real PDF, PNG and JPG tax forms are accepted", () => {
  for (const [filename, buf, mime] of [["a.pdf", PDF, "application/pdf"], ["a.png", PNG, "image/png"], ["a.jpg", JPG, "image/jpeg"], ["a.JPEG", JPG, "image/jpeg"]]) {
    const r = validateTaxForms([form({ filename, base64: b64(buf) })]);
    assert.equal(r.ok, true, filename);
    assert.equal(r.forms[0].contentType, mime);
    assert.equal(r.forms[0].size, buf.length);
    assert.match(r.forms[0].sha256, /^[0-9a-f]{64}$/);
  }
});

test("file contents must match their extension's magic bytes", () => {
  const cases = [
    ["w9.pdf", Buffer.from("<html><script>alert(1)</script>")],
    ["w9.pdf", PNG],
    ["w9.png", PDF],
    ["w9.jpg", Buffer.from([0xff, 0xd8, 0x00, 0x00])],
    ["w9.png", Buffer.from("\x89PNG")],
    ["w9.exe", Buffer.from("MZ")],
    ["w9.pdf.html", PDF],
    ["w9", PDF],
  ];
  for (const [filename, buf] of cases) {
    const r = validateTaxForms([form({ filename, base64: b64(buf) })]);
    assert.equal(r.ok, false, filename);
    assert.equal(r.status, 400, filename);
  }
});

test("base64 must be strict", () => {
  for (const base64 of ["!!!!", `${b64(PDF)}\n`, `${b64(PDF).slice(0, -1)}`, "JVBERi0=====", "JVBE Ri0x", 42, null, "%PDF-1.7"]) {
    const r = validateTaxForms([form({ base64 })]);
    assert.equal(r.ok, false, String(base64));
    assert.equal(r.status, 400);
  }
});

test("empty files are 400 and files over 4 MB are 413", () => {
  assert.deepEqual(validateTaxForms([form({ base64: "" })]).status, 400);
  const big = Buffer.concat([PDF, Buffer.alloc(FILE_MAX_BYTES)]);
  assert.equal(validateTaxForms([form({ base64: b64(big) })]).status, 413);
  const exact = Buffer.concat([PDF, Buffer.alloc(FILE_MAX_BYTES - PDF.length)]);
  assert.equal(validateTaxForms([form({ base64: b64(exact) })]).ok, true);
});

test("at most two forms, one per kind", () => {
  assert.equal(validateTaxForms([form(), form({ field: "w8" }), form({ field: "w8" })]).status, 400);
  assert.equal(validateTaxForms([form(), form()]).status, 400);
  assert.equal(validateTaxForms([form({ field: "passport" })]).status, 400);
  assert.equal(validateTaxForms([form({ field: "__proto__" })]).status, 400);
  assert.equal(validateTaxForms("x").status, 400);
  assert.equal(validateTaxForms([null]).status, 400);
  assert.equal(validateTaxForms([form(), form({ field: "w8" })]).ok, true);
  assert.deepEqual(validateTaxForms(undefined), { ok: true, forms: [] });
});

test("long or hostile filenames are cleaned and keep their extension", () => {
  const long = safeFilename(`${"very long name ".repeat(20)}.pdf`);
  assert.ok(long.length <= 100);
  assert.ok(long.endsWith(".pdf"));
  assert.equal(safeFilename("../../etc/passwd.PDF"), "_.._etc_passwd.pdf");
  assert.doesNotMatch(safeFilename("a\r\nb<script>.pdf"), /[\r\n<>]/);
  assert.equal(safeFilename("...pdf"), "pdf");
  assert.equal(safeFilename(""), "tax-form");
  assert.equal(validateTaxForms([form({ filename: ".pdf" })]).status, 400);
});

test("the function enforces file rules end to end", async () => {
  const { handler, sent } = opsHandler();
  const post = (files) => call(handler, makeRequest(submission(null, { files })));
  assert.equal((await post([form(), form({ field: "w8" }), form()])).status, 400);
  assert.equal((await post([form({ base64: b64(Buffer.from("<html>")) })])).status, 400);
  assert.equal((await post([form({ base64: "" })])).status, 400);
  assert.equal((await post([form({ base64: b64(Buffer.concat([PDF, Buffer.alloc(FILE_MAX_BYTES)])) })])).status, 413);
  assert.equal(sent.length, 0);
  assert.equal((await post([form()])).status, 200);
  assert.equal(sent[0].mail.attachments.at(-1).filename, "W-9 - w9.pdf");
});
