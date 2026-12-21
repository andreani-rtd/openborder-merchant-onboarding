// Receives a merchant's onboarding submission. SUBMIT_MODE picks what happens next:
//   ops-bot  Emails operations@ from the onboarding bot account, which triggers the Ops onboarding bot.
//   tam-doc  Saves a Google Doc plus the JSON files and tax forms to a Shared drive, then posts in Slack.
// Any other value, or no value, refuses submissions. When OBGPT_WEBHOOK_URL is set, the validated
// submission is also handed to OBGPT after the primary delivery succeeds.
import nodemailer from "nodemailer";
import { LIMITS, validatePayload, isEmail } from "../../shared/schema.mjs";
import { readConfig } from "../lib/config.mjs";
import { accessCodeMatches, isJsonContentType, isSameOrigin, clientIp, createRateLimiter } from "../lib/security.mjs";
import { validateTaxForms, formMetadata } from "../lib/files.mjs";
import { emailSubject, emailBody, prepareDocHtml, slackMessage } from "../lib/compose.mjs";
import { GOOGLE_ENDPOINTS, googleAccessToken, driveUpload } from "../lib/google-drive.mjs";
import { OBGPT_EVENT, obgptHandoff } from "../lib/obgpt.mjs";

// Netlify caps synchronous function request bodies near 6 MB.
export const MAX_BODY_BYTES = 5_900_000;
// A stalled SMTP server, Google or Slack can't hold the function open: each connection has its own
// timeouts, and the whole delivery is cut off at DELIVERY_TIMEOUT_MS. OBGPT (at most 10 s) runs after it.
export const SMTP_TIMEOUTS = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 };
export const DELIVERY_TIMEOUT_MS = 40_000;
export const SLACK_TIMEOUT_MS = 5_000;

const json = (status, data, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
});
const UNAVAILABLE = "Submissions aren’t available right now. Please try again later or email onboarding@openborder.com.";

