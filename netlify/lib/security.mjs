import crypto from "node:crypto";

const sha256 = (s) => crypto.createHash("sha256").update(String(s), "utf8").digest();

// Hashing both sides first gives timingSafeEqual two equal-length buffers whatever the caller sends.
export function accessCodeMatches(provided, expected) {
  if (typeof provided !== "string" || !provided || !expected) return false;
  return crypto.timingSafeEqual(sha256(provided), sha256(expected));
}

export function isJsonContentType(req) {
  const ct = (req.headers.get("content-type") || "").toLowerCase();
  return /^application\/json\s*(;\s*charset=utf-8\s*)?$/.test(ct);
}

// Browsers always send Origin on a POST from fetch. For this site's own origin, Sec-Fetch-Site (when present)
// must say same-origin. An origin listed in ALLOWED_ORIGINS is a deliberate cross-site caller, so the browser
// labels it same-site or cross-site; that's accepted for listed origins only.
export function isSameOrigin(req, extraOrigins = []) {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  let self;
  try { self = new URL(req.url).origin; } catch { return false; }
  const site = req.headers.get("sec-fetch-site");
  if (origin === self) return !site || site === "same-origin";
  if (!extraOrigins.includes(origin)) return false;
  return !site || ["same-origin", "same-site", "cross-site"].includes(site);
}

export function clientIp(req, context = {}) {
  return context.ip || req.headers.get("x-nf-client-connection-ip") || "unknown";
}

// Fixed-window limiter per IP. Each function instance keeps its own window, so this caps bursts
// rather than giving an exact global limit.
export function createRateLimiter({ max, windowMs, now = Date.now }) {
  const hits = new Map();
  return {
    hit(key) {
      const t = now();
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= t) hits.delete(k);
      let w = hits.get(key);
      if (!w || w.reset <= t) { w = { count: 0, reset: t + windowMs }; hits.set(key, w); }
      w.count += 1;
      return { allowed: w.count <= max, retryAfter: Math.ceil((w.reset - t) / 1000) };
    },
  };
}

export const hmacSha256Hex = (secret, body) => crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");
