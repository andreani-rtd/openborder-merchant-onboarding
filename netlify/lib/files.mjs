import crypto from "node:crypto";
import { TAX_FORMS, cleanLine } from "../../shared/schema.mjs";

export const MAX_FILES = 2;
export const FILE_MAX_BYTES = 4 * 1024 * 1024;
const MAX_NAME = 100;
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

// Null-prototype maps read with Object.hasOwn, so names like "w9.constructor" or "w9.__proto__" find nothing.
const dict = (o) => Object.assign(Object.create(null), o);
const TYPES = dict({
  pdf: { mime: "application/pdf", magic: Buffer.from("%PDF-", "latin1") },
  png: { mime: "image/png", magic: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  jpeg: { mime: "image/jpeg", magic: Buffer.from([0xff, 0xd8, 0xff]) },
});
const EXT = dict({ pdf: "pdf", png: "png", jpg: "jpeg", jpeg: "jpeg" });
export const TAX_FORM_FIELDS = Object.keys(TAX_FORMS);

const fileExtension = (filename) => {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(dot + 1) : "";
};
const kindOf = (filename) => {
  const ext = fileExtension(filename);
  return Object.hasOwn(EXT, ext) ? EXT[ext] : null;
};

const fail = (status, error) => ({ ok: false, status, error });

// Keeps the extension when a long name is cut, so "...very long name.pdf" stays a .pdf.
export function safeFilename(name) {
  const clean = cleanLine(name).replace(/[^\w.\- ()]+/g, "_").replace(/^[.\s]+/, "");
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 ? clean.slice(dot) : "";
  const base = dot > 0 ? clean.slice(0, dot) : clean;
  return (base.slice(0, MAX_NAME - ext.length).trim() || "tax-form") + ext.toLowerCase();
}

export function validateTaxForms(files) {
  if (files == null) return { ok: true, forms: [] };
  if (!Array.isArray(files)) return fail(400, "Tax forms must be a list");
  if (files.length > MAX_FILES) return fail(400, `Attach at most ${MAX_FILES} tax forms`);
  const forms = [];
  const seen = new Set();
  for (const f of files) {
    if (!f || typeof f !== "object" || Array.isArray(f)) return fail(400, "Invalid tax form");
    // A non-string field (say ["w9"]) would pass hasOwn by string coercion yet dodge the Set check.
    if (typeof f.field !== "string" || !TAX_FORM_FIELDS.includes(f.field) || seen.has(f.field)) return fail(400, "Invalid tax form");
    seen.add(f.field);
    if (typeof f.filename !== "string") return fail(400, "Tax forms must be PDF, PNG or JPG");
    const filename = safeFilename(f.filename);
    const kind = kindOf(filename);
    if (!kind) return fail(400, "Tax forms must be PDF, PNG or JPG");
    const b64 = f.base64;
    if (typeof b64 !== "string" || b64.length % 4 !== 0 || !B64_RE.test(b64)) return fail(400, "The tax form couldn’t be read. Attach it again");
    if (b64.length > Math.ceil(FILE_MAX_BYTES / 3) * 4) return fail(413, "Tax forms must be 4 MB or smaller");
    const content = Buffer.from(b64, "base64");
    if (!content.length) return fail(400, "The tax form is empty");
    if (content.length > FILE_MAX_BYTES) return fail(413, "Tax forms must be 4 MB or smaller");
    if (content.toString("base64") !== b64) return fail(400, "The tax form couldn’t be read. Attach it again");
    const t = TYPES[kind];
    if (!content.subarray(0, t.magic.length).equals(t.magic)) return fail(400, "Tax forms must be PDF, PNG or JPG");
    forms.push({
      field: f.field, form: TAX_FORMS[f.field], filename, contentType: t.mime, content,
      size: content.length, sha256: crypto.createHash("sha256").update(content).digest("hex"),
    });
  }
  return { ok: true, forms };
}

export const formMetadata = (forms) => forms.map((f) => ({
  field: f.field, form: f.form, filename: f.filename, content_type: f.contentType, size_bytes: f.size, sha256: f.sha256,
}));
