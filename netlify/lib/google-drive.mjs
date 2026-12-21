import crypto from "node:crypto";
import { cleanLine } from "../../shared/schema.mjs";

export const GOOGLE_ENDPOINTS = {
  token: "https://oauth2.googleapis.com/token",
  upload: "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink",
};
// drive.file only reaches files this service account creates. Nothing here ever changes sharing:
// files inherit access from the Shared drive folder they're uploaded into.
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

export const driveName = (s) => cleanLine(s).replace(/[\\/]+/g, "-").slice(0, 200);

export async function googleAccessToken({ email, key, fetch, endpoints = GOOGLE_ENDPOINTS, now = Date.now }) {
  const iat = Math.floor(now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: email, scope: DRIVE_SCOPE, aud: GOOGLE_ENDPOINTS.token, iat, exp: iat + 3600 })}`;
  const sig = crypto.createSign("RSA-SHA256").update(unsigned).sign(key, "base64url");
  const r = await fetch(endpoints.token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }),
    signal: AbortSignal.timeout(10_000),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok || !out.access_token) throw new Error(`Google auth failed (${r.status})`);
  return out.access_token;
}

// A Google Docs mimeType in the metadata converts uploaded HTML into a real Doc.
export async function driveUpload({ token, fetch, endpoints = GOOGLE_ENDPOINTS, name, parent, mimeType, content, contentType }) {
  const boundary = "ob" + crypto.randomBytes(12).toString("hex");
  const meta = { name: driveName(name), parents: [parent], ...(mimeType ? { mimeType } : {}) };
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`;
  const r = await fetch(endpoints.upload, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` },
    body: Buffer.concat([Buffer.from(head), Buffer.isBuffer(content) ? content : Buffer.from(content), Buffer.from(`\r\n--${boundary}--`)]),
    signal: AbortSignal.timeout(20_000),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok || !out.id) throw new Error(`Drive upload failed (${r.status})`);
  return { id: out.id, url: out.webViewLink };
}
