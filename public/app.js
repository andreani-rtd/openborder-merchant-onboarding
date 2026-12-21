import {
  COUNTRIES, REGION_ORDER, LIMITS, PLATFORMS, SHOPIFY_PLANS, BIGCOMMERCE_PLANS, API_PLATFORMS, API_SCOPES, YES_NO_NS, FREQUENCY,
  INDUSTRIES, CONTAINS, CONTAINS_EXCLUSIVE, ROLES, PORTAL_ACCESS, FULFILLMENT_MODELS, WMS_OPTIONS, DAILY_VOLUME, FIRST_MILE,
  CURRENT_PROVIDERS, CHECKOUT_COSTS, DEFERMENT, CURRENCIES, INVOICE_CURRENCIES, ORDER_TYPES, ADJUSTMENT_TYPES, COLLECTION_ACTIONS,
  CONDITION_TYPES, COMPARISONS, WEIGHT_UNITS, TAX_FORMS, ACKNOWLEDGEMENTS, countryName, isCountryCode, isTaxInclusive, isEmail,
  validatePayload,
} from "./schema.js";

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const flag = (c) => (isCountryCode(c) ? String.fromCodePoint(...[...c].map((ch) => 127397 + ch.charCodeAt(0))) : "");
const uid = () => Math.random().toString(36).slice(2, 10);
const pairs = (o) => (Array.isArray(o) ? o.map((v) => ({ v, l: v })) : Object.entries(o).map(([v, l]) => ({ v, l })));
const numOk = (v, min, max) => v !== "" && v != null && Number.isFinite(Number(v)) && Number(v) >= min && Number(v) <= max;
const toNum = (v) => (v === "" || v == null ? null : Number.isFinite(Number(v)) ? Number(v) : v);
const lines = (v) => String(v || "").split(/\s*[\n,]\s*/).map((s) => s.trim()).filter(Boolean);
function skuListError(v) {
  const n = LIMITS.skuExclusionChars.toLocaleString("en-US");
  if (String(v).length > LIMITS.skuExclusionChars) return `Keep this list under ${n} characters. Send the rest to your onboarding team as a file.`;
  const skus = lines(v);
  if (new Set(skus).size > LIMITS.skuExclusions) return `List up to ${LIMITS.skuExclusions.toLocaleString("en-US")} SKUs. Send the rest to your onboarding team as a file.`;
  const long = skus.find((s) => s.length > LIMITS.sku);
  if (long) return `Each SKU can be up to ${LIMITS.sku} characters. Check “${long.slice(0, 30)}…”.`;
  return "";
}
// Maps, and hasOwn on plain objects, so draft values like "constructor" or "__proto__" never hit Object.prototype.
const CODE_BY_NAME = new Map(COUNTRIES.map((x) => [x.n, x.c]));
const codeByName = (n) => (typeof n === "string" && CODE_BY_NAME.get(n)) || "";
const own = (map, k) => (typeof k === "string" && Object.hasOwn(map, k) ? map[k] : undefined);
const LAUNCHABLE = COUNTRIES.filter((x) => x.c !== "US");
const NS = "Not sure";
const ARROW = '<svg class="arrow" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h12M10 4l5 5-5 5"/></svg>';
const SUBMIT_URL = "/.netlify/functions/submit-onboarding";
const STORE_KEY = "ob-onboarding-v6";
const LEGACY_KEY = "ob-onb-v5";
const CODE_KEY = "ob-access-code";
const FILE_MAX = 4 * 1024 * 1024;
const FILES_TOTAL_MAX = 4.2 * 1024 * 1024;

/* ---------- access code: keep it out of the URL (and Referer) ---------- */
(() => {
  const params = new URLSearchParams(location.search);
  if (!params.has("code")) return;
  try { sessionStorage.setItem(CODE_KEY, params.get("code") || ""); } catch { /* private mode */ }
  params.delete("code");
  const q = params.toString();
  history.replaceState(history.state, "", location.pathname + (q ? `?${q}` : "") + location.hash);
})();
const accessCode = () => { try { return sessionStorage.getItem(CODE_KEY) || ""; } catch { return ""; } };

/* ---------- steps and fields ---------- */
const STEPS = [
  { id: "business", t: "Your business", lede: "The basics we put on your account." },
  { id: "team", t: "Who we’ll work with", lede: "One main contact is enough for the kickoff. We also need whoever packs your orders and whoever pays our invoices." },
  { id: "channel", t: "Your store and tools", lede: "How your store connects to OpenBorder, and the tools that touch your orders. If a question doesn’t make sense, pick Not sure." },
  { id: "markets", t: "Markets and checkout", lede: "Where you sell today, where you want to launch with OpenBorder, and what your customers pay at checkout." },
  { id: "fc", t: "Fulfillment", lede: "Where your orders ship from, the warehouse system you use, and how shipping works with OpenBorder." },
  { id: "routing", t: "Routing", lede: "Which location ships to each of your launch markets. One location per country." },
  { id: "shipping", t: "Shipping rates", lede: "The shipping options your international customers see at checkout." },
  { id: "products", t: "Your products", lede: "Carriers check these before they accept your goods. If you’re unsure about something, pick Not sure and we’ll check it with you." },
  { id: "billing", t: "Billing and tax", lede: "For invoices. You can skip the tax form upload and send it later." },
  { id: "confirm", t: "Before we start", lede: "How setup works. Tick each one so nothing surprises you later. If something isn’t clear, we’ll go through it on your kickoff call." },
  { id: "review", t: "Review and submit", lede: "Check your answers, then send them to your OpenBorder onboarding team." },
];
const stepIndex = (id) => STEPS.findIndex((s) => s.id === id);

const shop = (d) => d.channel === "shopify";
const platLabel = (d) => (shop(d) ? "Shopify" : d.channel === "bigcommerce" ? "BigCommerce" : "Our store platform");
const hasOpsUser = (s) => s.contacts.some((c) => isEmail(c.email) && c.access && c.access !== PORTAL_ACCESS[0]);
const usesObUps = (d) => d.consol_carrier === "openborder_ups";
const addr = (p, cond, ctry) => [
  { id: `${p}address1`, l: "Street address", req: 1, full: 1, if: cond },
  { id: `${p}city`, l: "City", req: 1, if: cond },
  { id: `${p}state`, l: "State or province", req: 1, if: cond },
  { id: `${p}postal`, l: "Postal code", req: 1, max: 40, if: cond },
  { id: ctry || `${p}country`, l: "Country", type: "country", def: "US", req: 1, if: cond },
];
const person = (p, cond, title) => [
  { id: `${p}name`, l: "Name", req: 1, if: cond },
  { id: p + (p === "fc_contact_" ? "role" : "title"), l: "Job title", ph: title || "", if: cond },
  { id: `${p}email`, l: "Email", type: "email", req: 1, if: cond },
  { id: `${p}phone`, l: "Phone", type: "tel", max: LIMITS.phone, if: cond },
];

