// Handles a merchant's onboarding submission. One codebase, two Netlify sites, picked by SUBMIT_MODE:
//
//   SUBMIT_MODE=ops-bot (default)  Emails the submission to operations@ from the onboarding bot account.
//                                  That email triggers the Ops onboarding bot workflow.
//   SUBMIT_MODE=tam-doc            The CSM/TAM flow. Turns the submission into a Google Doc that anyone at
//                                  openborder.com can open, then announces it in Slack (#hq).
import nodemailer from "nodemailer";
import crypto from "node:crypto";

const MODE = () => (process.env.SUBMIT_MODE || "ops-bot").trim().toLowerCase();
// The sender is the account in BOT_SMTP_USER, so no address is hard-coded here.
const FROM = () => process.env.ONBOARDING_FROM || `OpenBorder Onboarding Bot <${process.env.BOT_SMTP_USER}>`;
const TO = () => process.env.ONBOARDING_TO || "operations@openborder.com";
const MAX_BYTES = 5_900_000; // Netlify caps request bodies near 6 MB
const FILE_MAX = 4 * 1024 * 1024;
const FILE_TYPES = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" };
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const json = (status, data) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

const NEEDS = {
  "ops-bot": ["BOT_SMTP_USER", "BOT_SMTP_PASSWORD"],
  "tam-doc": ["GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PRIVATE_KEY", "ONBOARDING_DRIVE_FOLDER_ID", "SLACK_WEBHOOK_URL"],
};
const missing = () => (NEEDS[MODE()] || []).filter((k) => !(process.env[k] || "").trim());

