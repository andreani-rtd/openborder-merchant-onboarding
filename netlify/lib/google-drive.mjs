import crypto from "node:crypto";
import { cleanLine } from "../../shared/schema.mjs";

export const GOOGLE_ENDPOINTS = {
  token: "https://oauth2.googleapis.com/token",
  upload: "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink",
};
// drive.file only reaches files this service account creates. Nothing here ever changes sharing:
// files inherit access from the Shared drive folder they're uploaded into.
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

export const DRIVE_NAME_MAX = 200;
export const TOKEN_TIMEOUT_MS = 10_000;
export const UPLOAD_TIMEOUT_MS = 20_000;
const clean = (s) => cleanLine(s).replace(/[\\/]+/g, "-");
// The prefix is cut, never the filename, so "Brand - W-9 - w9.pdf" keeps its ".pdf" however long the brand is.
export const driveName = (prefix, filename) => {
  if (!filename) return clean(prefix).slice(0, DRIVE_NAME_MAX);
  const tail = ` - ${clean(filename)}`.slice(-DRIVE_NAME_MAX);
  return clean(prefix).slice(0, DRIVE_NAME_MAX - tail.length).trimEnd() + tail;
};
// Each request has its own timeout, and the caller's signal caps the whole delivery.
const timeout = (ms, signal) => (signal ? AbortSignal.any([AbortSignal.timeout(ms), signal]) : AbortSignal.timeout(ms));

export async function googleAccessToken({ email, key, fetch, endpoints = GOOGLE_ENDPOINTS, now = Date.now, signal }) {
  const iat = Math.floor(now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: email, scope: DRIVE_SCOPE, aud: GOOGLE_ENDPOINTS.token, iat, exp: iat + 3600 })}`;
  const sig = crypto.createSign("RSA-SHA256").update(unsigned).sign(key, "base64url");
  const r = await fetch(endpoints.token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }),
    signal: timeout(TOKEN_TIMEOUT_MS, signal),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok || !out.access_token) throw new Error(`Google auth failed (${r.status})`);
  return out.access_token;
}

// A Google Docs mimeType in the metadata converts uploaded HTML into a real Doc.
export async function driveUpload({ token, fetch, endpoints = GOOGLE_ENDPOINTS, name, filename, parent, mimeType, content, contentType, signal }) {
  const boundary = "ob" + crypto.randomBytes(12).toString("hex");
  const meta = { name: driveName(name, filename), parents: [parent], ...(mimeType ? { mimeType } : {}) };
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`;
  const r = await fetch(endpoints.upload, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` },
    body: Buffer.concat([Buffer.from(head), Buffer.isBuffer(content) ? content : Buffer.from(content), Buffer.from(`\r\n--${boundary}--`)]),
    signal: timeout(UPLOAD_TIMEOUT_MS, signal),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok || !out.id) throw new Error(`Drive upload failed (${r.status})`);
  return { id: out.id, url: out.webViewLink };
}