const F = {
  business: [
    { sec: "Company" },
    { id: "company_name", l: "Brand name", req: 1, max: LIMITS.brandName },
    { id: "legal_name", l: "Legal business name", req: 1, hint: "The name your business is registered under. If you trade under your own name, use that." },
    { id: "website", l: "Website", req: 1, ph: "yourbrand.com", hint: "We share this with carriers to review your products" },
    { id: "duns", l: "DUNS number", max: 40, hint: "If you have one. It speeds up customs and carrier checks." },
    { sec: "Business address" },
    ...addr("biz_", null, "hq_country"),
    { sec: "A little more about you" },
    { id: "biz_phone", l: "Business phone", type: "tel", max: LIMITS.phone },
    { id: "general_inbox", l: "General inbox", type: "email", ph: "hello@yourbrand.com", hint: "The shared address customers write to, if you have one." },
    { id: "contact_timezone", l: "Your time zone", req: 1, max: 100, ph: "e.g. Europe/London or US Pacific" },
    { id: "years_in_business", l: "Years in business", type: "number", min: 0, max: 200 },
    { id: "product_category", l: "Product category", type: "select", o: INDUSTRIES, req: 1, hint: "What you mainly sell." },
    { id: "what_you_sell", l: "Tell us what you sell", req: 1, full: 1, ph: "For example: clean skincare, mostly serums and moisturisers", if: (d) => d.product_category === "Other" },
  ],
  team: [
    { sec: "Main contact" },
    ...person("pc_", null, "e.g. Founder or Head of ecommerce").map((f) => (f.id === "pc_phone" ? { ...f, req: 1 } : f)),
    { sec: "Fulfillment contact", sub: "Whoever packs and ships your orders. If a 3PL ships for you, your account manager there." },
    { id: "ful_same", l: "Same person as the main contact", type: "check" },
    ...person("fc_contact_", (d) => d.ful_same !== "Yes", "e.g. Warehouse manager"),
    { sec: "Billing contact", sub: "Who should get our invoices." },
    { id: "bill_same", l: "Same person as the main contact", type: "check" },
    ...person("billing_", (d) => d.bill_same !== "Yes", "e.g. Finance manager"),
  ],
  channel: [
    { id: "channel", type: "custom", req: 1, o: PLATFORMS },
    { sec: "Shopify details", if: shop },
    { id: "shopify_store", l: "Shopify store URL", req: 1, ph: "yourstore.myshopify.com", if: shop },
    { id: "shopify_collab_code", l: "Shopify collaborator request code", req: 1, ph: "1234", max: 4, pattern: /^\d{4}$/, patternMsg: "The code is 4 digits.", unsure: "I can’t find it. Help me on the kickoff call", if: shop,
      hint: "This lets our team ask for access to your store. In your Shopify admin go to Settings, then Users (or Users and permissions), then Security. The 4-digit code is in the Collaborators section. Only the store owner or an admin can see it." },
    { id: "shopify_plan", l: "Shopify plan", type: "seg", o: SHOPIFY_PLANS, req: 1, full: 1, if: shop, hint: "You’ll see it in your Shopify admin under Settings, then Plan. OpenBorder works with Grow or higher." },
    { id: "plan_basic_note", type: "note", tone: "warn", html: 1, l: () => "We can’t onboard a store on Shopify Basic. Shopify only allows the OpenBorder carrier app to be installed on the Grow plan or higher. Contact <a href=\"mailto:onboarding@openborder.com\">onboarding@openborder.com</a> to talk through your options.", if: (d) => shop(d) && d.shopify_plan === "Basic" },
    { id: "plan_discount_note", type: "note", l: "Heads up on discounts: when a cart has a discount, we calculate duties and taxes on the price before the discount. That’s how Shopify works on your plan. Shopify sends us the non-discounted amount, and our discount block, which lets us capture discounts, can only be installed on Shopify Plus.", if: (d) => shop(d) && ["Grow", "Advanced"].includes(d.shopify_plan) },
    { sec: "BigCommerce details", if: (d) => d.channel === "bigcommerce" },
    { id: "bc_store", l: "BigCommerce store URL", req: 1, ph: "yourstore.mybigcommerce.com", if: (d) => d.channel === "bigcommerce" },
    { id: "bc_plan", l: "BigCommerce plan", type: "select", o: BIGCOMMERCE_PLANS, if: (d) => d.channel === "bigcommerce" },
    { sec: "Your site", if: (d) => d.channel === "direct_api" },
    { id: "api_platform", l: "Which platform is your store on?", type: "select", o: API_PLATFORMS, req: 1, if: (d) => d.channel === "direct_api" },
    { id: "api_scope", l: "What do you need from our API?", type: "checks", o: API_SCOPES, req: 1, full: 1, if: (d) => d.channel === "direct_api" },
    { id: "api_sandbox", l: "Do you need test (sandbox) keys first?", type: "seg", o: ["Yes", "No"], if: (d) => d.channel === "direct_api" },
    { sec: "Your current tech stack", if: (d) => !!d.channel },
    { id: "erp", l: "ERP", type: "select", o: ["None", "NetSuite", "Brightpearl", "Cin7", "Acumatica", "SAP", "Other", NS], req: 1, if: (d) => !!d.channel },
    { id: "erp_other", l: "Which ERP?", req: 1, if: (d) => d.erp === "Other" },
    { id: "order_emails", l: "Who sends your order confirmation emails?", type: "seg", o: (d) => [platLabel(d), "Klaviyo", "Other", NS], req: 1, full: 1, if: (d) => !!d.channel, hint: "The email a customer gets right after they order." },
    { id: "order_emails_other", l: "Which tool?", req: 1, if: (d) => d.order_emails === "Other" },
    { id: "fraud_tool", l: "Fraud protection", type: "seg", o: (d) => [shop(d) ? "Shopify built-in" : `Built into ${d.channel === "bigcommerce" ? "BigCommerce" : "our platform"}`, "Another app", NS], full: 1, if: (d) => !!d.channel, hint: "The tool that flags risky orders before you ship them." },
    { id: "fraud_app", l: "Which app?", if: (d) => d.fraud_tool === "Another app" },
    { id: "order_hold", l: (d) => `Do you have any order hold rules in ${shop(d) ? "Shopify" : "your store"} that we need to be aware of?`, type: "seg", o: YES_NO_NS, req: 1, full: 1, if: (d) => !!d.channel, hint: "For example, a Shopify Flow rule or an app that holds orders before they’re fulfilled." },
    { id: "order_hold_detail", l: "Tell us about the hold rules", type: "textarea", req: 1, full: 1, ph: "e.g. orders over $500 are held for manual review for 24 hours", if: (d) => d.order_hold === "Yes" },
    { id: "subscription_provider", l: "Subscription app", type: "select", o: ["None", "Recharge", "Skio", "Loop Subscriptions", "Stay AI", "Rebuy", "Other"], req: 1, if: (d) => !!d.channel },
    { id: "subs_intl_now", l: "Do you have international subscribers today?", type: "seg", o: YES_NO_NS, req: 1, if: (d) => !!d.subscription_provider && d.subscription_provider !== "None" },
    { id: "subscription_other", l: "Which subscription app?", req: 1, if: (d) => d.subscription_provider === "Other" },
    { id: "subs_note", type: "note", l: "Once you go live, trigger a rate request to our carrier app for your international subscriptions. That way tax and duties are collected on the next subscription renewal.", if: (d) => d.subs_intl_now === "Yes" },
    { id: "returns_platform", l: "Returns platform", type: "select", o: ["None", "Redo", "Loop Returns", "AfterShip Returns", "Other"], if: (d) => !!d.channel },
    { id: "tech_notes", l: "Other apps that touch your orders", type: "textarea", full: 1, ph: "e.g. helpdesk, order editing apps, checkout extensions", if: (d) => !!d.channel },
  ],
  markets: [
    { id: "live_intl", l: "Do you already sell internationally?", type: "seg", o: ["Yes", "No"], req: 1, full: 1 },
    { id: "current_provider", l: "Who handles your international orders today?", type: "select", o: CURRENT_PROVIDERS, req: 1, if: (d) => d.live_intl === "Yes" },
    { id: "current_provider_other", l: "Which provider?", req: 1, if: (d) => d.live_intl === "Yes" && d.current_provider === "Other" },
    { id: "switch_deadline", l: "Do you have a hard date to move off them?", type: "date", if: (d) => d.live_intl === "Yes", hint: "For example, when your contract ends or the service shuts off. Leave blank if there’s no fixed date." },
    { id: "switch_reason", l: "What’s driving that date?", if: (d) => d.live_intl === "Yes" && !!d.switch_deadline, ph: "e.g. our current app is being retired" },
    { id: "test_market", type: "custom", req: 1 },
  ],
  fc: [
    { sec: "Where orders ship from" },
    { id: "fc_operator", l: "Who ships your orders?", type: "select", o: FULFILLMENT_MODELS, req: 1, hint: "A 3PL is a company that stores your stock and ships orders for you, like ShipBob or ShipHero." },
    { id: "threepl_name", l: "3PL name", req: 1, if: (d) => d.fc_operator === "3pl" },
    { id: "ob_fc", l: "Which OpenBorder fulfillment center?", req: 1, if: (d) => d.fc_operator === "openborder_fc" },
    { sec: "Warehouse address" },
    { id: "fc_address1", l: "Address line 1", req: 1, full: 1 },
    { id: "fc_address2", l: "Address line 2", full: 1 },
    { id: "fc_city", l: "City", req: 1 },
    { id: "fc_state", l: "State / region" },
    { id: "fc_country", l: "Country", type: "country", def: "US", req: 1 },
    { id: "fc_postal", l: "Postal code", req: 1, max: 40 },
    { sec: "Warehouse system" },
    { id: "wms", l: "Which WMS or shipping software does your warehouse use?", type: "select", o: WMS_OPTIONS, req: 1, full: 1 },
    { id: "wms_note", type: "note", l: (d) => `We’ll provide API keys to connect ${d.wms} to OpenBorder, so international labels print from your current setup.`, if: (d) => !!d.wms && d.wms !== "Other" },
    { id: "wms_other", l: "What’s your WMS?", req: 1, if: (d) => d.wms === "Other" },
    { id: "wms_other_note", type: "note", tone: "warn", l: (d) => `We’re not integrated with ${d.wms_other || "that WMS"} yet, so you’ll print international labels in the OpenBorder portal.`, if: (d) => d.wms === "Other" },
    { id: "daily_volume", l: "International orders per day (estimate)", type: "select", o: DAILY_VOLUME },
    { id: "tsa_verified", l: "Are you TSA verified?", type: "seg", o: YES_NO_NS, hint: "Just for our info. It helps us plan carrier checks." },
    { sec: "How shipping works with OpenBorder" },
    { id: "process_note", type: "note", html: 1, l: (d) => `<ol class="steps-list"><li>Print each international label from OpenBorder, ${d.wms && d.wms !== "Other" ? `through ${esc(d.wms)} (connected by API) or` : "in"} the OpenBorder portal.</li><li>Put each label on its own parcel.</li><li>Pack the labelled parcels together in one large box.</li><li>The consolidated box is picked up and taken to our consolidation center, where each parcel continues to its customer.</li></ol>` },
    { id: "consol_carrier", l: "Do you have a carrier to ship the consolidated boxes to our consolidation center?", type: "seg", o: FIRST_MILE, req: 1, full: 1, hint: "This is the first mile: getting the consolidated boxes from your warehouse to our consolidation center." },
    { id: "consol_carrier_name", l: "Which carrier?", req: 1, ph: "e.g. FedEx Ground, a local courier", if: (d) => d.consol_carrier === "own_carrier" },
    { id: "consol_note", type: "note", l: "You’ll book pickups for the consolidated boxes in the OpenBorder portal using our UPS account. We’ll include a step-by-step guide in your next-steps email.", if: usesObUps },
    { id: "consol_invite_note", type: "note", tone: "warn", html: 1, l: () => `No one has OpenBorder portal access yet. Add your 3PL or warehouse manager with <b>Operations</b> access in the “Anyone else” section on the <button type="button" class="linkbtn" data-go="${stepIndex("team")}">Who we’ll work with</button> step, so we can invite them to print labels and book pickups.`, if: (d, s) => usesObUps(d) && !hasOpsUser(s) },
    { id: "consol_invite_ok", type: "note", l: (d, s) => `We’ll invite ${s.contacts.filter((c) => isEmail(c.email) && c.access && c.access !== PORTAL_ACCESS[0]).map((c) => c.name || c.email).join(", ")} to the OpenBorder portal to print labels and book pickups.`, if: (d, s) => usesObUps(d) && hasOpsUser(s) },
  ],
  routing: [],
  shipping: [],
  products: [
    { id: "made_in", l: "Where are most of your products made?", type: "country", extra: ["Several countries", NS], req: 1 },
    { id: "contains", l: "Do any of your products contain these?", type: "checks", o: CONTAINS, req: 1, full: 1, hint: "Pick all that apply." },
    { id: "no_intl_products", l: "List SKU IDs that you don’t want to offer internationally", type: "textarea", full: 1, ph: "One SKU ID per line. Leave blank if none.",
      max: LIMITS.skuExclusionChars, softMax: 1, check: skuListError },
    { id: "wholesale", l: "Do you ship wholesale orders abroad?", type: "seg", o: FREQUENCY, req: 1, full: 1, hint: "Wholesale or B2B means bulk orders to other businesses, such as shops or distributors." },
    { id: "wholesale_note", type: "note", tone: "warn", if: (d) => ["Rarely", "Yes"].includes(d.wholesale), l: "OpenBorder doesn’t support B2B. Wholesale and B2B orders can’t be shipped internationally with OpenBorder, so keep those on your current shipping setup." },
    { id: "wholesale_share", l: "Share of revenue from wholesale or B2B (%)", type: "number", min: 0, max: 100, full: 1, if: (d) => ["Rarely", "Yes"].includes(d.wholesale), hint: "A rough guess is fine." },
    { id: "high_value", l: "Do you ship personal-use orders worth over $2,500 internationally?", type: "seg", o: FREQUENCY, req: 1, full: 1, hint: "A single order from one customer worth more than $2,500 in total." },
    { id: "high_value_note", type: "note", tone: "warn", if: (d) => ["Rarely", "Yes"].includes(d.high_value), l: "OpenBorder doesn’t ship orders above $2,500. Orders over that value can’t go through OpenBorder." },
    { id: "high_value_share", l: "Share of revenue from those orders (%)", type: "number", min: 0, max: 100, full: 1, if: (d) => ["Rarely", "Yes"].includes(d.high_value), hint: "A rough guess is fine." },
    { id: "known_restrictions", l: "Anything else carriers should know about your products?", type: "textarea", full: 1, ph: "e.g. supplements with ingredient limits, or items a carrier has restricted before" },
  ],
  billing: [
    { sec: "Tax" },
    { id: "tax_id", l: "Tax ID", req: 1, max: 60, unsure: "We don’t have one, or I’m not sure", hint: "In the US this is your EIN, the 9-digit number the IRS gave your business (12-3456789). Outside the US, use your business tax number." },
    { id: "tax_country", l: "Country of tax residence", type: "country", def: "US", req: 1, hint: "Usually the country where your business is registered." },
    { id: "w9", l: "W-9 form", type: "file", full: 1, if: (d) => (d.tax_country || "US") === "US", hint: "The IRS form that confirms your business name and tax ID. PDF, PNG or JPG, up to 4 MB. Optional for now." },
    { id: "w8", l: "W-8BEN or W-8BEN-E form", type: "file", full: 1, if: (d) => (d.tax_country || "US") !== "US", hint: "The IRS form businesses outside the US use to confirm they’re not US taxpayers. PDF, PNG or JPG, up to 4 MB. Optional for now." },
    { sec: "Invoices" },
    { id: "invoice_currency", l: "Which currency should we invoice you in?", type: "seg", o: INVOICE_CURRENCIES, def: "USD", req: 1, full: 1 },
    { id: "invoice_currency_other", l: "Which currency?", req: 1, max: 20, if: (d) => d.invoice_currency === "Other" },
    { sec: "Billing address" },
    { id: "bill_addr_same", l: "Same as our business address", type: "check" },
    ...addr("bill_", (d) => d.bill_addr_same !== "Yes"),
  ],
  // The server requires exactly these, with this text, so both sides read them from the shared schema.
  confirm: ACKNOWLEDGEMENTS.map((a) => ({
    id: a.id, type: "confirm", req: 1, l: a.text, hint: a.hint,
    if: a.when && ((d, s) => a.when({ platform: d.channel || null, shopify_plan: shop(d) ? d.shopify_plan : null, launch: s.markets })),
  })),
  review: [],
};
const CHECKOUT = [
  { id: "customer_pays", l: "Your customers pay", type: "checks", o: CHECKOUT_COSTS, def: [...CHECKOUT_COSTS], req: 1, full: 1, hint: "Anything not ticked, you cover" },
  { id: "dt_fee", l: "Do you want to pass the 5% deferment fee to your customers?", type: "seg", o: DEFERMENT, req: 1, full: 1, hint: "OpenBorder fronts duties and taxes on your behalf at customs. The deferment fee is 5% of those duties and taxes, and covers that cost." },
  { id: "checkout_notes", l: "Anything else about checkout?", type: "textarea", full: 1, ph: "e.g. free shipping over £150, or a margin added to shipping" },
];
const stepFields = (id) => [...(F[id] || []), ...(id === "markets" ? CHECKOUT : [])];
const ALL_FIELDS = STEPS.flatMap((s) => stepFields(s.id)).filter((f) => f.id);
const FIELD = Object.fromEntries(ALL_FIELDS.map((f) => [f.id, f]));
const FILE_FIELDS = ALL_FIELDS.filter((f) => f.type === "file").map((f) => f.id);
const lbl = (f, d) => (typeof f.l === "function" ? f.l(d, S) : f.l);
const optsOf = (f, d) => pairs(typeof f.o === "function" ? f.o(d) : f.o || []);

/* ---------- state ---------- */
const newRate = () => ({ id: uid(), name: "", amount: "", currency: "USD", conditions: [] });
const newZone = (name) => ({
  id: uid(), name: name || "Standard international", countries: [], mode: "openborder",
  adjOn: false, adjType: "Increase", adjValue: "10", byType: false,
  typeAdj: { one_time: { type: "Increase", value: "10" }, subscription: { type: "Increase", value: "0" }, mixed: { type: "Increase", value: "10" } },
  collOn: false, collRules: [], ownRates: [newRate()],
});
const blank = () => ({
  started: false, step: 0, data: {}, contacts: [], existing: [], markets: [], routing: { mode: "rest", markets: [] }, locs: [],
  zones: [], zoneIdx: 0, collections: [], subm: { state: "idle" }, launched: false, lostFiles: [], attachedNames: {},
});
let S = blank();
const FILES = {};

// Drafts come from localStorage, which anyone with the device (or a crafted link to a cloned site) could
// edit. Rebuild the state from known keys and types only; rendering escapes everything as well.
const str = (v, max = LIMITS.longText) => (typeof v === "string" ? v.slice(0, max) : typeof v === "number" ? String(v) : "");
const codes = (a) => [...new Set((Array.isArray(a) ? a : []).map((c) => (isCountryCode(c) ? c : codeByName(c))).filter((c) => c && c !== "US"))];
const oneOfV = (v, opts, d) => (opts.includes(v) ? v : d);
function sanitize(raw) {
  const o = raw && typeof raw === "object" ? raw : {};
  const s = blank();
  s.started = o.started === true;
  s.launched = o.launched === true;
  s.step = Number.isInteger(o.step) && o.step >= 0 && o.step < STEPS.length ? o.step : 0;
  const d = o.data && typeof o.data === "object" ? o.data : {};
  for (const f of ALL_FIELDS) {
    if (f.type === "file" || f.type === "note") continue;
    const v = d[f.id];
    if (f.type === "checks") { if (Array.isArray(v)) s.data[f.id] = v.filter((x) => typeof x === "string").slice(0, 20); }
    else if (f.type === "custom" && f.o) { if (Object.hasOwn(f.o, v)) s.data[f.id] = v; }
    // Over-long soft-limit values are kept (with headroom) so the form can show the error rather than cut them.
    else if (v != null && v !== "") s.data[f.id] = str(v, f.softMax ? f.max * 2 : Math.max(f.max || 0, LIMITS.longText));
    if (f.unsure && d[`${f.id}_unsure`] === "Yes") s.data[`${f.id}_unsure`] = "Yes";
  }
  // File bytes live only in memory. After a reload, remember which files were dropped so the form can
  // ask for them again instead of claiming they're still attached.
  const attached = o.attachedNames && typeof o.attachedNames === "object" ? o.attachedNames : {};
  const prevLost = Array.isArray(o.lostFiles) ? o.lostFiles : [];
  s.lostFiles = FILE_FIELDS.map((k) => {
    const n = attached[k] || (typeof d[k] === "string" && d[k]) || prevLost.find((x) => x?.field === k)?.name;
    return n ? { field: k, name: str(n, 120) } : null;
  }).filter(Boolean);
  s.contacts = (Array.isArray(o.contacts) ? o.contacts : []).slice(0, LIMITS.contacts).map((c) => ({
    name: str(c?.name, 300), email: str(c?.email, 254), phone: str(c?.phone, 60),
    role: oneOfV(c?.role, ROLES, ""), access: oneOfV(c?.access, PORTAL_ACCESS, PORTAL_ACCESS[0]),
  }));
  s.existing = codes(o.existing);
  s.markets = codes(o.markets);
  s.routing = { mode: o.routing?.mode === "specific" ? "specific" : "rest", markets: codes(o.routing?.markets) };
  s.locs = (Array.isArray(o.locs) ? o.locs : []).slice(0, LIMITS.locations - 1).map((l) => ({
    name: str(l?.name, 300), address1: str(l?.address1, 300), city: str(l?.city, 300), state: str(l?.state, 300), postal: str(l?.postal, 40),
    country: isCountryCode(l?.country) ? l.country : codeByName(l?.country), wms: oneOfV(l?.wms, WMS_OPTIONS, ""), markets: codes(l?.markets),
  }));
  s.collections = (Array.isArray(o.collections) ? o.collections : []).slice(0, LIMITS.collections).map((c) => ({
    id: str(c?.id, 20) || uid(), name: str(c?.name, 300), skus: (Array.isArray(c?.skus) ? c.skus : []).map((x) => str(x, LIMITS.sku)).filter(Boolean).slice(0, LIMITS.skus),
  })).filter((c) => c.name);
  const collIds = new Set(s.collections.map((c) => c.id));
  const adj = (a, t = "Increase", v = "0") => ({ type: oneOfV(a?.type, ADJUSTMENT_TYPES, t), value: str(a?.value, 10) || v });
  s.zones = (Array.isArray(o.zones) ? o.zones : []).slice(0, LIMITS.zones).map((z) => ({
    id: str(z?.id, 20) || uid(), name: str(z?.name, 300), countries: codes(z?.countries),
    mode: z?.mode === "custom" ? "custom" : "openborder",
    adjOn: z?.adjOn === true, adjType: oneOfV(z?.adjType, ADJUSTMENT_TYPES, "Increase"), adjValue: str(z?.adjValue, 10), byType: z?.byType === true,
    typeAdj: { one_time: adj(z?.typeAdj?.one_time, "Increase", "10"), subscription: adj(z?.typeAdj?.subscription), mixed: adj(z?.typeAdj?.mixed, "Increase", "10") },
    collOn: z?.collOn === true,
    collRules: (Array.isArray(z?.collRules) ? z.collRules : []).slice(0, LIMITS.collectionRules).map((r) => ({
      id: str(r?.id, 20) || uid(), coll: collIds.has(r?.coll) ? r.coll : "", cart: oneOfV(r?.cart, ["all", ...Object.keys(ORDER_TYPES)], "all"),
      action: oneOfV(r?.action, COLLECTION_ACTIONS, "Free shipping"), value: str(r?.value, 12),
    })),
    ownRates: (Array.isArray(z?.ownRates) ? z.ownRates : []).slice(0, LIMITS.rates).map((r) => ({
      id: str(r?.id, 20) || uid(), name: str(r?.name, 300), amount: str(r?.amount, 12), currency: oneOfV(r?.currency, CURRENCIES, "USD"),
      conditions: (Array.isArray(r?.conditions) ? r.conditions : []).slice(0, LIMITS.conditions).map((c) => ({
        id: str(c?.id, 20) || uid(), type: oneOfV(c?.type, CONDITION_TYPES, "Weight based"), comparison: oneOfV(c?.comparison, COMPARISONS, "Greater than"),
        value: c?.type === "Product collection" ? (collIds.has(c?.value) ? c.value : "") : str(c?.value, 40), unit: str(c?.unit, 10),
      })),
    })),
  }));
  s.zoneIdx = Number.isInteger(o.zoneIdx) ? o.zoneIdx : 0;
  // A reload can't be "still sending": the request died with the old page.
  s.subm = o.subm?.state === "sent" && s.launched ? { state: "sent" } : { state: "idle" };
  return s;
}

