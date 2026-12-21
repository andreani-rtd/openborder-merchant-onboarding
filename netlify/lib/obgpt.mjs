import { hmacSha256Hex } from "./security.mjs";

export const OBGPT_EVENT = "merchant_onboarding.submitted";

// Returns "sent" or "failed". The primary submission has already succeeded by the time this runs,
// so a slow or unreachable OBGPT never fails the merchant's submission.
export async function obgptHandoff({ url, secret, timeoutMs, fetch, body, log = console }) {
  const raw = JSON.stringify(body);
  const headers = { "Content-Type": "application/json", "User-Agent": "openborder-merchant-onboarding" };
  if (secret) headers["X-OBGPT-Signature"] = `sha256=${hmacSha256Hex(secret, raw)}`;
  try {
    const r = await fetch(url, { method: "POST", headers, body: raw, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
    if (r.ok) return "sent";
    log.error(`OBGPT handoff failed: HTTP ${r.status}`);
  } catch (err) {
    log.error(`OBGPT handoff failed: ${err?.name === "TimeoutError" ? "timed out" : err?.message || err}`);
  }
  return "failed";
}