export default async (req) => {
  // Open /.netlify/functions/submit-onboarding in a browser to check the setup. Shows names only, never values.
  if (req.method === "GET")
    return json(200, { mode: MODE(), known_mode: !!NEEDS[MODE()], missing_settings: missing(), key_looks_ok: MODE() !== "tam-doc" || /BEGIN PRIVATE KEY/.test((process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n")) });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const raw = await req.text();
  if (raw.length > MAX_BYTES) return json(413, { error: "Submission too large" });

  let data;
  try { data = JSON.parse(raw); } catch { return json(400, { error: "Invalid submission" }); }
  const { subject, body, payload, accessCode, website2, files } = data || {};

  // Honeypot: real visitors never fill this hidden field.
  if (website2) return json(200, { ok: true });

  // Optional invite code: set ONBOARDING_ACCESS_CODE and share links like https://your-site/?code=XXXX
  const required = process.env.ONBOARDING_ACCESS_CODE;
  if (required && accessCode !== required) return json(403, { error: "This onboarding link isn’t valid. Ask your OpenBorder contact for a new one." });

  if (typeof subject !== "string" || typeof body !== "string" || !subject.trim() || !body.trim() || !payload || typeof payload !== "object")
    return json(400, { error: "Missing details" });
  const company = payload?.intake_prefill?.customer_name;
  if (!company) return json(400, { error: "Company name is missing" });

  // Optional tax form uploads (W-9 / W-8BEN): PDF, PNG or JPG, up to 4 MB each, at most 2.
  const uploads = [];
  for (const f of Array.isArray(files) ? files.slice(0, 2) : []) {
    const ext = String(f?.filename || "").toLowerCase().split(".").pop();
    if (!FILE_TYPES[ext] || typeof f.base64 !== "string") return json(400, { error: "Tax forms must be PDF, PNG or JPG" });
    const buf = Buffer.from(f.base64, "base64");
    if (!buf.length || buf.length > FILE_MAX) return json(413, { error: "Tax forms must be 4 MB or smaller" });
    const safe = String(f.filename).replace(/[^\w.\- ]+/g, "_").slice(0, 100);
    uploads.push({ filename: `${f.field === "w8" ? "W-8BEN" : "W-9"} - ${safe}`, content: buf, contentType: FILE_TYPES[ext] });
  }

  const sub = { subject: subject.slice(0, 250), body, payload, uploads, company };
  return MODE() === "tam-doc" ? toDocAndSlack(sub) : toOperations(sub);
};

/* ---------------- ops-bot: email operations@ ---------------- */
async function toOperations({ subject, body, payload, uploads }) {
  const user = process.env.BOT_SMTP_USER;
  const pass = process.env.BOT_SMTP_PASSWORD;
  if (!user || !pass) return json(500, { error: `Sending isn’t set up yet (missing ${missing().join(", ")})` });

  // Reply-To: the merchant's main contact, or the first contact with an email.
  const contacts = Array.isArray(payload.merchant_contacts) ? payload.merchant_contacts : [];
  const replyTo = [payload?.intake_prefill?.signer_email, payload?.merchant_answers?.pc_email, ...contacts.map((c) => c && c.email)].find((e) => typeof e === "string" && EMAIL_RE.test(e));

  const transport = nodemailer.createTransport({
    host: process.env.BOT_SMTP_HOST || "smtp.gmail.com",
    port: Number(process.env.BOT_SMTP_PORT || 465),
    secure: true,
    auth: { user, pass },
  });

  try {
    await transport.sendMail({
      from: FROM(),
      to: TO(),
      ...(replyTo ? { replyTo } : {}),
      subject,
      text: body,
      attachments: [
        { filename: "onboarding.json", content: JSON.stringify(payload, null, 2), contentType: "application/json" },
        { filename: "intake-prefill.json", content: JSON.stringify(payload.intake_prefill || {}, null, 2), contentType: "application/json" },
        ...uploads,
      ],
    });
    return json(200, { ok: true });
  } catch (err) {
    console.error("Onboarding email failed:", err);
    return json(502, { error: "The email didn’t send" });
  }
}

/* ---------------- tam-doc: Google Doc + Slack #hq ---------------- */
async function toDocAndSlack({ subject, body, payload, uploads, company }) {
  const saEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const saKey = (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n");
  const folder = process.env.ONBOARDING_DRIVE_FOLDER_ID;
  const domain = process.env.SHARE_DOMAIN || "openborder.com";
  if (!saEmail || !saKey || !folder) return json(500, { error: `Sending isn’t set up yet (missing ${missing().join(", ")})` });

  let doc;
  try {
    const token = await googleToken(saEmail, saKey);
    const stamp = new Date().toISOString().slice(0, 10);

    // Tax forms and the raw answers go in the same folder, so the doc can link to them.
    const links = [];
    for (const u of uploads) {
      const f = await driveUpload(token, { name: `${company} - ${u.filename}`, parents: [folder] }, u.content, u.contentType);
      await shareWithDomain(token, f.id, domain);
      links.push({ label: u.filename, url: f.webViewLink });
    }
    const jf = await driveUpload(token, { name: `${company} - intake-prefill.json`, parents: [folder], mimeType: "application/json" },
      Buffer.from(JSON.stringify(payload.intake_prefill || {}, null, 2)), "application/json");
    await shareWithDomain(token, jf.id, domain);
    links.push({ label: "intake-prefill.json (load into the intake form)", url: jf.webViewLink });

    doc = await driveUpload(token,
      { name: `${company} - Merchant onboarding form (${stamp})`, parents: [folder], mimeType: "application/vnd.google-apps.document" },
      Buffer.from(docHtml(subject, body, links)), "text/html");
    await shareWithDomain(token, doc.id, domain);
  } catch (err) {
    console.error("Onboarding doc failed:", err);
    return json(502, { error: "We couldn’t save your answers" });
  }

  // The doc is saved, so a Slack hiccup shouldn't make the merchant resubmit.
  const hook = process.env.SLACK_WEBHOOK_URL;
  if (hook) {
    try {
      const r = await fetch(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(slackMessage(payload, company, doc.webViewLink)) });
      if (!r.ok) console.error("Slack post failed:", r.status, await r.text());
    } catch (err) { console.error("Slack post failed:", err); }
  } else console.error("SLACK_WEBHOOK_URL isn’t set, so #hq wasn’t notified");

  return json(200, { ok: true });
}

async function googleToken(email, key) {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: email, scope: "https://www.googleapis.com/auth/drive", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
  const sig = crypto.createSign("RSA-SHA256").update(unsigned).sign(key, "base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok || !out.access_token) throw new Error(`Google auth failed (${r.status}): ${JSON.stringify(out).slice(0, 300)}`);
  return out.access_token;
}

// Multipart upload. A Google Docs mimeType in the metadata converts the HTML into a real Doc.
async function driveUpload(token, meta, content, contentType) {
  const boundary = "ob" + crypto.randomBytes(12).toString("hex");
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`;
  const bodyBuf = Buffer.concat([Buffer.from(head), content, Buffer.from(`\r\n--${boundary}--`)]);
  const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` },
    body: bodyBuf,
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok || !out.id) throw new Error(`Drive upload failed (${r.status}): ${JSON.stringify(out).slice(0, 300)}`);
  return out;
}

// Anyone at openborder.com with the link can view, and it shows up in their Drive search.
async function shareWithDomain(token, id, domain) {
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}/permissions?supportsAllDrives=true&sendNotificationEmail=false`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "domain", domain, role: "reader", allowFileDiscovery: true }),
  });
  if (!r.ok) throw new Error(`Sharing failed (${r.status}): ${(await r.text()).slice(0, 300)}`);
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Turns the plain-text summary (SECTION lines, then "- label: value" lines) into a Doc in the OB form style.
function docHtml(title, body, links) {
  const F = "font-family:Manrope,Arial,Helvetica,sans-serif;";
  const lines = body.split("\n");
  let html = `<p style="${F}font-size:9pt;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#00878e;margin:0 0 6px">OpenBorder · Merchant onboarding</p>`
    + `<h1 style="${F}font-size:22pt;font-weight:700;color:#0b0f0f;margin:0">${esc(title.replace(/^Merchant onboarding:\s*/, ""))}</h1>`
    + `<p style="${F}font-size:9pt;color:#67706f;margin:6px 0 0">Submitted through the merchant onboarding form on ${esc(new Date().toUTCString())}</p>`;
  let rows = [];
  const flush = () => {
    if (!rows.length) return;
    html += `<table style="width:100%;border-collapse:collapse;margin:6px 0 4px;${F}">` + rows.map(([k, v]) =>
      v === null
        ? `<tr><td colspan="2" style="font-size:9.5pt;padding:6px 8px;border:1px solid #dde2df;color:#0b0f0f">${esc(k)}</td></tr>`
        : `<tr><td style="width:38%;font-size:9.5pt;padding:6px 8px;border:1px solid #dde2df;background:#f6f8f6;color:#3c4544;font-weight:700;vertical-align:top">${esc(k)}</td><td style="font-size:9.5pt;padding:6px 8px;border:1px solid #dde2df;color:#0b0f0f;vertical-align:top">${esc(v).replace(/\n/g, "<br>")}</td></tr>`
    ).join("") + `</table>`;
    rows = [];
  };
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    if (/^Attached:/.test(line)) continue;
    if (/^[A-Z0-9’' &]+$/.test(line.trim())) {
      flush();
      html += `<h2 style="${F}font-size:14pt;font-weight:700;color:#0b0f0f;margin:20px 0 4px">${esc(line.trim().charAt(0) + line.trim().slice(1).toLowerCase())}</h2>`;
    } else if (line.startsWith("- ")) {
      const t = line.slice(2), i = t.indexOf(": ");
      rows.push(i > 0 ? [t.slice(0, i), t.slice(i + 2)] : [t, null]);
    } else if (rows.length) {
      const last = rows[rows.length - 1];
      if (last[1] !== null) last[1] += "\n" + line; else last[0] += " " + line;
    }
  }
  flush();
  if (links.length)
    html += `<h2 style="${F}font-size:14pt;font-weight:700;color:#0b0f0f;margin:20px 0 4px">Files</h2><ul style="${F}">`
      + links.map((l) => `<li style="font-size:9.5pt"><a href="${esc(l.url)}">${esc(l.label)}</a></li>`).join("") + `</ul>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body style="${F}">${html}</body></html>`;
}

function slackMessage(payload, company, docUrl) {
  const p = payload.intake_prefill || {};
  const a = payload.merchant_answers || {};
  const lines = [
    `:inbox_tray: *New merchant onboarding form: ${company}*`,
    [p.platform && `Platform: ${p.platform}${a.shopify_plan ? ` (${a.shopify_plan})` : ""}`,
     Array.isArray(payload.markets?.launch) && payload.markets.launch.length ? `Launch markets: ${payload.markets.launch.join(", ")}` : "",
     payload.markets?.test_order_market ? `Test order in ${payload.markets.test_order_market}` : ""].filter(Boolean).join(" · "),
    a.pc_name ? `Main contact: ${a.pc_name}${a.pc_email ? ` (${a.pc_email})` : ""}` : "",
    `<${docUrl}|Open the onboarding doc>`,
  ].filter(Boolean);
  return { text: lines.join("\n") };
}