export function createHandler(deps = {}) {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetch ?? ((...a) => globalThis.fetch(...a));
  const createTransport = deps.createTransport ?? ((o) => nodemailer.createTransport(o));
  const endpoints = { ...GOOGLE_ENDPOINTS, ...deps.endpoints };
  const log = deps.logger ?? console;
  const now = deps.now ?? (() => new Date());
  const deliveryTimeoutMs = deps.deliveryTimeoutMs ?? DELIVERY_TIMEOUT_MS;
  let limiter = deps.rateLimiter;

  return async function handler(req, context = {}) {
    try {
      return await handle(req, context);
    } catch (err) {
      log.error(`Onboarding submission failed unexpectedly: ${err?.stack || err}`);
      return json(500, { error: UNAVAILABLE });
    }
  };

  async function handle(req, context) {
    if (req.method !== "POST") return json(405, { error: "Method not allowed" }, { Allow: "POST" });

    const cfg = readConfig(env);
    if (!cfg.accessCode) {
      log.error("ONBOARDING_ACCESS_CODE isn’t set, so submissions are refused");
      return json(503, { error: UNAVAILABLE });
    }
    if (!cfg.modeOk) {
      log.error(`SUBMIT_MODE must be "ops-bot" or "tam-doc"; got ${cfg.mode ? JSON.stringify(cfg.mode) : "nothing"}`);
      return json(500, { error: UNAVAILABLE });
    }
    if (cfg.missing.length) {
      log.error(`Missing settings for ${cfg.mode}: ${cfg.missing.join(", ")}`);
      return json(500, { error: UNAVAILABLE });
    }

    if (!isJsonContentType(req)) return json(415, { error: "Send the submission as JSON" });
    if (!isSameOrigin(req, cfg.allowedOrigins)) return json(403, { error: "Submissions must come from the onboarding form" });

    limiter ??= createRateLimiter(cfg.rateLimit);
    const rl = limiter.hit(clientIp(req, context));
    if (!rl.allowed) return json(429, { error: "Too many submissions. Please wait a few minutes and try again." }, { "Retry-After": String(rl.retryAfter) });

    const declared = Number(req.headers.get("content-length") || 0);
    if (declared > MAX_BODY_BYTES) return json(413, { error: "Submission too large" });
    const raw = await req.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return json(413, { error: "Submission too large" });

    let body;
    try { body = JSON.parse(raw); } catch { return json(400, { error: "Invalid submission" }); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(400, { error: "Invalid submission" });

    // Honeypot: a hidden field real visitors never fill. Look successful, deliver nothing.
    if (typeof body.website2 === "string" && body.website2.trim()) {
      log.warn("Onboarding honeypot triggered; submission dropped");
      return json(200, { ok: true });
    }

    const code = req.headers.get("x-onboarding-code") ?? body.accessCode;
    if (!accessCodeMatches(code, cfg.accessCode))
      return json(403, { error: "This onboarding link isn’t valid. Open the link from your OpenBorder email again, or ask your OpenBorder contact for a new one." });

    const files = validateTaxForms(body.files);
    if (!files.ok) return json(files.status, { error: files.error });

    const submittedAt = now().toISOString();
    const { payload, errors } = validatePayload(body.payload, { taxForms: formMetadata(files.forms), submittedAt });
    if (errors.length) return json(400, { error: "Some answers need another look", details: errors.slice(0, 20) });

    const onboardingJson = JSON.stringify(payload);
    const prefillJson = JSON.stringify(payload.intake_prefill);
    if (Buffer.byteLength(onboardingJson, "utf8") > LIMITS.payloadJsonBytes) return json(413, { error: "Submission too large" });

    // Everything is rendered before anything is sent or uploaded, so a rendering bug fails the request
    // cleanly instead of leaving half a delivery behind.
    const sub = { payload, forms: files.forms, onboardingJson, prefillJson };
    if (cfg.mode === "tam-doc") sub.doc = prepareDocHtml(payload);
    else sub.mail = { subject: emailSubject(payload), text: emailBody(payload) };

    let delivered;
    const deadline = AbortSignal.timeout(deliveryTimeoutMs);
    try {
      delivered = cfg.mode === "tam-doc" ? await toDriveAndSlack(sub, cfg, deadline) : await toOperations(sub, cfg, deadline);
    } catch (err) {
      log.error(`Onboarding delivery (${cfg.mode}) failed: ${err?.message || err}`);
      return json(502, { error: cfg.mode === "tam-doc" ? "We couldn’t save your answers. Please try again." : "We couldn’t send your answers. Please try again." });
    }

    let obgpt = "not_configured";
    if (cfg.obgpt.invalid) log.error("OBGPT_WEBHOOK_URL isn’t a valid https URL, so OBGPT wasn’t notified");
    else if (cfg.obgpt.url) {
      obgpt = await obgptHandoff({
        url: cfg.obgpt.url, secret: cfg.obgpt.secret, timeoutMs: cfg.obgpt.timeoutMs, fetch: fetchImpl, log,
        body: { event: OBGPT_EVENT, submitted_at: submittedAt, mode: cfg.mode, payload, drive_links: delivered.driveLinks },
      });
    }
    log.info?.(`Onboarding submitted for ${JSON.stringify(payload.brand_name)} via ${cfg.mode}; obgpt_handoff=${obgpt}`);
    return json(200, { ok: true, obgpt_handoff: obgpt });
  }

  async function toOperations({ payload, forms, onboardingJson, prefillJson, mail }, cfg, deadline) {
    const { host, port, user, pass, from, to } = cfg.smtp;
    const transport = createTransport({
      host, port, secure: port === 465, requireTLS: port === 587, auth: { user, pass },
      disableFileAccess: true, disableUrlAccess: true, ...SMTP_TIMEOUTS,
    });
    const replyTo = payload.contacts.main.email;
    const sending = transport.sendMail({
      from, to,
      ...(isEmail(replyTo) ? { replyTo } : {}),
      subject: mail.subject,
      text: mail.text,
      attachments: [
        { filename: "onboarding.json", content: onboardingJson, contentType: "application/json" },
        { filename: "intake-prefill.json", content: prefillJson, contentType: "application/json" },
        ...forms.map((f) => ({ filename: `${f.form} - ${f.filename}`, content: f.content, contentType: f.contentType })),
      ],
    });
    try {
      await untilDeadline(sending, deadline);
    } finally {
      transport.close?.();
    }
    return { driveLinks: null };
  }

  async function toDriveAndSlack({ payload, forms, onboardingJson, prefillJson, doc: renderDoc }, cfg, deadline) {
    const { email, key, folder, taxFolder } = cfg.drive;
    const token = await googleAccessToken({ email, key, fetch: fetchImpl, endpoints, signal: deadline });
    const up = (o) => driveUpload({ token, fetch: fetchImpl, endpoints, signal: deadline, ...o });
    const brand = payload.brand_name, stamp = payload.submitted_at.slice(0, 10);

    const taxLinks = [];
    for (const f of forms) {
      const r = await up({ name: `${brand} - ${f.form}`, filename: f.filename, parent: taxFolder || folder, content: f.content, contentType: f.contentType });
      taxLinks.push({ form: f.form, filename: f.filename, url: r.url });
    }
    const full = await up({ name: `${brand} - onboarding.json (${stamp})`, parent: folder, mimeType: "application/json", content: onboardingJson, contentType: "application/json" });
    const prefill = await up({ name: `${brand} - intake-prefill.json (${stamp})`, parent: folder, mimeType: "application/json", content: prefillJson, contentType: "application/json" });
    const links = [
      { label: "onboarding.json (full submission)", url: full.url },
      { label: "intake-prefill.json (load into the intake form)", url: prefill.url },
      ...taxLinks.map((t) => ({ label: `${t.form}: ${t.filename}`, url: t.url })),
    ];
    const doc = await up({
      name: `${brand} - Merchant onboarding form (${stamp})`, parent: folder, mimeType: "application/vnd.google-apps.document",
      content: renderDoc(links), contentType: "text/html; charset=UTF-8",
    });

    // The Doc is saved, so a Slack problem shouldn't make the merchant resubmit.
    if (cfg.slackWebhook) {
      try {
        const r = await fetchImpl(cfg.slackWebhook, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(slackMessage(payload, doc.url)),
          redirect: "error", signal: AbortSignal.any([AbortSignal.timeout(SLACK_TIMEOUT_MS), deadline]),
        });
        if (!r.ok) log.error(`Slack post failed: HTTP ${r.status}`);
      } catch (err) { log.error(`Slack post failed: ${err?.message || err}`); }
    } else log.error("SLACK_WEBHOOK_URL isn’t set, so Slack wasn’t notified");

    return { driveLinks: { doc: doc.url, onboarding_json: full.url, intake_prefill: prefill.url, tax_forms: taxLinks } };
  }
}

function untilDeadline(promise, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason ?? new Error("Delivery timed out"));
    signal.addEventListener("abort", stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

export default createHandler();
