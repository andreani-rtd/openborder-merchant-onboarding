import { test as base, expect } from "@playwright/test";
import { startServer } from "../../scripts/serve.mjs";
import { CODE, mockSmtp } from "../helpers.mjs";

export { expect, CODE };
export const STORE_KEY = "ob-onboarding-v6";
export const STEP = { business: 0, team: 1, channel: 2, markets: 3, fc: 4, routing: 5, shipping: 6, products: 7, billing: 8, confirm: 9, review: 10 };
export const TITLES = ["Your business", "Who we’ll work with", "Your store and tools", "Markets and checkout", "Fulfillment", "Routing", "Shipping rates", "Your products", "Billing and tax", "Before we start", "Review and submit"];
export const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "latin1");

// A finished draft in the shape the app stores, ready to submit.
export function fullDraft(step = 0, patch) {
  const s = {
    started: true, step,
    data: {
      company_name: "Acme Goods", legal_name: "Acme Goods LLC", website: "acme.example", biz_address1: "1 Main St", biz_city: "Austin", biz_state: "TX", biz_postal: "78701", hq_country: "US",
      contact_timezone: "US Central", product_category: "Beauty and personal care",
      pc_name: "Ada Main", pc_email: "ada@acme.example", pc_phone: "+1 512 555 0101", ful_same: "Yes", bill_same: "Yes",
      channel: "shopify", shopify_store: "acme.myshopify.com", shopify_collab_code: "1234", shopify_plan: "Plus", erp: "None", order_emails: "Shopify", order_hold: "No", subscription_provider: "None",
      live_intl: "No", test_market: "GB", customer_pays: ["Tax", "Duties", "Shipping"], dt_fee: "customer",
      fc_operator: "in_house", fc_address1: "9 Dock Rd", fc_city: "Reno", fc_country: "US", fc_postal: "89501", wms: "ShipHero", consol_carrier: "own_carrier", consol_carrier_name: "FedEx Ground",
      made_in: "US", contains: ["None of these"], wholesale: "No", high_value: "No",
      tax_id: "12-3456789", tax_country: "US", invoice_currency: "USD", bill_addr_same: "Yes",
      ...Object.fromEntries(["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9"].map((k) => [k, "Yes"])),
    },
    contacts: [], existing: [], markets: ["GB", "DE", "FR"], routing: { mode: "rest", markets: [] }, locs: [], zones: [], zoneIdx: 0, collections: [],
    subm: { state: "idle" }, launched: false,
  };
  patch?.(s);
  return s;
}

export const test = base.extend({
  smtp: [async ({}, use) => { const s = await mockSmtp(); await use(s); await s.close(); }, { scope: "worker" }],
  app: [async ({ smtp }, use) => {
    const srv = await startServer({
      port: 0,
      env: {
        SUBMIT_MODE: "ops-bot", ONBOARDING_ACCESS_CODE: CODE, BOT_SMTP_USER: "bot@openborder.example", BOT_SMTP_PASSWORD: "x",
        BOT_SMTP_HOST: "127.0.0.1", BOT_SMTP_PORT: String(smtp.port), RATE_LIMIT_MAX: "1000",
      },
      deps: { logger: { error() {}, warn() {}, info() {}, log() {} } },
    });
    await use(srv);
    await srv.close();
  }, { scope: "worker" }],
  // Console errors a test expects, e.g. the browser logging a deliberate HTTP error.
  allowConsole: async ({}, use) => { await use([]); },
  // Fails the test on any uncaught page error, CSP violation or other console error.
  page: async ({ page, allowConsole }, use) => {
    const problems = [];
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !allowConsole.some((re) => re.test(m.text()))) problems.push(`console: ${m.text()}`); });
    await use(page);
    expect(problems).toEqual([]);
  },
});

export async function open(page, app, draft) {
  await page.goto(`${app.url}/?code=${encodeURIComponent(CODE)}`);
  if (draft) {
    await page.evaluate(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [STORE_KEY, draft]);
    await page.reload();
  }
}
export const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), STORE_KEY);
export const heading = (page) => page.locator("#main h1");
export const next = (page) => page.locator("#main .actions .btn", { hasText: "Next" });