// Answers saved by the previous version of this form used labels instead of keys.
function migrateLegacy(o) {
  const d = { ...(o.data || {}) };
  const map = (k, m) => { if (own(m, d[k]) !== undefined) d[k] = m[d[k]]; };
  map("channel", { Shopify: "shopify", BigCommerce: "bigcommerce", "Direct API (landed cost)": "direct_api" });
  map("fc_operator", Object.fromEntries(Object.entries(FULFILLMENT_MODELS).map(([k, v]) => [v, k])));
  map("consol_carrier", Object.fromEntries(Object.entries(FIRST_MILE).map(([k, v]) => [v, k])));
  map("dt_fee", Object.fromEntries(Object.entries(DEFERMENT).map(([k, v]) => [v, k])));
  for (const k of ["hq_country", "fc_country", "bill_country", "tax_country", "made_in"]) if (codeByName(d[k])) d[k] = codeByName(d[k]);
  for (const k of ["customer_pays", "contains", "api_scope"]) if (typeof d[k] === "string") d[k] = d[k].split(", ").filter(Boolean);
  const cart = { otp: "one_time", sub: "subscription", mixed: "mixed" };
  const zones = (o.z2 || []).map((z) => ({
    ...z, mode: z.mode === "own" ? "custom" : "openborder",
    typeAdj: z.typeAdj && { one_time: z.typeAdj.otp, subscription: z.typeAdj.sub, mixed: z.typeAdj.mixed },
    collRules: (z.collRules || []).map((r) => ({ ...r, cart: cart[r.cart] || r.cart })),
    ownRates: (z.ownRates || []).map((r) => ({ ...r, conditions: (r.conditions || []).map((c) => (c.type === "Order type" ? { ...c, value: cart[c.value] || c.value } : c)) })),
  }));
  return {
    started: o.started, step: o.step, data: d, contacts: o.contacts, existing: o.existing, markets: o.markets,
    routing: { mode: d.fc_routing, markets: String(d.fc_route_markets || "").split(", ") }, locs: o.locs, zones, zoneIdx: o.z2i,
  };
}

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return sanitize(JSON.parse(raw));
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) { const s = sanitize(migrateLegacy(JSON.parse(legacy))); localStorage.removeItem(LEGACY_KEY); return s; }
  } catch { /* corrupt draft: start fresh */ }
  return blank();
}
function applyDefaults() {
  for (const f of ALL_FIELDS) if (f.def != null && S.data[f.id] == null) S.data[f.id] = Array.isArray(f.def) ? [...f.def] : f.def;
}

/* ---------- derived state ---------- */
// The one projection of answers that are actually on screen. A field whose condition is false is
// dropped, and so is anything that depended on it, so hidden or stale answers never reach the review,
// the payload or the intake prefill.
function visibleAnswers(s = S) {
  let d = { ...s.data };
  for (let i = 0; i < 10; i++) {
    const next = {};
    for (const f of ALL_FIELDS) {
      if (f.type === "note" || (f.if && !f.if(d, s))) continue;
      if (d[f.id] != null && d[f.id] !== "" && !(Array.isArray(d[f.id]) && !d[f.id].length)) next[f.id] = d[f.id];
      if (f.unsure && d[`${f.id}_unsure`] === "Yes") next[`${f.id}_unsure`] = "Yes";
    }
    const same = Object.keys(next).length === Object.keys(d).length;
    d = next;
    if (same) break;
  }
  return { data: d, s, existing: d.live_intl === "Yes" ? s.existing : [] };
}
const shownIn = (f, d) => !f.if || f.if(d, S);
const isUnsure = (f, d) => !!f.unsure && d[`${f.id}_unsure`] === "Yes";

function fieldError(f, d) {
  const v = d[f.id];
  if (v == null || v === "" || isUnsure(f, d)) return "";
  if (f.type === "email" && !isEmail(String(v).trim())) return "Enter a valid email address, like name@company.com.";
  if (f.type === "number" && !numOk(v, f.min ?? 0, f.max ?? 1e9)) return `Enter a number from ${f.min ?? 0} to ${f.max ?? 1e9}.`;
  if (f.pattern && !f.pattern.test(String(v).trim())) return f.patternMsg || "Check this value.";
  if (f.check) { const m = f.check(v); if (m) return m; }
  if (typeof v === "string" && v.length > (f.max || (f.type === "textarea" ? LIMITS.longText : LIMITS.text))) return "That’s too long.";
  if (["select", "seg"].includes(f.type) && !optsOf(f, d).some((o) => o.v === v)) return "Pick one of the options.";
  if (f.type === "country" && !isCountryCode(v) && !(f.extra || []).includes(v)) return "Pick a country.";
  return "";
}
function fieldOk(f, d) {
  if (f.type === "confirm") return !f.req || d[f.id] === "Yes";
  if (["check", "note", "file"].includes(f.type)) return true;
  if (f.id === "shopify_plan" && d.shopify_plan === "Basic") return false;
  if (isUnsure(f, d)) return true;
  const v = d[f.id];
  if (v == null || v === "" || (Array.isArray(v) && !v.length)) return !f.req;
  return !fieldError(f, d);
}

const primaryName = (d) => (d.fc_operator === "3pl" ? d.threepl_name || "Your 3PL" : d.fc_operator === "openborder_fc" ? d.ob_fc || "OpenBorder fulfillment center" : "Your warehouse");
const primaryWms = (d) => (d.wms === "Other" ? d.wms_other || "Other" : d.wms || "");
const locOwner = (c, skip) => S.locs.find((l, i) => i !== skip && l.markets.includes(c));
function routeOf(c, d = S.data) {
  const l = locOwner(c);
  if (l) return { name: l.name, wms: l.wms || "" };
  if (S.routing.mode === "rest" || S.routing.markets.includes(c)) return { name: primaryName(d), wms: primaryWms(d) };
  return null;
}
function ownerName(c, skipLoc) {
  const l = locOwner(c, skipLoc);
  if (l) return l.name;
  if (skipLoc !== "primary" && S.routing.mode === "specific" && S.routing.markets.includes(c)) return primaryName(S.data);
  return "";
}

const collName = (id) => S.collections.find((c) => c.id === id)?.name || "";
function zoneIssues(z) {
  const out = [];
  if (!z.countries.length) out.push("Add at least one country to this zone.");
  if (z.mode === "custom") {
    if (!z.ownRates.length) out.push("Add at least one rate.");
    z.ownRates.forEach((r, i) => {
      if (!numOk(r.amount, 0, 100000)) out.push(`Rate ${i + 1}: enter an amount of 0 or more (0 means free).`);
      r.conditions.forEach((c) => {
        if (c.type === "Product collection" && !c.value) out.push(`Rate ${i + 1}: pick a collection for the condition.`);
        if (["Weight based", "Order value"].includes(c.type) && !numOk(c.value, 0, 1e7)) out.push(`Rate ${i + 1}: enter a threshold of 0 or more.`);
      });
    });
  } else {
    const adjs = !z.adjOn ? [] : z.byType ? Object.entries(z.typeAdj).map(([k, a]) => [ORDER_TYPES[k], a]) : [["Adjustment", { type: z.adjType, value: z.adjValue }]];
    for (const [name, a] of adjs) {
      if (!numOk(a.value, 0, a.type === "Decrease" ? 100 : 1000)) out.push(a.type === "Decrease" ? `${name}: a decrease must be between 0 and 100%.` : `${name}: enter a percentage from 0 to 1000.`);
    }
    if (z.collOn) z.collRules.forEach((r, i) => {
      if (!r.coll) out.push(`Collection rate ${i + 1}: pick a collection.`);
      if (r.action !== "Free shipping" && !numOk(r.value, 0, r.action === "Decrease" ? 100 : 100000)) out.push(`Collection rate ${i + 1}: ${r.action === "Decrease" ? "a decrease must be between 0 and 100%" : "enter a value of 0 or more"}.`);
    });
  }
  return out;
}

function stepDone(id, V = visibleAnswers()) {
  const d = V.data;
  if (id === "review") return S.launched;
  if (!stepFields(id).filter((f) => !f.sec && shownIn(f, d)).every((f) => fieldOk(f, d))) return false;
  if (id === "team") return S.contacts.every((c) => !c.email || isEmail(c.email.trim()));
  if (id === "channel") return !!d.channel && !(shop(d) && d.shopify_plan === "Basic");
  if (id === "markets") return S.markets.length > 0 && S.markets.includes(d.test_market) && (d.live_intl !== "Yes" || S.existing.length > 0);
  if (id === "routing") return S.markets.length > 0 && S.locs.every((l) => l.markets.length) && S.markets.every((c) => routeOf(c, d));
  if (id === "shipping") {
    const counts = {};
    S.zones.forEach((z) => z.countries.forEach((c) => { counts[c] = (counts[c] || 0) + 1; }));
    return S.markets.length > 0 && S.markets.every((c) => counts[c] === 1) && S.zones.every((z) => !zoneIssues(z).length);
  }
  return true;
}

/* Keeps related state consistent after every change. Never called while checking whether a step is done. */
function normalize() {
  const m = S.markets;
  if (!m.includes(S.data.test_market)) delete S.data.test_market;
  S.existing = S.existing.filter((c) => isCountryCode(c));
  S.locs.forEach((l) => { l.markets = l.markets.filter((c) => m.includes(c)); });
  const inLocs = new Set(S.locs.flatMap((l) => l.markets));
  S.routing.markets = S.routing.markets.filter((c) => m.includes(c) && !inLocs.has(c));
  if (!S.zones.length) S.zones.push(newZone());
  const seen = new Set();
  S.zones.forEach((z) => { z.countries = z.countries.filter((c) => m.includes(c) && !seen.has(c) && seen.add(c)); });
  // With a single zone, every launch market belongs to it, including markets added later.
  if (S.zones.length === 1) S.zones[0].countries = [...m];
  if (!(S.zoneIdx >= 0 && S.zoneIdx < S.zones.length)) S.zoneIdx = 0;
  const collIds = new Set(S.collections.map((c) => c.id));
  S.zones.forEach((z) => {
    z.collRules = z.collRules.filter((r) => !r.coll || collIds.has(r.coll));
    // Dropping the condition would turn "only carts with this collection" into "every order", so the
    // condition stays with no collection picked, which flags the rate until the merchant fixes it.
    z.ownRates.forEach((r) => r.conditions.forEach((c) => { if (c.type === "Product collection" && c.value && !collIds.has(c.value)) c.value = ""; }));
  });
  const V = visibleAnswers();
  for (const k of FILE_FIELDS) if (!shownIn(FIELD[k], V.data)) { delete FILES[k]; S.lostFiles = S.lostFiles.filter((x) => x.field !== k); }
}
function save() {
  normalize();
  S.attachedNames = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, f.name]));
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch { /* storage full or blocked */ }
}

