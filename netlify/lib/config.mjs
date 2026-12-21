// Reads the function's settings. Problems are reported by setting name only and are logged server-side;
// callers only ever see a generic error.
export const MODES = ["ops-bot", "tam-doc"];

const NEEDS = {
  "ops-bot": ["BOT_SMTP_USER", "BOT_SMTP_PASSWORD"],
  "tam-doc": ["GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PRIVATE_KEY", "ONBOARDING_DRIVE_FOLDER_ID"],
};

const v = (env, k) => (env[k] || "").trim();
const int = (env, k, d) => (/^\d+$/.test(v(env, k)) ? Number(v(env, k)) : d);
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
export const OBGPT_TIMEOUT = { min: 100, max: 10_000, default: 5_000 };

function webhookUrl(raw) {
  if (!raw) return { url: "" };
  try {
    const u = new URL(raw);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
    if (u.protocol === "https:" || (u.protocol === "http:" && local)) return { url: u.toString() };
  } catch { /* reported below */ }
  return { url: "", invalid: true };
}

export function readConfig(env = process.env) {
  const mode = v(env, "SUBMIT_MODE").toLowerCase();
  const modeOk = MODES.includes(mode);
  const missing = modeOk ? NEEDS[mode].filter((k) => !v(env, k)) : [];
  const obgpt = webhookUrl(v(env, "OBGPT_WEBHOOK_URL"));
  const smtpPort = int(env, "BOT_SMTP_PORT", 465);
  return {
    mode,
    modeOk,
    missing,
    accessCode: v(env, "ONBOARDING_ACCESS_CODE"),
    allowedOrigins: v(env, "ALLOWED_ORIGINS").split(",").map((s) => s.trim()).filter(Boolean),
    rateLimit: { max: int(env, "RATE_LIMIT_MAX", 10), windowMs: int(env, "RATE_LIMIT_WINDOW_SECONDS", 600) * 1000 },
    smtp: {
      host: v(env, "BOT_SMTP_HOST") || "smtp.gmail.com",
      port: smtpPort,
      user: v(env, "BOT_SMTP_USER"),
      pass: env.BOT_SMTP_PASSWORD || "",
      from: v(env, "ONBOARDING_FROM") || `OpenBorder Onboarding Bot <${v(env, "BOT_SMTP_USER")}>`,
      to: v(env, "ONBOARDING_TO") || "operations@openborder.com",
    },
    drive: {
      email: v(env, "GOOGLE_SERVICE_ACCOUNT_EMAIL"),
      key: (env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
      folder: v(env, "ONBOARDING_DRIVE_FOLDER_ID"),
      taxFolder: v(env, "TAX_FORMS_DRIVE_FOLDER_ID"),
    },
    slackWebhook: v(env, "SLACK_WEBHOOK_URL"),
    obgpt: { url: obgpt.url, invalid: !!obgpt.invalid, secret: env.OBGPT_WEBHOOK_SECRET || "", timeoutMs: clamp(int(env, "OBGPT_TIMEOUT_MS", OBGPT_TIMEOUT.default), OBGPT_TIMEOUT.min, OBGPT_TIMEOUT.max) },
  };
}
