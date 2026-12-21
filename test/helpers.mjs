import http from "node:http";
import crypto from "node:crypto";
import { SMTPServer } from "smtp-server";
import { simpleParser } from "mailparser";
import { createHandler } from "../netlify/functions/submit-onboarding.mjs";

export const ORIGIN = "https://onboarding.example";
export const URL_ = `${ORIGIN}/.netlify/functions/submit-onboarding`;
export const CODE = "correct-horse-battery";

export const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
export const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 2)]);

const clone = (o) => structuredClone(o);

// A complete, valid canonical submission as the browser builds it.
const VALID = {
  brand_name: "Acme Goods",
  legal_name: "Acme Goods LLC",
  website: "acme.example",
  duns: "123456789",
  business: {
    address: { line1: "1 Main St", city: "Austin", state: "TX", postal: "78701", country: "US" },
    phone: "+1 512 555 0100", general_inbox: "hello@acme.example", timezone: "US Central", years_in_business: 4,
    product_category: "Beauty and personal care",
  },
  platform: "shopify",
  shopify_plan: "Plus",
  store: { url: "acme.myshopify.com", collaborator_code: "1234", collaborator_code_unknown: false },
  tech_stack: { erp: "None", order_emails: "Shopify", fraud_tool: "Shopify built-in", order_hold: "No", returns_platform: "Loop Returns" },
  subscriptions: { provider: "Recharge", international_subscribers_today: "Yes" },
  contacts: {
    main: { name: "Ada Main", title: "Founder", email: "ada@acme.example", phone: "+1 512 555 0101" },
    fulfillment: { name: "Ada Main", email: "ada@acme.example", same_as_main: true },
    billing: { name: "Bill Payer", email: "billing@acme.example", same_as_main: false },
    additional: [{ name: "Wendy Warehouse", email: "wendy@3pl.example", role: "Operations", portal_access: "Operations (fulfillment portal)" }],
  },
  markets: {
    sells_internationally_today: true, current_provider: "Passport", switch_deadline: "2027-03-01", switch_reason: "Contract ends",
    existing: ["CA"], launch: ["GB", "DE", "CA"], test_order_market: "GB",
    checkout_costs: { customer_pays: ["Tax", "Duties", "Shipping"], deferment_fee_paid_by: "customer" },
    checkout_notes: "Free shipping over £150",
  },
  fulfillment: {
    model: "3pl", threepl_name: "Fast 3PL",
    address: { line1: "9 Dock Rd", city: "Reno", state: "NV", postal: "89501", country: "US" },
    wms: "ShipHero", daily_volume: "25 to 100", tsa_verified: "Yes",
    first_mile: { provider: "openborder_ups" },
    routing: [
      { location: "Fast 3PL", type: "primary", address: { line1: "9 Dock Rd", city: "Reno", country: "US" }, wms: "ShipHero", markets: ["GB", "DE"] },
      { location: "Toronto DC", type: "additional", address: { city: "Toronto", country: "CA" }, wms: "ShipStation", markets: ["CA"] },
    ],
  },
  shipping_zones: [
    { name: "Europe", countries: ["GB", "DE"], rate_mode: "openborder", adjustment: { mode: "all_orders", all_orders: { type: "Increase", percent: 10 } }, collection_rules: [{ collection: "Heavy tubs", order_type: "all", action: "Free shipping", value: null }], custom_rates: [] },
    { name: "Canada", countries: ["CA"], rate_mode: "custom", adjustment: { mode: "none" }, collection_rules: [], custom_rates: [{ name: "Flat", amount: 12.5, currency: "CAD", conditions: [{ type: "Order value", comparison: "Less than", value: "100", unit: "CAD" }] }] },
  ],
  product_collections: [{ name: "Heavy tubs", skus: ["TUB-001", "TUB-002"] }],
  products: { made_in: "United States", contains: ["Cosmetics or active ingredients"], skus_not_for_international: ["SKU-NOPE"], wholesale: "No", high_value: "No" },
  billing: { tax_id: "12-3456789", tax_id_unknown: false, tax_country: "US", invoice_currency: "USD", address_same_as_business: true, address: { line1: "1 Main St", city: "Austin", country: "US" } },
  // Shopify Plus launching in GB (tax-inclusive) and DE (EU): everything except the Grow/Advanced discount note.
  acknowledgements: ["c1", "c2", "c3", "c5", "c6", "c7", "c8", "c9"].map((id) => ({ id, accepted: true })),
};
export const validInput = (patch) => {
  const p = clone(VALID);
  if (patch) patch(p);
  return p;
};

export const OPS_ENV = { SUBMIT_MODE: "ops-bot", ONBOARDING_ACCESS_CODE: CODE, BOT_SMTP_USER: "bot@openborder.example", BOT_SMTP_PASSWORD: "app-password" };