/* ---------- payload ---------- */
function buildPayload(V = visibleAnswers()) {
  const d = V.data, yes = (k) => d[k] === "Yes", platform = d.channel || null;
  const main = { name: d.pc_name, title: d.pc_title, email: d.pc_email, phone: d.pc_phone };
  const bizAddr = { line1: d.biz_address1, city: d.biz_city, state: d.biz_state, postal: d.biz_postal, country: d.hq_country };
  const inLocs = new Set(S.locs.flatMap((l) => l.markets));
  const primaryMarkets = S.markets.filter((c) => !inLocs.has(c) && (S.routing.mode === "rest" || S.routing.markets.includes(c)));
  const adj = (a) => ({ type: a.type, percent: toNum(a.value) });
  return {
    brand_name: d.company_name, legal_name: d.legal_name, website: d.website, duns: d.duns,
    business: { address: bizAddr, phone: d.biz_phone, general_inbox: d.general_inbox, timezone: d.contact_timezone, years_in_business: toNum(d.years_in_business), product_category: d.product_category, what_you_sell: d.what_you_sell },
    platform,
    shopify_plan: platform === "shopify" ? d.shopify_plan : null,
    store: {
      url: platform === "shopify" ? d.shopify_store : platform === "bigcommerce" ? d.bc_store : "",
      collaborator_code: yes("shopify_collab_code_unsure") ? "" : d.shopify_collab_code,
      collaborator_code_unknown: platform === "shopify" ? yes("shopify_collab_code_unsure") : null,
      bigcommerce_plan: d.bc_plan, api_platform: d.api_platform, api_scope: d.api_scope || [],
      api_sandbox_first: d.api_sandbox ? d.api_sandbox === "Yes" : null,
    },
    tech_stack: {
      erp: d.erp === "Other" ? d.erp_other : d.erp, order_emails: d.order_emails === "Other" ? d.order_emails_other : d.order_emails,
      fraud_tool: d.fraud_tool === "Another app" ? d.fraud_app || "Another app" : d.fraud_tool,
      order_hold: d.order_hold, order_hold_detail: d.order_hold_detail, returns_platform: d.returns_platform, other_apps: d.tech_notes,
    },
    subscriptions: { provider: d.subscription_provider === "Other" ? d.subscription_other : d.subscription_provider, international_subscribers_today: d.subs_intl_now },
    contacts: {
      main,
      fulfillment: yes("ful_same") ? { ...main, same_as_main: true } : { name: d.fc_contact_name, title: d.fc_contact_role, email: d.fc_contact_email, phone: d.fc_contact_phone, same_as_main: false },
      billing: yes("bill_same") ? { ...main, same_as_main: true } : { name: d.billing_name, title: d.billing_title, email: d.billing_email, phone: d.billing_phone, same_as_main: false },
      additional: S.contacts.filter((c) => c.name.trim() || c.email.trim()).map((c) => ({ name: c.name, email: c.email.trim(), phone: c.phone, role: c.role || null, portal_access: c.access })),
    },
    markets: {
      sells_internationally_today: d.live_intl ? d.live_intl === "Yes" : null,
      current_provider: d.current_provider === "Other" ? d.current_provider_other : d.current_provider,
      switch_deadline: d.switch_deadline, switch_reason: d.switch_reason,
      existing: V.existing, launch: [...S.markets], test_order_market: d.test_market,
      checkout_costs: { customer_pays: d.customer_pays || [], deferment_fee_paid_by: d.dt_fee },
      checkout_notes: d.checkout_notes,
    },
    fulfillment: {
      model: d.fc_operator, threepl_name: d.threepl_name, openborder_fc: d.ob_fc,
      address: { line1: d.fc_address1, line2: d.fc_address2, city: d.fc_city, state: d.fc_state, postal: d.fc_postal, country: d.fc_country },
      wms: d.wms, wms_other: d.wms_other, daily_volume: d.daily_volume, tsa_verified: d.tsa_verified,
      first_mile: { provider: d.consol_carrier, carrier_name: d.consol_carrier_name },
      routing: [
        { location: primaryName(d), type: "primary", address: { line1: d.fc_address1, city: d.fc_city, state: d.fc_state, postal: d.fc_postal, country: d.fc_country }, wms: primaryWms(d), markets: primaryMarkets },
        ...S.locs.map((l) => ({ location: l.name, type: "additional", address: { line1: l.address1, city: l.city, state: l.state, postal: l.postal, country: l.country || null }, wms: l.wms, markets: l.markets })),
      ],
    },
    shipping_zones: S.zones.map((z) => ({
      name: z.name, countries: z.countries, rate_mode: z.mode,
      adjustment: z.mode !== "openborder" || !z.adjOn ? { mode: "none" }
        : z.byType ? { mode: "by_order_type", by_order_type: { one_time: adj(z.typeAdj.one_time), subscription: adj(z.typeAdj.subscription), mixed: adj(z.typeAdj.mixed) } }
          : { mode: "all_orders", all_orders: adj({ type: z.adjType, value: z.adjValue }) },
      collection_rules: z.mode === "openborder" && z.collOn ? z.collRules.filter((r) => r.coll).map((r) => ({ collection: collName(r.coll), order_type: r.cart, action: r.action, value: r.action === "Free shipping" ? null : toNum(r.value) })) : [],
      custom_rates: z.mode === "custom" ? z.ownRates.map((r) => ({
        name: r.name, amount: toNum(r.amount), currency: r.currency,
        conditions: r.conditions.map((c) => (c.type === "Order type" ? { type: c.type, value: c.value } : c.type === "Product collection" ? { type: c.type, value: collName(c.value) } : { type: c.type, comparison: c.comparison, value: c.value, unit: c.unit })),
      })) : [],
    })),
    product_collections: S.collections.map((c) => ({ name: c.name, skus: c.skus })),
    products: {
      made_in: isCountryCode(d.made_in) ? countryName(d.made_in) : d.made_in, contains: d.contains || [],
      skus_not_for_international: lines(d.no_intl_products), wholesale: d.wholesale, wholesale_share: toNum(d.wholesale_share),
      high_value: d.high_value, high_value_share: toNum(d.high_value_share), notes: d.known_restrictions,
    },
    billing: {
      tax_id: yes("tax_id_unsure") ? "" : d.tax_id, tax_id_unknown: yes("tax_id_unsure"), tax_country: d.tax_country,
      invoice_currency: d.invoice_currency === "Other" ? d.invoice_currency_other : d.invoice_currency,
      address: yes("bill_addr_same") ? bizAddr : { line1: d.bill_address1, city: d.bill_city, state: d.bill_state, postal: d.bill_postal, country: d.bill_country },
      address_same_as_business: yes("bill_addr_same"),
    },
    acknowledgements: F.confirm.filter((f) => shownIn(f, d)).map((f) => ({ id: f.id, accepted: d[f.id] === "Yes" })),
  };
}
const filesToSend = (V) => FILE_FIELDS.filter((k) => FILES[k] && shownIn(FIELD[k], V.data)).map((k) => ({ field: k, filename: FILES[k].name, base64: FILES[k].b64 }));

/* ---------- top bar ---------- */
function renderSide() {
  const pct = !S.started ? 0 : Math.max(4, Math.round(((S.launched ? STEPS.length : S.step) / (STEPS.length - 1)) * 100));
  const b = document.getElementById("pbar");
  b.setAttribute("aria-valuenow", String(Math.min(pct, 100)));
  b.firstElementChild.style.width = `${Math.min(pct, 100)}%`;
  const name = S.data.company_name;
  document.getElementById("top-name").textContent = name ? `${name} onboarding` : "Brand onboarding";
  document.title = `${name ? `${name} onboarding` : "Onboarding"} | OpenBorder`;
}

/* ---------- fields ---------- */
function countryOptions(v, extra) {
  return (extra || []).map((o) => `<option value="${esc(o)}" ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")
    + REGION_ORDER.map((r) => `<optgroup label="${esc(r)}">${COUNTRIES.filter((x) => x.r === r).map((x) => `<option value="${x.c}" ${x.c === v ? "selected" : ""}>${flag(x.c)} ${esc(x.n)}</option>`).join("")}</optgroup>`).join("");
}
function fieldHTML(x, d) {
  const v = S.data[x.id] ?? "", id = `fld_${x.id}`, opts = optsOf(x, d), label = lbl(x, d);
  if (x.type === "confirm") return `<label class="cf ${v === "Yes" ? "on" : ""}"><input type="checkbox" data-cf="${x.id}" ${v === "Yes" ? "checked" : ""}><span>${esc(label)}${x.hint ? `<small>${esc(x.hint)}</small>` : ""}</span></label>`;
  if (x.type === "note") return `<div class="f full"><div class="note ${x.tone || ""} flush"><span class="ic">${x.tone === "warn" ? "⚠️" : "ℹ️"}</span><div>${x.html ? label : esc(label)}</div></div></div>`;
  if (x.type === "check") return `<div class="f full"><label class="ck"><input type="checkbox" data-cf="${x.id}" ${v === "Yes" ? "checked" : ""}>${esc(label)}</label></div>`;
  const un = isUnsure(x, S.data);
  const max = x.max || (x.type === "textarea" ? LIMITS.longText : LIMITS.text);
  let inp;
  if (x.type === "select") inp = `<select id="${id}" data-f="${x.id}" data-rr="1"><option value="">Select</option>${opts.map((o) => `<option value="${esc(o.v)}" ${o.v === v ? "selected" : ""}>${esc(o.l)}</option>`).join("")}</select>`;
  else if (x.type === "country") inp = `<select id="${id}" data-f="${x.id}" data-rr="1"><option value="">Select</option>${countryOptions(v, x.extra)}</select>`;
  else if (x.type === "file") inp = fileHTML(x, id);
  else if (x.type === "textarea") inp = `<textarea id="${id}" data-f="${x.id}" ${x.softMax ? "" : `maxlength="${max}"`} placeholder="${esc(x.ph || "")}">${esc(v)}</textarea>`;
  else if (x.type === "seg") inp = `<div class="seg" role="group" aria-label="${esc(label)}">${opts.map((o) => `<button type="button" data-seg="${x.id}" data-v="${esc(o.v)}" aria-pressed="${o.v === v}">${esc(o.l)}</button>`).join("")}</div>`;
  else if (x.type === "checks") { const sel = Array.isArray(v) ? v : []; inp = `<div class="checks" role="group" aria-label="${esc(label)}">${opts.map((o) => `<button type="button" data-chk="${x.id}" data-v="${esc(o.v)}" aria-pressed="${sel.includes(o.v)}">${esc(o.l)}</button>`).join("")}</div>`; }
  else inp = `<input id="${id}" data-f="${x.id}" type="${x.type || "text"}" value="${un ? "" : esc(v)}" placeholder="${esc(x.ph || "")}" ${x.type === "number" ? `min="${x.min ?? 0}" max="${x.max ?? ""}" step="any" inputmode="decimal"` : `maxlength="${max}"`} ${un ? "disabled" : ""} ${x.type === "email" ? 'autocomplete="email"' : ""}>`;
  const grp = ["seg", "checks", "file"].includes(x.type);
  const err = fieldError(x, S.data);
  return `<div class="f ${x.full ? "full" : ""}"><label ${grp ? "" : `for="${id}"`}>${esc(label)}${x.req ? "" : ' <span class="opt">(optional)</span>'}</label>${inp}`
    + `<span class="hint err" data-err="${x.id}" ${err ? "" : "hidden"}>${esc(err)}</span>`
    + (x.unsure ? `<label class="ck"><input type="checkbox" data-cf="${x.id}_unsure" ${un ? "checked" : ""}>${esc(x.unsure)}</label>` : "")
    + (x.hint ? `<span class="hint">${esc(x.hint)}</span>` : "") + "</div>";
}
function fileHTML(x, id) {
  const f = FILES[x.id];
  const lost = S.lostFiles.find((l) => l.field === x.id);
  if (f) return `<div class="file-row"><span>📎 ${esc(f.name)}</span><small class="muted">${(f.size / 1024 / 1024).toFixed(1)} MB, attached</small><button type="button" class="btn sec sm" data-fclear="${x.id}">Remove</button></div>`;
  return `${lost ? `<div class="note warn flush"><span class="ic">⚠️</span><div>We couldn’t keep <b>${esc(lost.name)}</b> after the page reloaded. Attach it again, or send it to us later.</div></div>` : ""}`
    + `<div class="file-row"><label class="btn sec sm" for="${id}">Upload</label><input class="sr" type="file" id="${id}" data-file="${x.id}" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"></div>`;
}
function renderFields(fs, d) {
  let h = "", open = false;
  const close = () => { if (open) { h += "</div>"; open = false; } };
  for (const x of fs) {
    if (x.sec) { if (shownIn(x, d)) { close(); h += `<h3 class="section-title">${esc(x.sec)}</h3>${x.sub ? `<p class="lede sub">${esc(x.sub)}</p>` : ""}`; } continue; }
    if (x.type === "custom" || !shownIn(x, d)) continue;
    if (!open) { h += '<div class="grid">'; open = true; }
    h += fieldHTML(x, d);
  }
  close();
  return h;
}

/* ---------- multi-select dropdown ---------- */
let modalSel = [], modalIdx = -1;
const MS_DIRTY = new Set();
let pendingRender = false, pointerDown = false, restoringFocus = false;
const MS = {
  existing: { get: () => S.existing, set: (a) => { S.existing = a; }, opts: () => LAUNCHABLE.map((x) => ({ v: x.c, label: x.n, group: x.r })) },
  launch: {
    get: () => S.markets, set: (a) => { S.markets = a; },
    opts: () => LAUNCHABLE.map((x) => ({ v: x.c, label: x.n, group: x.r, meta: `DDP${x.ti ? " · TAX-INCL" : ""} · ${x.cur}${S.existing.includes(x.c) ? " · sells here today" : ""}` })),
  },
  route: { get: () => S.routing.markets, set: (a) => { S.routing.markets = a; }, opts: () => S.markets.map((c) => { const o = ownerName(c, "primary"); return { v: c, label: countryName(c), disabled: !!o, meta: o ? `Fulfilled by ${o}` : "" }; }) },
  loc: { get: () => modalSel, set: (a) => { modalSel = a; }, noRender: true, opts: () => S.markets.map((c) => { const o = ownerName(c, modalIdx); return { v: c, label: countryName(c), disabled: !!o, meta: o ? `Fulfilled by ${o}` : "" }; }) },
};
function msChips(key) {
  const cfg = MS[key], o = cfg.opts();
  return cfg.get().map((v) => { const x = o.find((y) => y.v === v) || { label: countryName(v) || v }; return `<span class="ms-chip">${flag(v)} ${esc(x.label)}<button type="button" data-msdel="${key}" data-v="${esc(v)}" aria-label="Remove ${esc(x.label)}">×</button></span>`; }).join("");
}
function msHTML(key, ph) {
  const cfg = MS[key], sel = cfg.get(), opts = cfg.opts();
  const optH = (x) => `<button type="button" role="option" tabindex="-1" data-msopt="${key}" data-v="${esc(x.v)}" data-n="${esc(x.label.toLowerCase())}" aria-selected="${sel.includes(x.v)}" ${x.disabled ? 'aria-disabled="true"' : ""}><span aria-hidden="true">${flag(x.v)}</span><span>${esc(x.label)}</span>${x.meta ? `<small>${esc(x.meta)}</small>` : ""}</button>`;
  const groups = [...new Set(opts.map((x) => x.group).filter(Boolean))];
  const allRow = !groups.length && opts.filter((x) => !x.disabled).length > 1 ? `<div class="ms-g" data-g="*"><span>All available markets</span><button type="button" tabindex="-1" data-msgroup="${key}" data-g="*">Select all</button></div>` : "";
  const body = groups.length
    ? groups.map((g) => `<div class="ms-g" data-g="${esc(g)}"><span>${esc(g)}</span><button type="button" tabindex="-1" data-msgroup="${key}" data-g="${esc(g)}">Select all</button></div>${opts.filter((x) => x.group === g).map(optH).join("")}`).join("")
    : allRow + opts.map(optH).join("");
  return `<div class="ms" data-ms="${key}"><div class="ms-chips">${msChips(key)}</div>
   <input class="ms-q" id="msq_${key}" data-msq="${key}" type="search" role="combobox" aria-controls="msl_${key}" aria-autocomplete="list" placeholder="${esc(ph)}" autocomplete="off" aria-expanded="false" aria-label="${esc(ph)}">
   <div class="ms-list" id="msl_${key}" data-mslist="${key}" role="listbox" aria-multiselectable="true" aria-label="${esc(ph)}" hidden>${body || '<p class="muted pad">No countries to pick from</p>'}</div></div>`;
}
function msRefresh(key) {
  const box = document.querySelector(`[data-ms="${key}"]`);
  if (!box) return;
  const sel = MS[key].get();
  box.querySelector(".ms-chips").innerHTML = msChips(key);
  box.querySelectorAll("[data-msopt]").forEach((b) => b.setAttribute("aria-selected", String(sel.includes(b.dataset.v))));
  MS_DIRTY.add(key);
  if (!MS[key].noRender) save();
  renderSide();
}
function msToggle(key, v) { const cfg = MS[key], cur = cfg.get(); cfg.set(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]); msRefresh(key); }
function msOpen(key, open) {
  const box = document.querySelector(`[data-ms="${key}"]`);
  if (!box) return;
  box.querySelector(".ms-list").hidden = !open;
  box.querySelector(".ms-q").setAttribute("aria-expanded", String(open));
}
// Closing a list never re-renders on the spot: re-rendering between mousedown and click would replace
// the button being clicked (say, Next) and swallow the click. The re-render waits for flushRender().
function msClose(key) {
  msOpen(key, false);
  if (MS_DIRTY.delete(key) && !MS[key].noRender) pendingRender = true;
}
function flushRender() {
  if (!pendingRender || pointerDown) return;
  pendingRender = false;
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}
function msFilter(key, q) {
  q = (q || "").toLowerCase();
  const box = document.querySelector(`[data-ms="${key}"]`);
  if (!box) return;
  box.querySelectorAll("[data-msopt]").forEach((b) => { b.hidden = !b.dataset.n.includes(q); });
  box.querySelectorAll(".ms-g").forEach((h) => {
    const g = h.dataset.g;
    h.hidden = ![...box.querySelectorAll("[data-msopt]")].some((b) => !b.hidden && (g === "*" || MS[key].opts().find((x) => x.v === b.dataset.v)?.group === g));
  });
}

/* ---------- panels ---------- */
const TOP = {}, P = {};

P.team = () => {
  const ro = (r) => ROLES.map((o) => `<option ${o === r ? "selected" : ""}>${esc(o)}</option>`).join("");
  const ac = (a) => PORTAL_ACCESS.map((o) => `<option ${o === (a || PORTAL_ACCESS[0]) ? "selected" : ""}>${esc(o)}</option>`).join("");
  const warn = usesObUps(S.data) && !hasOpsUser(S);
  return `<h3 class="section-title" id="anyone-else">Anyone else, and OpenBorder portal access <span class="opt muted">(optional)</span></h3><p class="lede sub">We run onboarding in a shared Slack channel and invite the people above. Add anyone else who should be in it, and pick who needs access to the OpenBorder portal. For example, your 3PL or warehouse manager (Operations access), a developer if you’ll connect through our API, or your marketing lead.</p>
  ${warn ? '<div class="note warn"><span class="ic">⚠️</span><div>You’re using OpenBorder’s UPS for the first mile. Add your 3PL or warehouse manager here with <b>Operations</b> portal access, so we can invite them to print labels and book pickups.</div></div>' : ""}
  ${S.contacts.map((r, i) => {
    const bad = r.email && !isEmail(r.email.trim());
    return `<div class="box person"><div class="grid">
   <div class="f"><label for="ct_n${i}">Name</label><input id="ct_n${i}" data-ct="${i}" data-k="name" maxlength="300" value="${esc(r.name)}"></div>
   <div class="f"><label for="ct_e${i}">Email</label><input id="ct_e${i}" type="email" data-ct="${i}" data-k="email" maxlength="254" value="${esc(r.email)}"><span class="hint err" data-err="ct_e${i}" ${bad ? "" : "hidden"}>Enter a valid email address, like name@company.com.</span></div>
   <div class="f"><label for="ct_p${i}">Phone <span class="opt">(optional)</span></label><input id="ct_p${i}" type="tel" data-ct="${i}" data-k="phone" maxlength="60" value="${esc(r.phone)}"></div>
   <div class="f"><label for="ct_r${i}">Role</label><select id="ct_r${i}" data-ct="${i}" data-k="role"><option value="">Select role</option>${ro(r.role)}</select></div>
   <div class="f full"><label for="ct_a${i}">OpenBorder portal access</label><select id="ct_a${i}" data-ct="${i}" data-k="access">${ac(r.access)}</select></div></div>
   <button type="button" class="btn-text" data-delct="${i}">Remove ${esc(r.name || "this person")}</button></div>`;
  }).join("")}
  ${S.contacts.length < LIMITS.contacts ? '<button type="button" class="btn sec sm" id="addct">Add person</button>' : ""}
  <p class="muted small">Portal users created during onboarding are removed if no first order arrives within 60 days of install.</p>`;
};

TOP.channel = () => {
  const c = S.data.channel || "";
  const card = (v, t, s) => `<button type="button" data-chan="${v}" aria-pressed="${c === v}"><strong>${t}</strong><span>${s}</span></button>`;
  let h = `<h3 class="section-title">How does your store connect?</h3><div class="chan chan3" role="group" aria-label="Store connection">
   ${card("shopify", "Shopify", "Use OpenBorder in your Shopify checkout")}${card("bigcommerce", "BigCommerce", "Use OpenBorder in your BigCommerce checkout")}${card("direct_api", "Custom site or API", "Your developer connects your site to OpenBorder’s API for landed cost and orders")}</div>`;
  if (c === "shopify") h += '<div class="note"><span class="ic">ℹ️</span><div>After you submit, you’ll install the OpenBorder app. Nothing changes in your Shopify markets, catalogs or shipping until you go live.</div></div>';
  if (c === "bigcommerce") h += '<div class="note"><span class="ic">ℹ️</span><div>After you submit, your onboarding team sends the steps to connect your BigCommerce store. Nothing changes at your checkout until you go live.</div></div>';
  if (c === "direct_api") h += `<div class="note"><span class="ic">ℹ️</span><div>No app to install. Your developer gets API keys from your onboarding team.${S.contacts.some((x) => x.role === "Developer") ? "" : " Add a <b>Developer</b> on the Who we’ll work with step so we know who to send them to."}</div></div>`;
  return h;
};

P.markets = (d) => {
  let h = "";
  if (d.live_intl === "Yes") h += `<h3 class="section-title">Where you sell today</h3><p class="lede sub">We won’t change your current ${shop(d) ? "Shopify markets, catalogs or shipping" : "setup"} in these countries until you go live.</p>${msHTML("existing", "Search and add countries")}`;
  h += `<h3 class="section-title">Where you want to launch with OpenBorder</h3>${msHTML("launch", "Search and add launch markets")}`;
  const ti = S.markets.filter(isTaxInclusive);
  if (ti.length && shop(d)) h += `<div class="note warn"><span class="ic">⏸️</span><div><b>${esc(ti.map(countryName).join(", "))}</b> will be tax-inclusive. Prices there include tax at checkout. We set that up in your Shopify markets only when you go live. <span class="tag hold">Held</span></div></div>`;
  h += `<h3 class="section-title">Test order</h3><div class="grid"><div class="f"><label for="fld_test_market">Which country should we test first?</label>
   <select id="fld_test_market" data-f="test_market" data-rr="1" ${S.markets.length ? "" : "disabled"}><option value="">${S.markets.length ? "Select" : "Pick launch markets first"}</option>${S.markets.map((c) => `<option value="${c}" ${d.test_market === c ? "selected" : ""}>${flag(c)} ${esc(countryName(c))}</option>`).join("")}</select>
   <span class="hint">We switch this market on first for a test order. Your other markets go live after it passes.</span></div></div>`;
  h += `<h3 class="section-title">What your customers pay at checkout</h3><div class="grid">${CHECKOUT.filter((f) => shownIn(f, d)).map((f) => fieldHTML(f, d)).join("")}</div>`;
  const cp = d.customer_pays || [];
  if (cp.length && !cp.includes("Duties")) h += '<div class="note warn"><span class="ic">⚠️</span><div>You’ll cover duties on these orders, since customers won’t be charged for them at checkout.</div></div>';
  return h;
};

P.routing = (d) => {
  if (!S.markets.length) return `<div class="note warn"><span class="ic">⚠️</span><div>Pick launch markets on the <button type="button" class="linkbtn" data-go="${stepIndex("markets")}">Markets step</button> first. Then choose which location ships to each one.</div></div>`;
  const mode = S.routing.mode;
  let h = `<div class="box flush-top"><h4>${esc(primaryName(d))} <span class="muted normal">· ${esc([d.fc_city, countryName(d.fc_country)].filter(Boolean).join(", ") || "address on the Fulfillment step")}</span></h4>
   <div class="seg spaced"><button type="button" data-route="rest" aria-pressed="${mode === "rest"}">All my launch markets</button><button type="button" data-route="specific" aria-pressed="${mode === "specific"}">Specific markets</button></div>
   ${mode === "specific" ? msHTML("route", "Search launch markets") : ""}</div>`;
  h += S.locs.map((l, i) => `<div class="box"><h4>${esc(l.name)} <span class="muted normal">· ${esc([l.city, countryName(l.country)].filter(Boolean).join(", "))}</span></h4>
   <p>Fulfills: ${l.markets.length ? esc(l.markets.map(countryName).join(", ")) : '<span class="missing">no markets yet</span>'}${l.wms ? ` · ${esc(l.wms)}` : ""}</p>
   <div class="row-actions"><button type="button" class="btn sec sm" data-editloc="${i}">Edit</button><button type="button" class="btn sec sm" data-delloc="${i}">Remove</button></div></div>`).join("");
  if (S.locs.length < LIMITS.locations - 1) h += '<button type="button" class="btn sec sm" id="addloc">Add another location</button>';
  h += `<div class="tbl spaced"><table><thead><tr><th>Market</th><th>Fulfilled by</th><th>WMS</th></tr></thead><tbody>${S.markets.map((c) => {
    const r = routeOf(c, d);
    return `<tr><td>${flag(c)} ${esc(countryName(c))}</td>${r ? `<td>${esc(r.name)}</td><td>${r.wms ? esc(r.wms) : '<span class="missing">Not set</span>'}</td>` : '<td colspan="2"><span class="missing">No location assigned</span></td>'}</tr>`;
  }).join("")}</tbody></table></div>`;
  return h;
};