export function makeRequest(body, { method = "POST", headers = {}, raw } = {}) {
  const h = { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin", "x-onboarding-code": CODE, ...headers };
  for (const k of Object.keys(h)) if (h[k] == null) delete h[k];
  return new Request(URL_, { method, headers: h, body: ["GET", "HEAD"].includes(method) ? undefined : raw ?? JSON.stringify(body) });
}
export const submission = (patch, extra = {}) => ({ payload: validInput(patch), files: [], website2: "", ...extra });

export function quietLogger() {
  const lines = [];
  const rec = (level) => (...a) => lines.push(`${level}: ${a.join(" ")}`);
  return { lines, error: rec("error"), warn: rec("warn"), info: rec("info"), log: rec("log") };
}

// Handler with a fake transport that records sent mail.
export function opsHandler(env = {}, extra = {}) {
  const sent = [];
  const logger = quietLogger();
  const handler = createHandler({
    env: { ...OPS_ENV, ...env },
    createTransport: (opts) => ({ opts, sendMail: async (m) => { sent.push({ opts, mail: m }); return { messageId: "x" }; } }),
    logger,
    ...extra,
  });
  return { handler, sent, logger };
}

export async function call(handler, req, ctx = { ip: "203.0.113.7" }) {
  const res = await handler(req, ctx);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, headers: res.headers, json, text };
}

// A local HTTP server that records every request and answers from per-path handlers.
export async function mockHttp(routes = {}) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, "http://x");
    const entry = { method: req.method, path: url.pathname, query: url.searchParams, headers: req.headers, body };
    requests.push(entry);
    const route = routes[url.pathname];
    const out = route ? await route(entry, requests) : { status: 404, json: { error: "no route" } };
    if (out.delay) await new Promise((r) => setTimeout(r, out.delay));
    if (res.destroyed) return;
    res.writeHead(out.status || 200, { "Content-Type": "application/json", ...(out.headers || {}) });
    res.end(out.json !== undefined ? JSON.stringify(out.json) : out.body || "");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, requests, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

// Mock Google (token + Drive upload), Slack and OBGPT on one local server.
export async function mockGoogleSlackObgpt({ obgpt = () => ({ status: 200, json: { ok: true } }), slack = () => ({ status: 200, body: "ok" }), upload } = {}) {
  let n = 0;
  const mock = await mockHttp({
    "/token": () => ({ json: { access_token: "test-token", expires_in: 3600 } }),
    "/upload/drive/v3/files": upload || (() => { n += 1; return { json: { id: `file${n}`, webViewLink: `https://drive.google.com/file/d/file${n}/view` } }; }),
    "/slack": slack,
    "/obgpt": obgpt,
  });
  return mock;
}

export const GOOGLE_KEY = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });

export function tamEnv(mock, extra = {}) {
  return {
    SUBMIT_MODE: "tam-doc", ONBOARDING_ACCESS_CODE: CODE,
    GOOGLE_SERVICE_ACCOUNT_EMAIL: "svc@project.iam.gserviceaccount.com", GOOGLE_PRIVATE_KEY: GOOGLE_KEY.replace(/\n/g, "\\n"),
    ONBOARDING_DRIVE_FOLDER_ID: "folder-main", SLACK_WEBHOOK_URL: `${mock.base}/slack`, ...extra,
  };
}
export const googleEndpoints = (mock) => ({ token: `${mock.base}/token`, upload: `${mock.base}/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink` });

// Splits a multipart/related Drive upload into its JSON metadata and file content.
export function parseDriveUpload(entry) {
  const boundary = /boundary=([^;]+)/.exec(entry.headers["content-type"])[1];
  const raw = entry.body.toString("latin1");
  const parts = raw.split(`--${boundary}`).slice(1, -1).map((p) => p.replace(/^\r\n/, "").replace(/\r\n$/, ""));
  const [metaPart, filePart] = parts;
  const meta = JSON.parse(metaPart.slice(metaPart.indexOf("\r\n\r\n") + 4));
  const contentType = /Content-Type: ([^\r\n]+)/.exec(filePart)[1];
  const content = Buffer.from(filePart.slice(filePart.indexOf("\r\n\r\n") + 4), "latin1");
  return { meta, contentType, content };
}

// A real SMTP server on localhost that accepts any login and keeps parsed messages.
export async function mockSmtp() {
  const messages = [];
  const server = new SMTPServer({
    disabledCommands: ["STARTTLS"], allowInsecureAuth: true, logger: false,
    onAuth: (auth, session, cb) => cb(null, { user: auth.username }),
    onData: (stream, session, cb) => {
      simpleParser(stream).then((mail) => { messages.push({ mail, envelope: session.envelope, user: session.user }); cb(); }, cb);
    },
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.server.address().port;
  return { port, messages, close: () => new Promise((r) => server.close(r)) };
}