function locModal(i) {
  const l = i == null ? { name: "", address1: "", city: "", state: "", postal: "", country: "", markets: [], wms: "" } : S.locs[i];
  modalSel = [...l.markets];
  modalIdx = i == null ? -1 : i;
  modal({
    html: `<h3>${i == null ? "Add another location" : "Edit location"}</h3><div class="grid">
     <div class="f full"><label for="ml_name">3PL or warehouse name</label><input id="ml_name" maxlength="300" value="${esc(l.name)}"></div>
     <div class="f full"><label for="ml_a1">Street address</label><input id="ml_a1" maxlength="300" value="${esc(l.address1)}"></div>
     <div class="f"><label for="ml_city">City</label><input id="ml_city" maxlength="300" value="${esc(l.city)}"></div>
     <div class="f"><label for="ml_state">Region / state</label><input id="ml_state" maxlength="300" value="${esc(l.state)}"></div>
     <div class="f"><label for="ml_postal">Postal code</label><input id="ml_postal" maxlength="40" value="${esc(l.postal)}"></div>
     <div class="f"><label for="ml_country">Country</label><select id="ml_country"><option value="">Select</option>${countryOptions(l.country)}</select></div>
     <div class="f"><label for="ml_wms">WMS</label><select id="ml_wms"><option value="">Select</option>${WMS_OPTIONS.map((o) => `<option ${o === l.wms ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></div>
     <div class="f full"><label>Markets this location fulfills</label>${msHTML("loc", "Search launch markets")}<span class="hint">Only launch markets are listed. Ones already routed elsewhere can’t be picked.</span></div></div>
     <p class="hint err" id="ml_err" hidden></p>`,
    saveLabel: i == null ? "Add location" : "Save",
    onSave: (m) => {
      const n = m.querySelector("#ml_name").value.trim();
      const err = (t) => { const e = m.querySelector("#ml_err"); e.textContent = t; e.hidden = false; return false; };
      if (!n) { m.querySelector("#ml_name").focus(); return err("Give this location a name."); }
      if (!modalSel.length) return err("Pick at least one market.");
      const taken = modalSel.filter((c) => ownerName(c, modalIdx));
      if (taken.length) return err(`${taken.map(countryName).join(", ")} already ships from another location.`);
      const o = { name: n, address1: m.querySelector("#ml_a1").value, city: m.querySelector("#ml_city").value, state: m.querySelector("#ml_state").value, postal: m.querySelector("#ml_postal").value, country: m.querySelector("#ml_country").value, wms: m.querySelector("#ml_wms").value, markets: [...modalSel] };
      if (i == null) S.locs.push(o); else S.locs[i] = o;
      return true;
    },
  });
}

/* ---------- shipping zones ---------- */
const CARTS = Object.entries(ORDER_TYPES);
const zoneSummary = (z) => (z.mode === "custom" ? `Own rates · ${z.ownRates.length} rate${z.ownRates.length === 1 ? "" : "s"}` : !z.adjOn ? "OpenBorder rates" : z.byType ? "OpenBorder · by order type" : `OpenBorder ${z.adjType === "Decrease" ? "−" : "+"}${z.adjValue || 0}%`);
const curZone = () => S.zones[S.zoneIdx] || S.zones[0];
function example(a) {
  if (!numOk(a.value, 0, a.type === "Decrease" ? 100 : 1000)) return "";
  const r = Math.max(0, 20 * (1 + ((a.type === "Decrease" ? -1 : 1) * Number(a.value)) / 100));
  return `A $20.00 OpenBorder rate becomes $${r.toFixed(2)}.`;
}
function condRow(ri, ci, c) {
  const k = `${ri}:${ci}`;
  let body;
  if (c.type === "Order type") body = `<label class="muted small" for="zc_${k}">Order type is</label><select id="zc_${k}" data-zc="${k}:value">${CARTS.map(([v, l]) => `<option value="${v}" ${c.value === v ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  else if (c.type === "Product collection") body = `<label class="muted small" for="zc_${k}">Cart contains products in</label><select id="zc_${k}" data-zc="${k}:value"><option value="">${S.collections.length ? "Select collection" : "Create a collection below first"}</option>${S.collections.map((x) => `<option value="${esc(x.id)}" ${c.value === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>`;
  else {
    const val = c.type === "Order value", units = val ? CURRENCIES : WEIGHT_UNITS;
    body = `<label class="muted small">${val ? "Order value threshold" : "Weight threshold"}</label><div class="cond3"><select data-zc="${k}:comparison" aria-label="Comparison">${COMPARISONS.map((o) => `<option ${c.comparison === o ? "selected" : ""}>${o}</option>`).join("")}</select><input type="number" min="0" step="any" data-zc="${k}:value" value="${esc(c.value)}" aria-label="Threshold"><select data-zc="${k}:unit" aria-label="Unit">${units.map((o) => `<option ${c.unit === o ? "selected" : ""}>${o}</option>`).join("")}</select></div>`;
  }
  return `<div class="z2-cond"><button type="button" class="linkbtn right" data-zdelcond="${k}">Remove</button><div class="f gap-b"><label for="zct_${k}">Condition type</label><select id="zct_${k}" data-zc="${k}:type">${CONDITION_TYPES.map((o) => `<option ${c.type === o ? "selected" : ""}>${o}</option>`).join("")}</select></div><div class="f">${body}</div></div>`;
}
function rateCard(z, r, ri) {
  return `<div class="z2-rate"><div class="rate-head"><strong>Rate ${ri + 1}</strong>${z.ownRates.length > 1 ? `<button type="button" class="linkbtn" data-zdelrate="${ri}">Remove rate</button>` : ""}</div>
   <div class="z2-grid3"><div class="f"><label for="zrn${ri}">Name <span class="opt">(optional)</span></label><input id="zrn${ri}" data-zr="${ri}:name" maxlength="300" value="${esc(r.name)}" placeholder="${esc(z.name || "Zone rate name")}"></div>
   <div class="f"><label for="zra${ri}">Amount</label><input id="zra${ri}" type="number" min="0" step="0.01" data-zr="${ri}:amount" value="${esc(r.amount)}" placeholder="0.00 for free"></div>
   <div class="f"><label for="zrc${ri}">Currency</label><select id="zrc${ri}" data-zr="${ri}:currency">${CURRENCIES.map((c) => `<option ${r.currency === c ? "selected" : ""}>${c}</option>`).join("")}</select></div></div>
   <h5>Conditions <span class="opt muted">(optional)</span></h5>${r.conditions.map((c, ci) => condRow(ri, ci, c)).join("") || '<p class="muted small">No conditions: this rate applies to every order in the zone.</p>'}
   ${r.conditions.length < LIMITS.conditions ? `<button type="button" class="btn sec sm" data-zaddcond="${ri}">+ Add condition</button>` : ""}</div>`;
}
// attr is "za" (one adjustment for all orders) or "zt" (per order type, keyed "one_time:value").
function adjInputs(attr, key, a, label) {
  const id = `${attr}_${key || "all"}`;
  return `<div class="f"><label for="${id}v">${label ? `${esc(label)} value` : "Value"}</label><div class="minmax"><input id="${id}v" type="number" min="0" max="${a.type === "Decrease" ? 100 : 1000}" step="any" data-${attr}="${key ? `${key}:` : ""}value" value="${esc(a.value)}"><span class="muted">%</span></div></div>
   <div class="f"><label for="${id}t">Adjustment type</label><select id="${id}t" data-${attr}="${key ? `${key}:` : ""}type">${ADJUSTMENT_TYPES.map((o) => `<option ${a.type === o ? "selected" : ""}>${o}</option>`).join("")}</select></div>`;
}
P.shipping = (d) => {
  const z = curZone();
  let h = "";
  if (shop(d)) h += `<div class="note warn"><span class="ic">⏸️</span><div><b>Nothing changes in Shopify until go-live.</b> Zones and rates are staged and switched on at launch${S.existing.length && d.live_intl === "Yes" ? `, and your current setup in ${esc(S.existing.map(countryName).join(", "))} stays as it is` : ""}. <span class="tag hold">Held</span></div></div>`;
  if (d.channel === "direct_api") h += '<div class="note"><span class="ic">ℹ️</span><div>Your developer gets these rates back from our landed cost API.</div></div>';
  if (!S.markets.length) return h + `<div class="note warn"><span class="ic">⚠️</span><div>Pick launch markets on the <button type="button" class="linkbtn" data-go="${stepIndex("markets")}">Markets step</button> first.</div></div>`;
  if (shippingNotice) h += `<div class="note warn" role="status"><span class="ic">⚠️</span><div>${esc(shippingNotice)}</div></div>`;
  h += `<div class="box flush-top"><div class="zones-head"><div><h4>Shipping zones</h4><p>Each zone covers a group of countries with their own rate. Add zones to charge different rates by region.</p></div>${S.zones.length < LIMITS.zones ? '<button type="button" class="btn sec sm" id="z2add">+ Add zone</button>' : ""}</div>
   <div class="z2-pills">${S.zones.map((x, i) => `<div class="z2-tab"><button type="button" class="z2-pill" data-zsel="${i}" aria-pressed="${i === S.zoneIdx}"><strong>${esc(x.name || `Zone ${i + 1}`)}</strong><small>${x.countries.length} ${x.countries.length === 1 ? "country" : "countries"} · ${esc(zoneSummary(x))}</small></button>${S.zones.length > 1 ? `<button type="button" class="z2-x" data-zdel="${i}" aria-label="Remove zone ${esc(x.name || i + 1)}">×</button>` : ""}</div>`).join("")}</div></div>`;
  const zoneOfC = (c) => S.zones.find((y) => y.countries.includes(c));
  const unassigned = S.markets.filter((c) => !zoneOfC(c));
  const addable = S.markets.filter((c) => !z.countries.includes(c));
  h += `<div class="box"><div class="grid"><div class="f"><label for="zname">What would you like to call this rate?</label><input id="zname" data-zf="name" maxlength="300" value="${esc(z.name)}"><span class="hint">Shown at checkout for every rate in this zone, unless a rate has its own name</span></div></div>
   <div class="f spaced"><label${S.zones.length > 1 ? ' for="zaddc"' : ""}>Countries in this zone</label>`;
  if (S.zones.length === 1) h += `<p class="hint">All ${S.markets.length} launch ${S.markets.length === 1 ? "market uses" : "markets use"} this zone. Add another zone to charge different rates by region.</p>`;
  else h += `<select id="zaddc"><option value="">${addable.length ? "Add a country…" : "Every launch market is in this zone"}</option>${unassigned.length > 1 ? `<option value="__all">Add all unassigned (${unassigned.length} countries)</option>` : ""}${addable.map((c) => { const o = zoneOfC(c); return `<option value="${c}">${flag(c)} ${esc(countryName(c))}${o ? ` (move from ${esc(o.name || "another zone")})` : ""}</option>`; }).join("")}</select>`;
  h += `<div class="z2-chips">${z.countries.map((c) => `<span class="ms-chip">${flag(c)} ${esc(countryName(c))}${S.zones.length > 1 ? `<button type="button" data-zcdel="${c}" aria-label="Remove ${esc(countryName(c))}">×</button>` : ""}</span>`).join("")}</div>
   ${unassigned.length ? `<div class="note warn"><span class="ic">⚠️</span><div><b>${unassigned.length} launch ${unassigned.length === 1 ? "market needs" : "markets need"} a shipping zone:</b> ${esc(unassigned.map(countryName).join(", "))}. Every market needs a rate before go-live.</div></div>` : ""}</div>
   <hr class="z2-hr"><h4>Shipping rate</h4><p>Customers see the configured rates as shipping options.</p>
   <div class="f"><label>How would you like to calculate rates?</label><div class="seg"><button type="button" data-zmode="openborder" aria-pressed="${z.mode === "openborder"}">Use OpenBorder shipping rates</button><button type="button" data-zmode="custom" aria-pressed="${z.mode === "custom"}">Customize your own shipping rates</button></div></div>`;
  if (z.mode === "openborder") {
    h += `<div class="z2-inner"><p>OpenBorder’s standard weight-based shipping rates. All rates include taxes and duties at checkout, so customers aren’t charged on delivery. Your onboarding team shares the full rate card on your kickoff call.</p>
     <div class="z2-tog"><div><strong>Price adjustment</strong> <span class="opt muted">(optional)</span><small>Add a markup to increase rates, or reduce them</small></div><label class="sw2"><input type="checkbox" data-zchk="adjOn" ${z.adjOn ? "checked" : ""} aria-label="Price adjustment"><span></span></label></div>`;
    if (z.adjOn) {
      h += `<div class="z2-tog"><div><strong>Different adjustment by order type</strong><small>Set one-time purchase, subscription and mixed cart separately</small></div><label class="sw2"><input type="checkbox" data-zchk="byType" ${z.byType ? "checked" : ""} aria-label="By order type"><span></span></label></div>`;
      if (!z.byType) h += `<div class="grid spaced">${adjInputs("za", "", { type: z.adjType, value: z.adjValue })}</div><p class="hint">${esc(example({ type: z.adjType, value: z.adjValue }))}</p>`;
      else h += CARTS.map(([k, l]) => `<h5>${l}</h5><div class="grid">${adjInputs("zt", k, z.typeAdj[k], l)}</div><p class="hint">${esc(example(z.typeAdj[k]))}</p>`).join("");
    }
    h += `<div class="z2-tog"><div><strong>Rates for product collections</strong> <span class="opt muted">(optional)</span><small>Override the rate when the cart has products from a collection</small></div><label class="sw2"><input type="checkbox" data-zchk="collOn" ${z.collOn ? "checked" : ""} aria-label="Collection rates"><span></span></label></div>`;
    if (z.collOn) {
      h += `<div class="tbl spaced"><table><thead><tr><th>Collection</th><th>Order type</th><th>Rate</th><th>Value</th><th></th></tr></thead><tbody>${z.collRules.map((r, i) => `<tr>
       <td><select data-zcr="${i}:coll" aria-label="Collection"><option value="">Select</option>${S.collections.map((c) => `<option value="${esc(c.id)}" ${c.id === r.coll ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></td>
       <td><select data-zcr="${i}:cart" aria-label="Order type"><option value="all" ${r.cart === "all" ? "selected" : ""}>All order types</option>${CARTS.map(([v, l]) => `<option value="${v}" ${r.cart === v ? "selected" : ""}>${l}</option>`).join("")}</select></td>
       <td><select data-zcr="${i}:action" aria-label="Rate">${COLLECTION_ACTIONS.map((o) => `<option ${r.action === o ? "selected" : ""}>${o}</option>`).join("")}</select></td>
       <td>${r.action === "Free shipping" ? '<span class="muted">n/a</span>' : `<div class="minmax">${r.action === "Flat rate" ? '<span class="muted">$</span>' : ""}<input type="number" min="0" ${r.action === "Decrease" ? 'max="100"' : ""} step="any" data-zcr="${i}:value" value="${esc(r.value)}" aria-label="Value">${r.action === "Flat rate" ? "" : '<span class="muted">%</span>'}</div>`}</td>
       <td><button type="button" class="btn sec sm" data-zdelcr="${i}" aria-label="Remove collection rate">×</button></td></tr>`).join("") || '<tr><td colspan="5" class="muted">No collection rates yet</td></tr>'}</tbody></table></div>
       <button type="button" class="btn sec sm" id="z2addcr" ${S.collections.length ? "" : "disabled"}>+ Add collection rate</button>${S.collections.length ? "" : ' <span class="muted">Create a collection below first.</span>'}`;
    }
    h += "</div>";
  } else {
    h += z.ownRates.map((r, ri) => rateCard(z, r, ri)).join("") + (z.ownRates.length < LIMITS.rates ? '<button type="button" class="btn sec" id="z2addrate">+ Add another rate</button>' : "");
  }
  const issues = zoneIssues(z).filter((x) => !x.startsWith("Add at least one country") || S.zones.length > 1);
  if (issues.length) h += `<div class="note warn"><span class="ic">⚠️</span><div>${issues.map(esc).join("<br>")}</div></div>`;
  h += "</div>";
  h += `<h3 class="section-title">Product collections</h3><p class="lede sub">Group products that need their own rate by their SKUs, then use the collection in a rate condition or a collection rate.</p>`;
  h += S.collections.map((c) => `<div class="coll"><div><strong>${esc(c.name)}</strong> <span class="muted">· ${c.skus.length} SKU${c.skus.length === 1 ? "" : "s"}</span><div class="prods">${c.skus.slice(0, 12).map((s) => `<span>${esc(s)}</span>`).join("")}${c.skus.length > 12 ? `<span>+${c.skus.length - 12} more</span>` : ""}</div></div><div class="row-actions"><button type="button" class="btn sec sm" data-editcoll="${esc(c.id)}">Edit</button><button type="button" class="btn sec sm" data-delcoll="${esc(c.id)}">Remove</button></div></div>`).join("");
  if (S.collections.length < LIMITS.collections) h += '<button type="button" class="btn sec" id="addcoll">New collection</button>';
  return h;
};

let shippingNotice = "";
function deleteCollection(id) {
  const c = S.collections.find((x) => x.id === id);
  if (!c) return;
  const zn = (z, i) => z.name || `Zone ${i + 1}`;
  const rates = [], rules = [];
  S.zones.forEach((z, zi) => {
    z.ownRates.forEach((r, ri) => { if (r.conditions.some((x) => x.type === "Product collection" && x.value === id)) rates.push(`rate ${ri + 1} in ${zn(z, zi)}`); });
    if (z.collRules.some((r) => r.coll === id)) rules.push(zn(z, zi));
  });
  S.collections = S.collections.filter((x) => x.id !== id);
  const parts = [`Removed the “${c.name}” collection.`];
  if (rates.length) parts.push(`It was a condition on ${rates.join(", ")}. Pick another collection for ${rates.length === 1 ? "that rate" : "those rates"}, or remove the condition so the rate applies to every order.`);
  if (rules.length) parts.push(`Its collection rates in ${rules.join(", ")} were removed.`);
  shippingNotice = parts.join(" ");
  save();
  render();
}

function collModal(c) {
  modal({
    html: `<h3>${c ? "Edit collection" : "New collection"}</h3><div class="f"><label for="cl_name">Collection name</label><input id="cl_name" maxlength="300" value="${esc(c ? c.name : "")}" placeholder="e.g. Heavy tubs"></div>
     <div class="f spaced"><label for="cl_skus">SKUs in this collection</label><textarea id="cl_skus" rows="6" placeholder="One SKU per line">${esc(c ? c.skus.join("\n") : "")}</textarea><span class="hint">Use the SKUs exactly as they appear in your store.</span></div>
     <p class="hint err" id="cl_err" hidden></p>`,
    saveLabel: c ? "Save" : "Create collection",
    onSave: (m) => {
      const n = m.querySelector("#cl_name").value.trim(), skus = [...new Set(lines(m.querySelector("#cl_skus").value))];
      const err = (t) => { const e = m.querySelector("#cl_err"); e.textContent = t; e.hidden = false; return false; };
      if (!n) { m.querySelector("#cl_name").focus(); return err("Give the collection a name."); }
      if (S.collections.some((x) => x !== c && x.name.toLowerCase() === n.toLowerCase())) return err("You already have a collection with that name.");
      if (!skus.length) return err("Add at least one SKU.");
      if (skus.length > LIMITS.skus || skus.some((s) => s.length > LIMITS.sku)) return err(`Use up to ${LIMITS.skus} SKUs of up to ${LIMITS.sku} characters each.`);
      if (c) { c.name = n; c.skus = skus; } else S.collections.push({ id: uid(), name: n, skus });
      return true;
    },
  });
}

/* ---------- review ---------- */
function nextSteps(V) {
  const d = V.data, tm = d.test_market ? countryName(d.test_market) : "your first market", n = S.markets.length;
  const ops = S.contacts.filter((c) => isEmail(c.email) && c.access !== PORTAL_ACCESS[0]).map((c) => c.name || c.email);
  const wmsName = d.wms === "Other" ? d.wms_other || "your WMS" : d.wms;
  const st = [{ t: "Share your details", who: "You", d: "Your answers go to your onboarding team." },
    { t: "Watch for your kickoff call email", who: "OpenBorder", d: "Your onboarding team emails you to book your kickoff call, and invites the people you added to a shared Slack channel." }];
  if (shop(d)) st.push({ t: "Approve our Shopify collaborator request", who: "You", d: d.shopify_collab_code_unsure === "Yes" ? "We’ll find your collaborator code together on the kickoff call, then you approve the request with full access." : "Look for it in your Shopify admin and approve it with full access." });
  const tp = d.fc_operator === "3pl" ? d.threepl_name || "your 3PL" : d.fc_operator === "openborder_fc" ? "" : "your warehouse";
  st.push({ t: "We verify your business", who: "OpenBorder", d: `We verify your DUNS number${tp ? ` and confirm ${tp} is TSA verified` : ""}.` });
  st.push({ t: "Product compliance review", who: "OpenBorder", d: "We classify your products and confirm them with our carriers before your first order ships." });
  if (d.channel === "direct_api") st.push({ t: "Connect your site to our API", who: "You", d: d.api_sandbox === "Yes" ? "Your developer gets test keys first, then live keys before launch." : "Your developer gets API keys and connects your site." });
  else if (d.channel === "bigcommerce") st.push({ t: "Connect your BigCommerce store", who: "Together", d: "We send the connection steps. Your onboarding team can set up markets and shipping with you on a 15-minute call, or do it for you." });
  else st.push({ t: "Install the OpenBorder app on Shopify", who: "You", d: "We’ll send the install link. Your onboarding team can set up markets and shipping with you on a 15-minute call, or do it for you." });
  const is3pl = d.fc_operator === "3pl", tpn = d.threepl_name || "your 3PL";
  if (d.wms && d.wms !== "Other") st.push({ t: `Connect ${wmsName} to OpenBorder`, who: is3pl ? "Your 3PL" : "You", d: is3pl ? `We send API keys to ${tpn}, and they connect ${wmsName} to OpenBorder. We check it together with a sample label.` : `We send you API keys to connect ${wmsName} to OpenBorder, then check it together with a sample label.` });
  else st.push({ t: "Learn to print labels in the OpenBorder portal", who: "You", d: `We’re not integrated with ${wmsName || "your WMS"} yet, so we send a short guide to printing labels in the portal, plus a walkthrough if you want one.` });
  if (usesObUps(d)) st.push({ t: "Book first-mile pickups with OpenBorder’s UPS", who: "You", d: `We email a step-by-step guide and invite ${ops.length ? ops.join(", ") : "your 3PL or warehouse manager"} to the OpenBorder portal to book pickups of your consolidated boxes.` });
  else if (d.consol_carrier) st.push({ t: "Ship consolidated boxes to our consolidation center", who: "You", d: `We send you the consolidation center address and packing guide for ${d.consol_carrier_name || "your carrier"}.` });
  st.push({ t: `Place a test order in ${tm}`, who: "Together", d: "We switch this market on first and check the order end to end." });
  st.push({ t: "Go live", who: "OpenBorder", d: `We switch on ${n ? `${n} market${n === 1 ? "" : "s"}` : "your markets"} and you start selling.` });
  if (d.subs_intl_now === "Yes") st.push({ t: "Trigger a rate request for your subscriptions", who: "You", d: "Once you’re live, trigger a rate request to our carrier app so tax and duties are collected on the next subscription renewal." });
  return st;
}
function trackerHTML(V, done) {
  return `<ol class="trk">${nextSteps(V).map((x, i) => {
    const state = !done ? "todo" : i === 0 ? "done" : i === 1 ? "now" : "todo";
    return `<li class="${state}"><span class="trk-dot">${state === "done" ? "✓" : i + 1}</span><div><strong>${esc(x.t)}</strong> <span class="tag ${x.who === "You" || x.who === "Your 3PL" ? "tam" : x.who === "OpenBorder" ? "auto" : "later"}">${esc(x.who)}</span>${state === "now" ? ' <span class="tag hold">In progress</span>' : ""}<small>${esc(x.d)}</small></div></li>`;
  }).join("")}</ol>`;
}
P.review = (d, V) => {
  const missing = STEPS.slice(0, -1).filter((s) => !stepDone(s.id, V));
  const who = (n, e) => [n, e ? `<${e}>` : ""].filter(Boolean).join(" ");
  const cfs = F.confirm.filter((f) => shownIn(f, d));
  const forms = filesToSend(V);
  let h = "";
  if (S.subm.state === "error") h += `<div class="note warn" role="alert"><span class="ic">⚠️</span><div>${esc(S.subm.msg)}</div></div>`;
  if (missing.length) h += `<div class="note warn"><span class="ic">⚠️</span><div><b>Still to finish:</b> ${missing.map((s) => `<button type="button" class="linkbtn" data-go="${stepIndex(s.id)}">${esc(s.t)}</button>`).join(", ")}.</div></div>`;
  else {
    const { errors } = validatePayload(buildPayload(V));
    if (errors.length) h += `<div class="note warn"><span class="ic">⚠️</span><div><b>A few answers need another look:</b><br>${errors.slice(0, 6).map(esc).join("<br>")}</div></div>`;
  }
  if (!accessCode()) h += '<div class="note warn"><span class="ic">⚠️</span><div>This page was opened without the personal link from your OpenBorder email, so it can’t be submitted yet. Open that link again; your answers stay saved on this device.</div></div>';
  const OPTIONAL = true;
  const rows = [
    ["Brand", d.company_name], ["Legal name", d.legal_name], ["Product category", d.product_category === "Other" ? d.what_you_sell || "Other" : d.product_category],
    ["Store", shop(d) ? [d.shopify_store, d.shopify_plan ? `${d.shopify_plan} plan` : ""].filter(Boolean).join(" · ") : d.channel === "bigcommerce" ? `BigCommerce: ${d.bc_store || ""}` : d.channel === "direct_api" ? "Custom site or API" : ""],
    ["Main contact", who(d.pc_name, d.pc_email)],
    ["Fulfillment contact", d.ful_same === "Yes" ? "Same as main contact" : who(d.fc_contact_name, d.fc_contact_email)],
    ["Billing contact", d.bill_same === "Yes" ? "Same as main contact" : who(d.billing_name, d.billing_email)],
    ["Also invite", S.contacts.filter((c) => c.name).map((c) => `${c.name} (${c.role || "no role"})`).join(", "), OPTIONAL],
    ["Ships from", [primaryName(d), d.fc_city, countryName(d.fc_country)].filter(Boolean).join(", ")],
    ["WMS", d.wms === "Other" ? `${d.wms_other || "Other"} (not integrated, OpenBorder portal)` : d.wms],
    ["Sell today in", V.existing.map(countryName).join(", ") || (d.live_intl === "No" ? "Not selling internationally yet" : "")],
    ["Current provider", d.current_provider === "Other" ? d.current_provider_other : d.current_provider, d.live_intl !== "Yes"],
    ["Must switch by", d.switch_deadline ? d.switch_deadline + (d.switch_reason ? ` (${d.switch_reason})` : "") : "", OPTIONAL],
    ["Launch with OpenBorder", S.markets.map(countryName).join(", ")], ["Test first in", countryName(d.test_market)],
    ["Customers pay", (d.customer_pays || []).join(", ")], ["5% deferment fee", own(DEFERMENT, d.dt_fee)],
    ["Shipping zones", S.zones.map((z) => `${z.name || "Unnamed"} (${z.countries.length})`).join(", ")],
    ["Made in", isCountryCode(d.made_in) ? countryName(d.made_in) : d.made_in], ["Products contain", (d.contains || []).join(", ")], ["Wholesale abroad", d.wholesale],
    ["Tax ID", d.tax_id_unsure === "Yes" ? "Not sure yet" : d.tax_id],
    ["Tax form", forms.length ? forms.map((f) => `${TAX_FORMS[f.field]}: ${f.filename}`).join(", ") : "Sending later"],
    ["Invoice currency", d.invoice_currency === "Other" ? d.invoice_currency_other : d.invoice_currency],
    ["Acknowledged", `${cfs.filter((f) => d[f.id] === "Yes").length} of ${cfs.length}`],
  ];
  h += `<div class="review"><dl>${rows.filter(([, v, opt]) => v || !opt).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v ? esc(v) : '<span class="missing">Not provided</span>'}</dd>`).join("")}</dl></div>`;
  h += '<p class="spaced"><button type="button" class="btn-text" id="download">Download a copy of my answers (JSON)</button></p>';
  h += `<h3 class="section-title">What happens next</h3>${trackerHTML(V, false)}`;
  return h;
};

/* ---------- submit ---------- */
function canSubmit(V) {
  return STEPS.slice(0, -1).every((s) => stepDone(s.id, V)) && !validatePayload(buildPayload(V)).errors.length && !!accessCode();
}
async function submitOnboarding() {
  const V = visibleAnswers();
  if (S.subm.state === "sending" || !canSubmit(V)) return;
  const body = { payload: buildPayload(V), files: filesToSend(V), website2: document.getElementById("website2")?.value || "" };
  S.subm = { state: "sending" };
  render();
  try {
    const res = await fetch(SUBMIT_URL, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-Onboarding-Code": accessCode() },
      body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
    S.subm = { state: "sent" };
    S.launched = true;
    save();
    render();
    window.scrollTo({ top: 0 });
  } catch (err) {
    S.subm = { state: "error", msg: `We couldn’t send your answers: ${err.message || "network error"}. Your answers are saved in this browser, so you can try again.` };
    save();
    render();
  }
}
function downloadAnswers() {
  const { payload } = validatePayload(buildPayload(), { taxForms: filesToSend(visibleAnswers()).map((f) => ({ field: f.field, form: TAX_FORMS[f.field], filename: f.filename })) });
  delete payload.bot_tasks;
  delete payload.intake_prefill;
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${(S.data.company_name || "onboarding").replace(/[^\w.-]+/g, "-").slice(0, 60)}-onboarding-answers.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- render ---------- */
function renderMain() {
  pendingRender = false;
  const el = document.getElementById("main");
  const active = document.activeElement?.id;
  const V = visibleAnswers(), d = V.data;
  if (S.launched) {
    el.innerHTML = `<div class="panel done"><p class="kicker">All sent</p><h1>Thanks${d.company_name ? `, ${esc(d.company_name)}` : ""}. We’ve got everything.</h1><p class="lede">Your onboarding team has your details. Here’s where you are and what’s next. We’ll email you at each step. Questions? Reply to any of our emails.</p>
      <h3 class="section-title">Your onboarding</h3>${trackerHTML(V, true)}
      <div class="row-actions spaced"><button type="button" class="btn sec" id="download">Download a copy of my answers</button><button type="button" class="btn sec" id="unlaunch">Edit my answers</button></div></div>`;
  } else if (!S.started) {
    const tick = '<span class="k" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="#0b0f0f" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg></span>';
    el.innerHTML = `<div class="panel welcome"><p class="kicker">Brand onboarding</p><h1>Let’s get <span class="brandword">${esc(d.company_name || "your brand")}</span> ready to sell worldwide.</h1>
    <p class="lede">It takes about 20 minutes. If a question doesn’t make sense, pick Not sure and we’ll go through it together on your kickoff call. Your answers save on this device as you go, so you can stop and come back.</p>
    <p class="kicker spaced-lg">Have these ready</p><ul class="ready">
     <li>${tick}<div><strong>Your Shopify collaborator request code</strong><span>If you’re on Shopify. A 4-digit code the store owner or an admin can see under Settings, Users, Security.</span></div></li>
     <li>${tick}<div><strong>Details for whoever packs your orders</strong><span>Their name and email, the ship-from address and the tool you print labels with.</span></div></li>
     <li>${tick}<div><strong>Your W-9, if it’s handy</strong><span>Or a W-8BEN for businesses outside the US. You can also send it later.</span></div></li></ul></div>
    <div class="actions"><span class="spacer"></span><button type="button" class="btn" id="start">Start ${ARROW}</button></div>`;
  } else {
    const s = STEPS[S.step], last = S.step === STEPS.length - 1;
    let h = `<div class="panel enter"><h1>${esc(s.t)}</h1><p class="lede">${esc(s.lede)}</p>`;
    h += (TOP[s.id] ? TOP[s.id](d, V) : "") + renderFields(F[s.id] || [], d) + (P[s.id] ? P[s.id](d, V) : "");
    const sending = S.subm.state === "sending";
    h += `</div><div class="actions">${S.step === 0 ? "<span></span>" : `<button type="button" class="btn btn-ghost" data-go="${S.step - 1}">Back</button>`}<span class="spacer"></span>${last
      ? `<button type="button" class="btn" id="launch" ${!sending && canSubmit(V) ? "" : "disabled"}>${sending ? "Submitting…" : "Submit to OpenBorder"}</button>`
      : `<button type="button" class="btn" data-go="${S.step + 1}">Next ${ARROW}</button>`}</div>`;
    el.innerHTML = h;
  }
  if (active) {
    restoringFocus = true;
    try { document.getElementById(active)?.focus({ preventScroll: true }); } finally { restoringFocus = false; }
  }
}
function render() { renderSide(); renderMain(); }

let modalOpener = null;
function modal({ html, onSave, saveLabel = "Save", cancelLabel = "Cancel" }) {
  closeModal();
  modalOpener = document.activeElement;
  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `<div class="card modal" role="dialog" aria-modal="true">${html}<div class="actions"><button type="button" class="btn sec" data-mclose="1">${esc(cancelLabel)}</button><button type="button" class="btn" data-msave="1">${esc(saveLabel)}</button></div></div>`;
  document.body.appendChild(bg);
  // A click's target is the nearest common ancestor of where the press started and ended, so a press that
  // starts inside the dialog and ends on the backdrop reports the backdrop. Only a press that both started
  // and ended on the backdrop closes the modal.
  let pressedBg = false;
  bg.addEventListener("pointerdown", (e) => { pressedBg = e.target === bg; });
  bg.addEventListener("click", (e) => {
    const onBg = e.target === bg && pressedBg;
    pressedBg = false;
    if (e.target === bg) { if (onBg) closeModal(); return; }
    if (e.target.closest("[data-mclose]")) { closeModal(); return; }
    if (e.target.closest("[data-msave]") && onSave(bg) !== false) { closeModal(); save(); render(); }
  });
  bg.addEventListener("keydown", (e) => {
    const ms = e.target.closest?.("[data-ms]");
    if (e.key === "Escape" && !(ms && !ms.querySelector(".ms-list").hidden)) closeModal();
  });
  bg.querySelector("input,select,textarea,button")?.focus();
  return bg;
}
function closeModal() {
  document.querySelector(".modal-bg")?.remove();
  if (modalOpener?.isConnected) modalOpener.focus();
  modalOpener = null;
}
const basicBlocked = () => shop(S.data) && S.data.shopify_plan === "Basic";
function basicModal() {
  modal({
    html: "<h3>Shopify Basic isn’t supported</h3><p>Shopify only allows the OpenBorder carrier app to be installed on the <b>Grow</b> plan or higher, so we can’t install it on a Basic store.</p><p>If you’re planning to upgrade, or want to talk through your options, contact your onboarding team at <a href=\"mailto:onboarding@openborder.com\">onboarding@openborder.com</a>. You can continue once your store is on Grow or higher.</p>",
    saveLabel: "Email onboarding@openborder.com", cancelLabel: "Close",
    onSave: () => { window.location.href = `mailto:onboarding@openborder.com?subject=${encodeURIComponent(`${S.data.company_name || "Our store"}: Shopify Basic plan`)}`; },
  });
}
function resetModal() {
  modal({
    html: "<h3>Start over?</h3><p>This clears every answer saved on this device. It can’t be undone.</p>",
    saveLabel: "Clear my answers",
    onSave: () => {
      S = blank();
      for (const k of Object.keys(FILES)) delete FILES[k];
      applyDefaults();
      return true;
    },
  });
}

/* ---------- files ---------- */
const MAGIC = Object.assign(Object.create(null), { pdf: [0x25, 0x50, 0x44, 0x46, 0x2d], png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], jpg: [0xff, 0xd8, 0xff], jpeg: [0xff, 0xd8, 0xff] });
async function attachFile(field, input) {
  const f = input.files[0];
  if (!f) return;
  const dot = f.name.lastIndexOf(".");
  const ext = dot > 0 ? f.name.slice(dot + 1).toLowerCase() : "";
  const fail = (t) => { input.value = ""; showError(field, t); };
  if (!Object.hasOwn(MAGIC, ext)) return fail("Use a PDF, PNG or JPG file.");
  if (!f.size) return fail("That file is empty.");
  if (f.size > FILE_MAX) return fail("That file is over 4 MB. Try a smaller scan, or send it later.");
  const others = Object.entries(FILES).filter(([k]) => k !== field).reduce((n, [, x]) => n + x.size, 0);
  if (others + f.size > FILES_TOTAL_MAX) return fail("Your files are too large to send together. Try a smaller scan, or send one later.");
  const buf = new Uint8Array(await f.arrayBuffer());
  if (!MAGIC[ext].every((b, i) => buf[i] === b)) return fail(`That doesn’t look like a real ${ext.toUpperCase()} file.`);
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  FILES[field] = { name: f.name.slice(0, 200), size: f.size, b64: btoa(bin) };
  S.lostFiles = S.lostFiles.filter((x) => x.field !== field);
  save();
  render();
}
function showError(field, t) {
  const e = document.querySelector(`[data-err="${field}"]`);
  if (e) { e.textContent = t; e.hidden = !t; }
}

/* ---------- events ---------- */
// Open lists close only after the press is released. Collapsing a list moves everything below it (in a modal,
// the Save button too), so closing it on press would make the release, and the click, land somewhere else.
let pressBox = null;
document.addEventListener("pointerdown", (e) => {
  pointerDown = true;
  pressBox = e.target.closest?.("[data-ms]") || null;
}, true);
const pointerEnd = () => {
  pointerDown = false;
  const keep = pressBox;
  pressBox = null;
  setTimeout(() => { msCloseAllExcept(keep); flushRender(); }, 0);
};
document.addEventListener("pointerup", pointerEnd, true);
document.addEventListener("pointercancel", pointerEnd, true);
function msCloseAllExcept(box) {
  document.querySelectorAll("[data-ms]").forEach((b) => { if (b !== box && b.isConnected && !b.querySelector(".ms-list").hidden) msClose(b.dataset.ms); });
}
function msActivate(el) {
  if (el.dataset.msopt) { if (el.getAttribute("aria-disabled") !== "true") msToggle(el.dataset.msopt, el.dataset.v); return; }
  const key = el.dataset.msgroup, cfg = MS[key];
  const vs = cfg.opts().filter((x) => (el.dataset.g === "*" || x.group === el.dataset.g) && !x.disabled).map((x) => x.v), cur = cfg.get();
  cfg.set(vs.every((v) => cur.includes(v)) ? cur.filter((v) => !vs.includes(v)) : [...new Set([...cur, ...vs])]);
  msRefresh(key);
}
document.addEventListener("mousedown", (e) => {
  const el = e.target.closest("[data-msopt],[data-msgroup]");
  if (el) { e.preventDefault(); msActivate(el); }
});
// Focus put back after a re-render isn't the user arriving at the field, so it doesn't reopen a list.
document.addEventListener("focusin", (e) => { if (e.target.dataset?.msq && !restoringFocus) msOpen(e.target.dataset.msq, true); });
// Keyboard: arrows move between the search box and the visible options, Enter or Space toggles the
// focused option, and Escape closes the list and returns to the search box.
document.addEventListener("keydown", (e) => {
  const box = e.target.closest?.("[data-ms]");
  if (!box) return;
  const key = box.dataset.ms, q = box.querySelector(".ms-q");
  if (e.key === "Escape") {
    q.focus();
    msClose(key);
    flushRender();
    return;
  }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    msOpen(key, true);
    const items = [...box.querySelectorAll(".ms-list button")].filter((b) => !b.hidden && !b.closest(".ms-g[hidden]"));
    const i = items.indexOf(document.activeElement);
    const n = e.key === "ArrowDown" ? Math.min(i + 1, items.length - 1) : i - 1;
    if (n < 0) q.focus(); else items[n].focus();
    return;
  }
  if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-msopt],[data-msgroup]")) {
    e.preventDefault();
    msActivate(e.target);
  }
});
document.addEventListener("focusout", (e) => {
  const k = e.target.closest?.("[data-ms]")?.dataset.ms;
  if (!k) return;
  setTimeout(() => {
    // A pointer press is handled when it's released (see pointerEnd).
    if (pointerDown) return;
    const a = document.activeElement;
    if (a?.closest?.(`[data-ms="${k}"]`)) return;
    if (!document.querySelector(`[data-ms="${k}"] .ms-list`)?.hidden) msClose(k);
    flushRender();
  }, 0);
});

const go = (n) => { S.step = n; shippingNotice = ""; save(); render(); window.scrollTo({ top: 0 }); };
document.addEventListener("click", (e) => {
  try { handleClick(e); } finally { flushRender(); }
});
function handleClick(e) {
  const t = e.target.closest("button");
  if (!t || t.closest(".modal-bg") && !t.dataset.msdel) return;
  const d = t.dataset;
  if (d.go !== undefined) {
    const target = Number(d.go), ch = stepIndex("channel");
    if (target > ch && basicBlocked()) { if (S.step !== ch) go(ch); basicModal(); return; }
    go(target);
    return;
  }
  if (d.seg) {
    S.data[d.seg] = d.v;
    save(); render();
    if (d.seg === "shopify_plan" && d.v === "Basic") basicModal();
    return;
  }
  if (d.chk) {
    const k = d.chk, cur = Array.isArray(S.data[k]) ? S.data[k] : [];
    let next = cur.includes(d.v) ? cur.filter((x) => x !== d.v) : [...cur, d.v];
    if (k === "contains" && next.includes(d.v)) next = CONTAINS_EXCLUSIVE.includes(d.v) ? [d.v] : next.filter((x) => !CONTAINS_EXCLUSIVE.includes(x));
    S.data[k] = optsOf(FIELD[k], S.data).map((o) => o.v).filter((x) => next.includes(x));
    save(); render();
    return;
  }
  if (d.fclear) { delete FILES[d.fclear]; save(); render(); return; }
  if (d.chan) { S.data.channel = d.chan; save(); render(); return; }
  if (d.msdel) {
    const cfg = MS[d.msdel];
    cfg.set(cfg.get().filter((x) => x !== d.v));
    msRefresh(d.msdel);
    if (document.querySelector(`[data-mslist="${d.msdel}"]`)?.hidden) msClose(d.msdel);
    return;
  }
  if (d.delloc) { S.locs.splice(Number(d.delloc), 1); save(); render(); return; }
  if (d.editloc) { locModal(Number(d.editloc)); return; }
  if (d.route) { S.routing.mode = d.route; save(); render(); return; }
  if (d.delct) { S.contacts.splice(Number(d.delct), 1); save(); render(); return; }
  if (d.zsel !== undefined) { S.zoneIdx = Number(d.zsel); save(); render(); return; }
  if (d.zdel !== undefined) { S.zones.splice(Number(d.zdel), 1); if (S.zoneIdx >= S.zones.length) S.zoneIdx = S.zones.length - 1; save(); render(); return; }
  const z = curZone();
  if (d.zmode) { z.mode = d.zmode; save(); render(); return; }
  if (d.zcdel) { z.countries = z.countries.filter((c) => c !== d.zcdel); save(); render(); return; }
  if (d.zdelrate !== undefined) { z.ownRates.splice(Number(d.zdelrate), 1); save(); render(); return; }
  if (d.zaddcond !== undefined) { z.ownRates[Number(d.zaddcond)].conditions.push({ id: uid(), type: "Weight based", comparison: "Greater than", value: "", unit: "g" }); save(); render(); return; }
  if (d.zdelcond) { const [a, b] = d.zdelcond.split(":").map(Number); z.ownRates[a].conditions.splice(b, 1); save(); render(); return; }
  if (d.zdelcr !== undefined) { z.collRules.splice(Number(d.zdelcr), 1); save(); render(); return; }
  if (d.editcoll) { collModal(S.collections.find((c) => c.id === d.editcoll)); return; }
  if (d.delcoll) { deleteCollection(d.delcoll); return; }
  switch (t.id) {
    case "reset": resetModal(); break;
    case "start": S.started = true; save(); render(); window.scrollTo({ top: 0 }); break;
    case "addct": S.contacts.push({ name: "", email: "", phone: "", role: "", access: PORTAL_ACCESS[0] }); save(); render(); break;
    case "addloc": locModal(null); break;
    case "z2add": S.zones.push(newZone(`Zone ${S.zones.length + 1}`)); S.zoneIdx = S.zones.length - 1; save(); render(); break;
    case "z2addrate": z.ownRates.push(newRate()); save(); render(); break;
    case "z2addcr": z.collRules.push({ id: uid(), coll: S.collections[0].id, cart: "all", action: "Free shipping", value: "" }); save(); render(); break;
    case "addcoll": collModal(null); break;
    case "launch": submitOnboarding(); break;
    case "download": downloadAnswers(); break;
    case "unlaunch": S.launched = false; S.subm = { state: "idle" }; save(); render(); break;
    default: break;
  }
}

// Text fields save on every keystroke without re-rendering, so typing never loses focus.
document.addEventListener("input", (e) => {
  const t = e.target, d = t.dataset;
  if (d.msq) { msFilter(d.msq, t.value); return; }
  if (d.f && !d.rr) {
    S.data[d.f] = t.value;
    save(); renderSide();
    const f = FIELD[d.f];
    if (f) showError(d.f, fieldError(f, S.data));
    return;
  }
  if (d.ct !== undefined && t.tagName === "INPUT") {
    S.contacts[Number(d.ct)][d.k] = t.value;
    save(); renderSide();
    if (d.k === "email") showError(`ct_e${d.ct}`, t.value && !isEmail(t.value.trim()) ? "Enter a valid email address, like name@company.com." : "");
    return;
  }
  const z = curZone();
  if (!z || t.tagName !== "INPUT") return;
  if (d.zf) { z[d.zf] = t.value; save(); }
  else if (d.za) { z[d.za === "value" ? "adjValue" : "adjType"] = t.value; save(); }
  else if (d.zr) { const [a, b] = d.zr.split(":"); z.ownRates[Number(a)][b] = t.value; save(); }
  else if (d.zc) { const [a, b, c] = d.zc.split(":"); z.ownRates[Number(a)].conditions[Number(b)][c] = t.value; save(); }
  else if (d.zcr) { const [a, b] = d.zcr.split(":"); z.collRules[Number(a)][b] = t.value; save(); }
  else if (d.zt) { const [a, b] = d.zt.split(":"); z.typeAdj[a][b] = t.value; save(); }
});
// Zone inputs re-render on change so validation notes and the rate example stay current. A change fired by
// blur during a press (say, on Next) waits for the release: re-rendering now would replace the button being
// pressed and swallow the click.
document.addEventListener("change", (e) => {
  const t = e.target, d = t.dataset;
  const rerender = () => {
    save();
    if (pointerDown) { pendingRender = true; return; }
    const y = window.scrollY; render(); window.scrollTo(0, y);
  };
  if (d.cf) { S.data[d.cf] = t.checked ? "Yes" : ""; rerender(); return; }
  if (d.file) { attachFile(d.file, t); return; }
  if (d.rr) { S.data[d.f] = t.value; rerender(); return; }
  if (d.ct !== undefined && t.tagName === "SELECT") {
    const c = S.contacts[Number(d.ct)];
    c[d.k] = t.value;
    if (d.k === "role" && t.value === "Operations" && c.access === PORTAL_ACCESS[0]) c.access = PORTAL_ACCESS[1];
    rerender();
    return;
  }
  const z = curZone();
  if (t.id === "zaddc" && t.value) {
    const add = t.value === "__all" ? S.markets.filter((c) => !S.zones.some((y) => y.countries.includes(c))) : [t.value];
    S.zones.forEach((y) => { if (y !== z) y.countries = y.countries.filter((c) => !add.includes(c)); });
    z.countries = [...new Set([...z.countries, ...add])];
    rerender();
    return;
  }
  if (d.zchk) { z[d.zchk] = t.checked; rerender(); return; }
  if (d.zf) { z[d.zf] = t.value; rerender(); return; }
  if (d.za) { z[d.za === "value" ? "adjValue" : "adjType"] = t.value; rerender(); return; }
  if (d.zt) { const [a, b] = d.zt.split(":"); z.typeAdj[a][b] = t.value; rerender(); return; }
  if (d.zr) { const [a, b] = d.zr.split(":"); z.ownRates[Number(a)][b] = t.value; rerender(); return; }
  if (d.zc) {
    const [a, b, c] = d.zc.split(":"), cd = z.ownRates[Number(a)].conditions[Number(b)];
    cd[c] = t.value;
    if (c === "type") {
      cd.comparison = "Greater than";
      cd.value = t.value === "Order type" ? "one_time" : "";
      cd.unit = t.value === "Order value" ? "USD" : t.value === "Weight based" ? "g" : "";
    }
    rerender();
    return;
  }
  if (d.zcr) { const [a, b] = d.zcr.split(":"); z.collRules[Number(a)][b] = t.value; rerender(); return; }
  // A date can reveal a follow-up question (switch_deadline shows switch_reason).
  if (d.f && !d.rr && t.type === "date") rerender();
});

/* ---------- boot ---------- */
S = load();
applyDefaults();
save();
render();
