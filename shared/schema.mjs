// Canonical onboarding schema shared by the browser (copied to public/schema.js at build time) and the
// Netlify function. The browser builds a payload in this shape; the server re-validates it with the same
// rules and derives every output (bot tasks, intake prefill, email, Doc, Slack, OBGPT) from the result.

export const SCHEMA_VERSION = 2;

export const LIMITS = {
  text: 300,
  longText: 4000,
  brandName: 150,
  email: 254,
  phone: 60,
  sku: 100,
  skus: 500,
  skuExclusionChars: 50_000,
  skuExclusions: 5_000,
  contacts: 20,
  locations: 20,
  zones: 30,
  rates: 20,
  conditions: 10,
  collections: 50,
  collectionRules: 50,
  payloadJsonBytes: 256 * 1024,
};

/* ---------------- reference data ---------------- */

const C = (c, n, r, ti = false, eu = false, cur = "USD") => ({ c, n, r, ti, eu, cur });
const NA = "North America", UK = "United Kingdom", EU = "European Union", RE = "Rest of Europe", OC = "Oceania",
  AS = "Asia", ME = "Middle East", LA = "Latin America and Caribbean", AF = "Africa";
export const COUNTRIES = [
  C("US", "United States", NA), C("CA", "Canada", NA, false, false, "CAD"), C("MX", "Mexico", NA, false, false, "MXN"),
  C("BM", "Bermuda", NA, false, false, "BMD"), C("GL", "Greenland", NA, false, false, "DKK"), C("PM", "St. Pierre & Miquelon", NA, false, false, "EUR"),
  C("GB", "United Kingdom", UK, true, false, "GBP"),
  C("AT", "Austria", EU, true, true, "EUR"), C("BE", "Belgium", EU, true, true, "EUR"), C("BG", "Bulgaria", EU, true, true, "EUR"),
  C("HR", "Croatia", EU, true, true, "EUR"), C("CY", "Cyprus", EU, true, true, "EUR"), C("CZ", "Czechia", EU, true, true, "CZK"),
  C("DK", "Denmark", EU, true, true, "DKK"), C("EE", "Estonia", EU, true, true, "EUR"), C("FI", "Finland", EU, true, true, "EUR"),
  C("FR", "France", EU, true, true, "EUR"), C("DE", "Germany", EU, true, true, "EUR"), C("GR", "Greece", EU, true, true, "EUR"),
  C("HU", "Hungary", EU, true, true, "HUF"), C("IE", "Ireland", EU, true, true, "EUR"), C("IT", "Italy", EU, true, true, "EUR"),
  C("LV", "Latvia", EU, true, true, "EUR"), C("LT", "Lithuania", EU, true, true, "EUR"), C("LU", "Luxembourg", EU, true, true, "EUR"),
  C("MT", "Malta", EU, true, true, "EUR"), C("NL", "Netherlands", EU, true, true, "EUR"), C("PL", "Poland", EU, true, true, "PLN"),
  C("PT", "Portugal", EU, true, true, "EUR"), C("RO", "Romania", EU, true, true, "RON"), C("SK", "Slovakia", EU, true, true, "EUR"),
  C("SI", "Slovenia", EU, true, true, "EUR"), C("ES", "Spain", EU, true, true, "EUR"), C("SE", "Sweden", EU, true, true, "SEK"),
  C("AL", "Albania", RE, false, false, "ALL"), C("AD", "Andorra", RE, false, false, "EUR"), C("BY", "Belarus", RE, false, false, "BYN"),
  C("BA", "Bosnia & Herzegovina", RE, false, false, "BAM"), C("FO", "Faroe Islands", RE, false, false, "DKK"), C("GI", "Gibraltar", RE, false, false, "GIP"),
  C("GG", "Guernsey", RE, false, false, "GBP"), C("IS", "Iceland", RE, false, false, "ISK"), C("IM", "Isle of Man", RE, false, false, "GBP"),
  C("JE", "Jersey", RE, false, false, "GBP"), C("XK", "Kosovo", RE, false, false, "EUR"), C("LI", "Liechtenstein", RE, false, false, "CHF"),
  C("MD", "Moldova", RE, false, false, "MDL"), C("MC", "Monaco", RE, false, false, "EUR"), C("ME", "Montenegro", RE, false, false, "EUR"),
  C("MK", "North Macedonia", RE, false, false, "MKD"), C("NO", "Norway", RE, true, false, "NOK"), C("RU", "Russia", RE, false, false, "RUB"),
  C("SM", "San Marino", RE, false, false, "EUR"), C("RS", "Serbia", RE, false, false, "RSD"), C("SJ", "Svalbard & Jan Mayen", RE, false, false, "NOK"),
  C("CH", "Switzerland", RE, true, false, "CHF"), C("UA", "Ukraine", RE, false, false, "UAH"), C("VA", "Vatican City", RE, false, false, "EUR"),
  C("AX", "Åland Islands", RE, false, false, "EUR"),
  C("AS", "American Samoa", OC), C("AU", "Australia", OC, true, false, "AUD"), C("CK", "Cook Islands", OC, false, false, "NZD"),
  C("FJ", "Fiji", OC, false, false, "FJD"), C("PF", "French Polynesia", OC, false, false, "XPF"), C("GU", "Guam", OC),
  C("KI", "Kiribati", OC, false, false, "AUD"), C("MH", "Marshall Islands", OC), C("FM", "Micronesia", OC),
  C("NR", "Nauru", OC, false, false, "AUD"), C("NC", "New Caledonia", OC, false, false, "XPF"), C("NZ", "New Zealand", OC, true, false, "NZD"),
  C("NU", "Niue", OC, false, false, "NZD"), C("NF", "Norfolk Island", OC, false, false, "AUD"), C("MP", "Northern Mariana Islands", OC),
  C("PW", "Palau", OC), C("PG", "Papua New Guinea", OC, false, false, "PGK"), C("PN", "Pitcairn Islands", OC, false, false, "NZD"),
  C("WS", "Samoa", OC, false, false, "WST"), C("SB", "Solomon Islands", OC, false, false, "SBD"), C("TK", "Tokelau", OC, false, false, "NZD"),
  C("TO", "Tonga", OC, false, false, "TOP"), C("TV", "Tuvalu", OC, false, false, "AUD"), C("VU", "Vanuatu", OC, false, false, "VUV"),
  C("WF", "Wallis & Futuna", OC, false, false, "XPF"),
  C("AF", "Afghanistan", AS, false, false, "AFN"), C("AM", "Armenia", AS, false, false, "AMD"), C("AZ", "Azerbaijan", AS, false, false, "AZN"),
  C("BD", "Bangladesh", AS, false, false, "BDT"), C("BT", "Bhutan", AS, false, false, "INR"), C("BN", "Brunei", AS, false, false, "BND"),
  C("KH", "Cambodia", AS, false, false, "KHR"), C("CN", "China", AS, false, false, "CNY"), C("CX", "Christmas Island", AS, false, false, "AUD"),
  C("CC", "Cocos (Keeling) Islands", AS, false, false, "AUD"), C("GE", "Georgia", AS, false, false, "GEL"), C("HK", "Hong Kong", AS, false, false, "HKD"),
  C("IN", "India", AS, false, false, "INR"), C("ID", "Indonesia", AS, false, false, "IDR"), C("JP", "Japan", AS, false, false, "JPY"),
  C("KZ", "Kazakhstan", AS, false, false, "KZT"), C("KG", "Kyrgyzstan", AS, false, false, "KGS"), C("LA", "Laos", AS, false, false, "LAK"),
  C("MO", "Macao", AS, false, false, "MOP"), C("MY", "Malaysia", AS, false, false, "MYR"), C("MV", "Maldives", AS, false, false, "MVR"),
  C("MN", "Mongolia", AS, false, false, "MNT"), C("MM", "Myanmar", AS, false, false, "MMK"), C("NP", "Nepal", AS, false, false, "NPR"),
  C("KP", "North Korea", AS, false, false, "KPW"), C("PK", "Pakistan", AS, false, false, "PKR"), C("PH", "Philippines", AS, false, false, "PHP"),
  C("SG", "Singapore", AS, false, false, "SGD"), C("KR", "South Korea", AS, false, false, "KRW"), C("LK", "Sri Lanka", AS, false, false, "LKR"),
  C("TW", "Taiwan", AS, false, false, "TWD"), C("TJ", "Tajikistan", AS, false, false, "TJS"), C("TH", "Thailand", AS, false, false, "THB"),
  C("TL", "Timor-Leste", AS), C("TM", "Turkmenistan", AS, false, false, "TMT"), C("UZ", "Uzbekistan", AS, false, false, "UZS"),
  C("VN", "Vietnam", AS, false, false, "VND"),
  C("BH", "Bahrain", ME, false, false, "BHD"), C("IR", "Iran", ME, false, false, "IRR"), C("IQ", "Iraq", ME, false, false, "IQD"),
  C("IL", "Israel", ME, false, false, "ILS"), C("JO", "Jordan", ME, false, false, "JOD"), C("KW", "Kuwait", ME, false, false, "KWD"),
  C("LB", "Lebanon", ME, false, false, "LBP"), C("OM", "Oman", ME, false, false, "OMR"), C("PS", "Palestinian Territories", ME, false, false, "ILS"),
  C("QA", "Qatar", ME, false, false, "QAR"), C("SA", "Saudi Arabia", ME, false, false, "SAR"), C("SY", "Syria", ME, false, false, "SYP"),
  C("TR", "Türkiye", ME, false, false, "TRY"), C("AE", "United Arab Emirates", ME, false, false, "AED"), C("YE", "Yemen", ME, false, false, "YER"),
  C("AI", "Anguilla", LA, false, false, "XCD"), C("AG", "Antigua & Barbuda", LA, false, false, "XCD"), C("AR", "Argentina", LA, false, false, "ARS"),
  C("AW", "Aruba", LA, false, false, "AWG"), C("BS", "Bahamas", LA, false, false, "BSD"), C("BB", "Barbados", LA, false, false, "BBD"),
  C("BZ", "Belize", LA, false, false, "BZD"), C("BO", "Bolivia", LA, false, false, "BOB"), C("BR", "Brazil", LA, false, false, "BRL"),
  C("VG", "British Virgin Islands", LA), C("BQ", "Caribbean Netherlands", LA), C("KY", "Cayman Islands", LA, false, false, "KYD"),
  C("CL", "Chile", LA, false, false, "CLP"), C("CO", "Colombia", LA, false, false, "COP"), C("CR", "Costa Rica", LA, false, false, "CRC"),
  C("CU", "Cuba", LA, false, false, "CUP"), C("CW", "Curaçao", LA, false, false, "XCG"), C("DM", "Dominica", LA, false, false, "XCD"),
  C("DO", "Dominican Republic", LA, false, false, "DOP"), C("EC", "Ecuador", LA), C("SV", "El Salvador", LA),
  C("FK", "Falkland Islands", LA, false, false, "FKP"), C("GF", "French Guiana", LA, false, false, "EUR"), C("GD", "Grenada", LA, false, false, "XCD"),
  C("GP", "Guadeloupe", LA, false, false, "EUR"), C("GT", "Guatemala", LA, false, false, "GTQ"), C("GY", "Guyana", LA, false, false, "GYD"),
  C("HT", "Haiti", LA, false, false, "HTG"), C("HN", "Honduras", LA, false, false, "HNL"), C("JM", "Jamaica", LA, false, false, "JMD"),
  C("MQ", "Martinique", LA, false, false, "EUR"), C("MS", "Montserrat", LA, false, false, "XCD"), C("NI", "Nicaragua", LA, false, false, "NIO"),
  C("PA", "Panama", LA, false, false, "PAB"), C("PY", "Paraguay", LA, false, false, "PYG"), C("PE", "Peru", LA, false, false, "PEN"),
  C("PR", "Puerto Rico", LA), C("SX", "Sint Maarten", LA, false, false, "XCG"), C("GS", "South Georgia & South Sandwich Islands", LA, false, false, "GBP"),
  C("BL", "St. Barthélemy", LA, false, false, "EUR"), C("KN", "St. Kitts & Nevis", LA, false, false, "XCD"), C("LC", "St. Lucia", LA, false, false, "XCD"),
  C("MF", "St. Martin", LA, false, false, "EUR"), C("VC", "St. Vincent & Grenadines", LA, false, false, "XCD"), C("SR", "Suriname", LA, false, false, "SRD"),
  C("TT", "Trinidad & Tobago", LA, false, false, "TTD"), C("TC", "Turks & Caicos Islands", LA), C("VI", "U.S. Virgin Islands", LA),
  C("UY", "Uruguay", LA, false, false, "UYU"), C("VE", "Venezuela", LA, false, false, "VES"),
  C("DZ", "Algeria", AF, false, false, "DZD"), C("AO", "Angola", AF, false, false, "AOA"), C("BJ", "Benin", AF, false, false, "XOF"),
  C("BW", "Botswana", AF, false, false, "BWP"), C("BF", "Burkina Faso", AF, false, false, "XOF"), C("BI", "Burundi", AF, false, false, "BIF"),
  C("CM", "Cameroon", AF, false, false, "XAF"), C("CV", "Cape Verde", AF, false, false, "CVE"), C("CF", "Central African Republic", AF, false, false, "XAF"),
  C("TD", "Chad", AF, false, false, "XAF"), C("KM", "Comoros", AF, false, false, "KMF"), C("CD", "Congo (DRC)", AF, false, false, "CDF"),
  C("CG", "Congo (Republic)", AF, false, false, "XAF"), C("CI", "Côte d’Ivoire", AF, false, false, "XOF"), C("DJ", "Djibouti", AF, false, false, "DJF"),
  C("EG", "Egypt", AF, false, false, "EGP"), C("GQ", "Equatorial Guinea", AF, false, false, "XAF"), C("ER", "Eritrea", AF, false, false, "ERN"),
  C("SZ", "Eswatini", AF, false, false, "SZL"), C("ET", "Ethiopia", AF, false, false, "ETB"), C("GA", "Gabon", AF, false, false, "XAF"),
  C("GM", "Gambia", AF, false, false, "GMD"), C("GH", "Ghana", AF, false, false, "GHS"), C("GN", "Guinea", AF, false, false, "GNF"),
  C("GW", "Guinea-Bissau", AF, false, false, "XOF"), C("KE", "Kenya", AF, false, false, "KES"), C("LS", "Lesotho", AF, false, false, "ZAR"),
  C("LR", "Liberia", AF, false, false, "LRD"), C("LY", "Libya", AF, false, false, "LYD"), C("MG", "Madagascar", AF, false, false, "MGA"),
  C("MW", "Malawi", AF, false, false, "MWK"), C("ML", "Mali", AF, false, false, "XOF"), C("MR", "Mauritania", AF, false, false, "MRU"),
  C("MU", "Mauritius", AF, false, false, "MUR"), C("YT", "Mayotte", AF, false, false, "EUR"), C("MA", "Morocco", AF, false, false, "MAD"),
  C("MZ", "Mozambique", AF, false, false, "MZN"), C("NA", "Namibia", AF, false, false, "ZAR"), C("NE", "Niger", AF, false, false, "XOF"),
  C("NG", "Nigeria", AF, false, false, "NGN"), C("RW", "Rwanda", AF, false, false, "RWF"), C("RE", "Réunion", AF, false, false, "EUR"),
  C("SN", "Senegal", AF, false, false, "XOF"), C("SC", "Seychelles", AF, false, false, "SCR"), C("SL", "Sierra Leone", AF, false, false, "SLE"),
  C("SO", "Somalia", AF, false, false, "SOS"), C("ZA", "South Africa", AF, false, false, "ZAR"), C("SS", "South Sudan", AF, false, false, "SSP"),
  C("SH", "St. Helena", AF, false, false, "SHP"), C("SD", "Sudan", AF, false, false, "SDG"), C("ST", "São Tomé & Príncipe", AF, false, false, "STN"),
  C("TZ", "Tanzania", AF, false, false, "TZS"), C("TG", "Togo", AF, false, false, "XOF"), C("TN", "Tunisia", AF, false, false, "TND"),
  C("UG", "Uganda", AF, false, false, "UGX"), C("EH", "Western Sahara", AF, false, false, "MAD"), C("ZM", "Zambia", AF, false, false, "ZMW"),
  C("ZW", "Zimbabwe", AF),
];
export const REGION_ORDER = [NA, UK, EU, RE, OC, AS, ME, LA, AF];
const BY_CODE = new Map(COUNTRIES.map((x) => [x.c, x]));
export const country = (code) => BY_CODE.get(code) || null;
export const countryName = (code) => BY_CODE.get(code)?.n || "";
export const isCountryCode = (code) => typeof code === "string" && BY_CODE.has(code);

export const PLATFORMS = { shopify: "Shopify", bigcommerce: "BigCommerce", direct_api: "Custom site or API" };
export const SHOPIFY_PLANS = ["Basic", "Grow", "Advanced", "Plus", "Not sure"];
export const BLOCKED_SHOPIFY_PLANS = ["Basic"];
export const BIGCOMMERCE_PLANS = ["Standard", "Plus", "Pro", "Enterprise", "Not sure"];
export const API_PLATFORMS = ["Custom storefront", "WooCommerce", "Salesforce Commerce Cloud", "Other"];
export const API_SCOPES = ["Landed cost quotes", "Order creation", "Label generation", "Tracking"];
export const YES_NO_NS = ["Yes", "No", "Not sure"];
export const FREQUENCY = ["No", "Rarely", "Yes", "Not sure"];
export const INDUSTRIES = ["Apparel and accessories", "Beauty and personal care", "Health and supplements", "Food and beverage", "Home and living", "Jewelry", "Sports and outdoors", "Electronics", "Pets", "Toys and baby", "Other"];
export const CONTAINS = ["Batteries", "Liquids", "Aerosols", "Fragrance", "Supplements", "Cosmetics or active ingredients", "Food", "Leather or fur", "None of these", "Not sure"];
export const CONTAINS_EXCLUSIVE = ["None of these", "Not sure"];
export const ROLES = ["Signer / decision maker", "Head of ecommerce", "Operations", "Marketing", "Developer", "Product", "Finance", "Customer service", "Other"];
export const PORTAL_ACCESS = ["No portal access", "Operations (fulfillment portal)", "Admin (full access)"];
export const FULFILLMENT_MODELS = { in_house: "Our own warehouse", "3pl": "A 3PL", openborder_fc: "An OpenBorder fulfillment center" };
export const WMS_OPTIONS = ["ShipHero", "ShipStation", "Cart.com", "ShipBob", "Capacity", "Extensiv", "Cloud Systems", "OrderCup", "NRI", "Logiwa", "Floship", "Other"];
export const DAILY_VOLUME = ["Under 25", "25 to 100", "100 to 500", "500+"];
export const FIRST_MILE = { own_carrier: "Yes, we have our own carrier", openborder_ups: "No, we’ll use OpenBorder’s UPS" };
export const CURRENT_PROVIDERS = ["Passport", "Global-e", "Zonos", "Shopify Managed Markets", "ESW", "Easyship", "DHL or another carrier directly", "Other"];
export const CHECKOUT_COSTS = ["Tax", "Duties", "Shipping"];
export const DEFERMENT = { customer: "Yes, pass it to the customer", merchant: "No, we’ll absorb it" };
export const CURRENCIES = ["USD", "EUR", "GBP", "AUD", "CAD"];
export const INVOICE_CURRENCIES = ["USD", "CAD", "GBP", "EUR", "AUD", "Other"];
export const ORDER_TYPES = { one_time: "One-time purchase", subscription: "Subscription", mixed: "Mixed cart" };
export const ADJUSTMENT_TYPES = ["Increase", "Decrease"];
export const COLLECTION_ACTIONS = ["Increase", "Decrease", "Flat rate", "Free shipping"];
export const CONDITION_TYPES = ["Weight based", "Order value", "Order type", "Product collection"];
export const COMPARISONS = ["Greater than", "Less than", "Greater than or equal", "Less than or equal"];
export const WEIGHT_UNITS = ["g", "kg", "lbs", "oz"];
export const TAX_FORMS = { w9: "W-9", w8: "W-8BEN" };

// The acknowledgements the merchant ticks on the "Before we start" step. The server only accepts these ids,
// requires every one that applies to be accepted, and always renders this text rather than the caller's.
const GROW_OR_ADVANCED = ["Grow", "Advanced"];
export const ACKNOWLEDGEMENTS = [
  { id: "c1", when: (x) => x.platform === "shopify", text: "We’ll approve OpenBorder’s Shopify collaborator request with full access: Products, Orders, Shipping and delivery, Taxes and duties, Checkout, Markets, Domains, Apps and Locations.", hint: "This lets our team set up international checkout and shipping in your store." },
  { id: "c2", text: "Setup takes about 2 to 3 weeks, including a 2 to 3 day test order. There are no Friday launches." },
  { id: "c3", text: "Only international orders change. Domestic checkout stays the same." },
  { id: "c4", when: (x) => x.platform === "shopify" && GROW_OR_ADVANCED.includes(x.shopify_plan), text: "On Shopify Grow and Advanced plans, duties and taxes are calculated on the price before discount codes.", hint: "So a discount code lowers the product price, but not the duties and taxes." },
  { id: "c5", when: (x) => !x.launch.length || x.launch.some(isTaxInclusive), text: "VAT will be built into product prices for the UK, EU and Australia.", hint: "VAT is the sales tax in those countries. Shoppers there expect prices that already include it." },
  { id: "c6", when: (x) => x.platform === "shopify", text: "Replacement and influencer orders must be created in Shopify as draft orders." },
  { id: "c7", text: "OpenBorder will send a seller-of-record clause to add to our Terms and Conditions.", hint: "A short paragraph for your store’s terms that explains OpenBorder’s role in international orders." },
  { id: "c8", when: (x) => !x.launch.length || x.launch.some(isEU), text: "EU customers need a withdrawal button and an EU returns policy on our storefront.", hint: "EU shoppers have a legal right to cancel online orders, and your store needs a clear way for them to do it." },
  { id: "c9", text: "Only direct-to-consumer orders are supported, not wholesale." },
];
// x is { platform, shopify_plan, launch: [country codes] }.
export const requiredAcknowledgements = (x) => ACKNOWLEDGEMENTS.filter((a) => !a.when || a.when(x));

/* ---------------- text and email rules ---------------- */

// Control characters, Unicode line/paragraph separators and bidi overrides. Never useful in form answers,
// and they break Drive filenames, email headers and Slack text.
const CTRL = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/g;
const CTRL_KEEP_NL = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/g;

// Dot-separated atoms in the local part, and hostname labels that start and end with a letter or digit.
// Every repetition is anchored on a literal dot, so matching stays linear.
export const EMAIL_RE = /^(?=[^@]{1,64}@)[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
// The length check runs before the regex so a huge string can't make the regex backtrack for long.
export const isEmail = (s) => typeof s === "string" && s.length <= LIMITS.email && EMAIL_RE.test(s);

export const cleanLine = (s) => String(s ?? "").replace(/[\r\n\t]+/g, " ").replace(CTRL, "").replace(/\s{2,}/g, " ").trim();
export const cleanMultiline = (s) => String(s ?? "").replace(/\r\n?/g, "\n").replace(CTRL_KEEP_NL, "").trim();

/* ---------------- validator ---------------- */

function text(max = LIMITS.text, { multiline = false, required = false } = {}) {
  return (v, p, e) => {
    if (v == null || v === "") { if (required) e.push(`${p} is required`); return ""; }
    if (typeof v !== "string") { e.push(`${p} must be text`); return ""; }
    const s = multiline ? cleanMultiline(v) : cleanLine(v);
    if (required && !s) { e.push(`${p} is required`); return ""; }
    if (s.length > max) { e.push(`${p} must be ${max} characters or fewer`); return s.slice(0, max); }
    return s;
  };
}
function oneOf(options, { required = false } = {}) {
  const ok = Array.isArray(options) ? options : Object.keys(options);
  return (v, p, e) => {
    if (v == null || v === "") { if (required) e.push(`${p} is required`); return null; }
    if (!ok.includes(v)) { e.push(`${p} has an unknown value`); return null; }
    return v;
  };
}
const bool = () => (v, p, e) => {
  if (v == null || v === "") return null;
  if (typeof v !== "boolean") { e.push(`${p} must be true or false`); return null; }
  return v;
};
function num(min, max) {
  return (v, p, e) => {
    if (v == null || v === "") return null;
    const n = typeof v === "number" ? v : typeof v === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN;
    if (!Number.isFinite(n)) { e.push(`${p} must be a number`); return null; }
    if (n < min || n > max) { e.push(`${p} must be between ${min} and ${max}`); return null; }
    return n;
  };
}
function email({ required = false } = {}) {
  return (v, p, e) => {
    if (v == null || v === "") { if (required) e.push(`${p} is required`); return ""; }
    if (typeof v !== "string" || !isEmail(v.trim())) { e.push(`${p} must be a valid email address`); return ""; }
    return v.trim().toLowerCase();
  };
}
function countryCode({ required = false } = {}) {
  return (v, p, e) => {
    if (v == null || v === "") { if (required) e.push(`${p} is required`); return null; }
    if (!isCountryCode(v)) { e.push(`${p} must be a country code`); return null; }
    return v;
  };
}
// Date.parse("2027-02-31") rolls over to March 3, so the parts must survive a round trip.
export function isCalendarDate(v) {
  const m = typeof v === "string" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
const date = () => (v, p, e) => {
  if (v == null || v === "") return null;
  if (!isCalendarDate(v)) { e.push(`${p} must be a date`); return null; }
  return v;
};
function list(item, max) {
  return (v, p, e) => {
    if (v == null) return [];
    if (!Array.isArray(v)) { e.push(`${p} must be a list`); return []; }
    if (v.length > max) { e.push(`${p} can have at most ${max} entries`); return []; }
    return v.map((x, i) => item(x, `${p}[${i}]`, e));
  };
}
const uniq = (a) => [...new Set(a.filter((x) => x != null && x !== ""))];
function obj(shape) {
  return (v, p, e) => {
    if (v == null) v = {};
    if (typeof v !== "object" || Array.isArray(v)) { e.push(`${p} must be an object`); v = {}; }
    const out = {};
    for (const [k, fn] of Object.entries(shape)) out[k] = fn(Object.hasOwn(v, k) ? v[k] : undefined, p ? `${p}.${k}` : k, e);
    return out;
  };
}

const T = LIMITS.text, LONG = LIMITS.longText;
const address = () => obj({ line1: text(T), line2: text(T), city: text(T), state: text(T), postal: text(40), country: countryCode() });
const person = (extra = {}) => obj({ name: text(T), title: text(T), email: email(), phone: text(LIMITS.phone), ...extra });
const adjustment = () => obj({ type: oneOf(ADJUSTMENT_TYPES), percent: num(0, 1000) });

const INPUT_SHAPE = obj({
  brand_name: text(LIMITS.brandName, { required: true }),
  legal_name: text(T),
  website: text(T),
  duns: text(40),
  business: obj({
    address: address(), phone: text(LIMITS.phone), general_inbox: email(), timezone: text(100),
    years_in_business: num(0, 200), product_category: oneOf(INDUSTRIES), what_you_sell: text(T),
  }),
  platform: oneOf(PLATFORMS, { required: true }),
  shopify_plan: oneOf(SHOPIFY_PLANS),
  store: obj({
    url: text(T), collaborator_code: text(10), collaborator_code_unknown: bool(), bigcommerce_plan: oneOf(BIGCOMMERCE_PLANS),
    api_platform: oneOf(API_PLATFORMS), api_scope: list(oneOf(API_SCOPES), API_SCOPES.length), api_sandbox_first: bool(),
  }),
  tech_stack: obj({
    erp: text(T), order_emails: text(T), fraud_tool: text(T), order_hold: oneOf(YES_NO_NS),
    order_hold_detail: text(LONG, { multiline: true }), returns_platform: text(T), other_apps: text(LONG, { multiline: true }),
  }),
  subscriptions: obj({ provider: text(T), international_subscribers_today: oneOf(YES_NO_NS) }),
  contacts: obj({
    main: person(),
    fulfillment: person({ same_as_main: bool() }),
    billing: person({ same_as_main: bool() }),
    additional: list(obj({ name: text(T), email: email(), phone: text(LIMITS.phone), role: oneOf(ROLES), portal_access: oneOf(PORTAL_ACCESS) }), LIMITS.contacts),
  }),
  markets: obj({
    sells_internationally_today: bool(), current_provider: text(T), switch_deadline: date(), switch_reason: text(T),
    existing: list(countryCode(), COUNTRIES.length), launch: list(countryCode(), COUNTRIES.length), test_order_market: countryCode(),
    checkout_costs: obj({ customer_pays: list(oneOf(CHECKOUT_COSTS), CHECKOUT_COSTS.length), deferment_fee_paid_by: oneOf(DEFERMENT) }),
    checkout_notes: text(LONG, { multiline: true }),
  }),
  fulfillment: obj({
    model: oneOf(FULFILLMENT_MODELS), threepl_name: text(T), openborder_fc: text(T), address: address(),
    wms: oneOf(WMS_OPTIONS), wms_other: text(T), daily_volume: oneOf(DAILY_VOLUME), tsa_verified: oneOf(YES_NO_NS),
    first_mile: obj({ provider: oneOf(FIRST_MILE), carrier_name: text(T) }),
    routing: list(obj({ location: text(T), type: oneOf(["primary", "additional"]), address: address(), wms: text(T), markets: list(countryCode(), COUNTRIES.length) }), LIMITS.locations),
  }),
  shipping_zones: list(obj({
    name: text(T), countries: list(countryCode(), COUNTRIES.length), rate_mode: oneOf(["openborder", "custom"]),
    adjustment: obj({ mode: oneOf(["none", "all_orders", "by_order_type"]), all_orders: adjustment(), by_order_type: obj({ one_time: adjustment(), subscription: adjustment(), mixed: adjustment() }) }),
    collection_rules: list(obj({ collection: text(T, { required: true }), order_type: oneOf(["all", ...Object.keys(ORDER_TYPES)], { required: true }), action: oneOf(COLLECTION_ACTIONS, { required: true }), value: num(0, 100000) }), LIMITS.collectionRules),
    custom_rates: list(obj({
      name: text(T), amount: num(0, 100000), currency: oneOf(CURRENCIES),
      conditions: list(obj({ type: oneOf(CONDITION_TYPES, { required: true }), comparison: oneOf(COMPARISONS), value: text(T), unit: text(10) }), LIMITS.conditions),
    }), LIMITS.rates),
  }), LIMITS.zones),
  product_collections: list(obj({ name: text(T), skus: list(text(LIMITS.sku), LIMITS.skus) }), LIMITS.collections),
  products: obj({
    made_in: text(T), contains: list(oneOf(CONTAINS), CONTAINS.length), skus_not_for_international: list(text(LIMITS.sku), LIMITS.skuExclusions),
    wholesale: oneOf(FREQUENCY), wholesale_share: num(0, 100), high_value: oneOf(FREQUENCY), high_value_share: num(0, 100),
    notes: text(LONG, { multiline: true }),
  }),
  billing: obj({
    tax_id: text(60), tax_id_unknown: bool(), tax_country: countryCode(), invoice_currency: text(20),
    address: address(), address_same_as_business: bool(),
  }),
  acknowledgements: list(obj({ id: text(20, { required: true }), text: text(LONG), accepted: bool() }), ACKNOWLEDGEMENTS.length),
});

/* ---------------- derived values ---------------- */

const CHECKOUT_LABELS = {
  "": "Merchant covers tax, duties and shipping",
  T: "Tax only", D: "Duty only", S: "Shipping only",
  TD: "Tax and duty", TS: "Shipping and tax", DS: "Shipping and duty", TDS: "Shipping, tax, duty",
};
// Maps every combination of what the customer pays to a stable structure. Never returns null.
export function checkoutCosts(customerPays = []) {
  const has = (x) => customerPays.includes(x);
  const key = (has("Tax") ? "T" : "") + (has("Duties") ? "D" : "") + (has("Shipping") ? "S" : "");
  return {
    customer_pays: { tax: has("Tax"), duties: has("Duties"), shipping: has("Shipping") },
    merchant_covers: CHECKOUT_COSTS.filter((x) => !has(x)),
    label: CHECKOUT_LABELS[key],
  };
}

export const isTaxInclusive = (code) => !!country(code)?.ti;
export const isEU = (code) => !!country(code)?.eu;

export function deriveBotTasks(p) {
  const T = (task, status, note = "") => ({ task, status, note });
  const out = [];
  const names = (codes) => codes.map(countryName).join(", ");
  const tm = p.markets.test_order_market ? countryName(p.markets.test_order_market) : "test market not set";
  if (p.platform === "shopify") {
    out.push(T("Install OpenBorder carrier app on Shopify", "auto", p.store.url || "Needs store URL"));
    out.push(T("Send Shopify collaborator request", "manual", p.store.collaborator_code_unknown ? "Merchant couldn’t find the code; find it on the kickoff call" : `Code ${p.store.collaborator_code || "not provided"}`));
  } else if (p.platform === "bigcommerce") {
    out.push(T("Connect BigCommerce store to OpenBorder", "manual", p.store.url || "Needs store URL"));
    out.push(T("Configure BigCommerce checkout for international orders", "manual", p.store.bigcommerce_plan ? `Plan: ${p.store.bigcommerce_plan}` : ""));
  } else if (p.platform === "direct_api") {
    out.push(T("Create API merchant and issue keys", "auto", p.store.api_sandbox_first ? "Sandbox first, then production" : "Production keys"));
  }
  out.push(T(`Activate ${tm} first for the test order`, "auto", "Other markets switch on after it passes"));
  if (p.markets.existing.length) out.push(T("Leave existing markets as they are", "hold", names(p.markets.existing)));
  out.push(T("Create locations and routing rules", "auto", p.fulfillment.routing.map((r) => `${r.location}: ${names(r.markets)}`).join(" · ")));
  const wms = p.fulfillment.wms === "Other" ? p.fulfillment.wms_other || "Other" : p.fulfillment.wms;
  if (p.fulfillment.wms && p.fulfillment.wms !== "Other") out.push(T(`Send ${wms} API keys`, "manual", p.fulfillment.model === "3pl" ? `To ${p.fulfillment.threepl_name || "the 3PL"}` : "To the merchant"));
  else out.push(T("Send OpenBorder portal label guide", "manual", `${wms || "WMS"} isn’t integrated`));
  if (p.fulfillment.first_mile.provider === "openborder_ups") out.push(T("Send first-mile UPS pickup guide and portal invites", "manual", p.contacts.additional.filter((c) => c.email && c.portal_access && c.portal_access !== PORTAL_ACCESS[0]).map((c) => c.email).join(", ") || "No Operations portal user yet"));
  out.push(T("Shipping zones and rates", "auto", p.shipping_zones.map((z) => `${z.name || "Zone"} (${z.countries.length})`).join(" · ")));
  if (p.platform === "shopify" && p.markets.tax_inclusive_launch.length) out.push(T("Tax-inclusive markets, catalogs and pricing", "hold", `Applied at go-live only: ${names(p.markets.tax_inclusive_launch)}`));
  out.push(T("Checkout costs", "auto", p.markets.checkout_costs.label));
  out.push(T("Product compliance review with carriers", "manual", p.products.contains.join(", ")));
  if (p.subscriptions.international_subscribers_today === "Yes") out.push(T("Remind merchant to trigger a subscription rate request after go-live", "manual", p.subscriptions.provider));
  return out;
}

export function intakePrefill(p) {
  const c = p.contacts, f = p.fulfillment, m = p.markets, a = (x) => [x.line1, x.line2, x.city, x.state, x.postal, countryName(x.country)].filter(Boolean).join(", ");
  const marketing = c.additional.find((x) => x.role === "Marketing") || {};
  const labelFlow = !f.wms ? "" : f.wms === "Other" ? "OpenBorder generates labels" : f.model === "3pl" ? "3PL requests labels from OpenBorder" : "OpenBorder generates labels";
  const o = {
    customer_name: p.brand_name, legal_name: p.legal_name, url: p.website, shopify_store: p.platform === "shopify" ? p.store.url : "",
    bigcommerce_store: p.platform === "bigcommerce" ? p.store.url : "",
    platform: PLATFORMS[p.platform] || "", shopify_plan: p.shopify_plan || "", contact_timezone: p.business.timezone,
    signer_name: c.main.name, signer_email: c.main.email, signer_role: c.main.title || "Main contact",
    marketing_name: marketing.name, marketing_email: marketing.email,
    xbd_origin: f.address.country || "", fc_operator: { in_house: "In-house", "3pl": "3PL", openborder_fc: "OpenBorder FC" }[f.model] || "",
    threepl_name: f.threepl_name, ob_fc: f.openborder_fc,
    fc_contact_name: c.fulfillment.name, fc_contact_role: c.fulfillment.title, fc_contact_email: c.fulfillment.email, fc_contact_phone: c.fulfillment.phone,
    fc_address1: f.address.line1, fc_address2: f.address.line2, fc_city: f.address.city, fc_state: f.address.state, fc_country: countryName(f.address.country), fc_postal: f.address.postal,
    wms: f.wms || "", wms_other: f.wms_other, label_flow: labelFlow,
    erp: p.tech_stack.erp, subscription_provider: p.subscriptions.provider, intl_subscribers_today: p.subscriptions.international_subscribers_today || "",
    daily_volume: f.daily_volume || "", duns: p.duns,
    tsa_status: { Yes: "Verified (merchant said)", No: "Not verified (merchant said)", "Not sure": "Merchant not sure" }[f.tsa_verified] || "",
    live_intl: m.sells_internationally_today == null ? "" : m.sells_internationally_today ? "Yes" : "No",
    checkout_costs: m.checkout_costs.label,
    major_markets: [m.launch.length ? `Launch with OpenBorder: ${m.launch.map(countryName).join(", ")}` : "", m.existing.length ? `Sells today: ${m.existing.map(countryName).join(", ")}` : "", m.test_order_market ? `Test order first in ${countryName(m.test_order_market)}` : ""].filter(Boolean).join(". "),
    product_category: p.business.product_category === "Other" ? p.business.what_you_sell || "Other" : p.business.product_category || "",
    known_restrictions: [p.products.made_in ? `Made in: ${p.products.made_in}` : "", p.products.contains.length ? `Contains: ${p.products.contains.join(", ")}` : "",
      p.products.skus_not_for_international.length ? `SKUs not for international sale: ${p.products.skus_not_for_international.join(", ")}` : "",
      p.products.wholesale ? `Wholesale abroad: ${p.products.wholesale}${p.products.wholesale_share != null ? ` (${p.products.wholesale_share}% of revenue)` : ""}` : "",
      p.products.high_value ? `Orders over $2,500: ${p.products.high_value}${p.products.high_value_share != null ? ` (${p.products.high_value_share}% of revenue)` : ""}` : "",
      p.products.notes].filter(Boolean).join(". "),
    business_address: a(p.business.address), business_phone: p.business.phone, general_inbox: p.business.general_inbox,
    years_in_business: p.business.years_in_business ?? "",
    shopify_collab_code: p.platform === "shopify" ? (p.store.collaborator_code_unknown ? "Merchant couldn’t find it" : p.store.collaborator_code) : "",
    order_emails: p.tech_stack.order_emails, fraud_tool: p.tech_stack.fraud_tool,
    order_hold_rules: p.tech_stack.order_hold === "Yes" ? p.tech_stack.order_hold_detail || "Yes" : p.tech_stack.order_hold || "",
    consolidation_carrier: f.first_mile.provider === "own_carrier" ? f.first_mile.carrier_name || "Own carrier" : f.first_mile.provider === "openborder_ups" ? "OpenBorder portal, OB UPS account (send pickup guide)" : "",
    dt_fee_paid_by: m.checkout_costs.deferment_fee_paid_by ? DEFERMENT[m.checkout_costs.deferment_fee_paid_by] : "",
    billing_name: c.billing.name, billing_email: c.billing.email, billing_phone: c.billing.phone, billing_contact: c.billing.email,
    billing_address: a(p.billing.address),
    tax_id: p.billing.tax_id_unknown ? "Merchant doesn’t have one or isn’t sure" : p.billing.tax_id, tax_country: countryName(p.billing.tax_country),
    tax_form: p.tax_forms.map((t) => `${t.form}: ${t.filename}`).join(", "),
    invoice_currency: p.billing.invoice_currency,
    competitors: m.sells_internationally_today && m.current_provider ? `Current provider: ${m.current_provider}${m.switch_deadline ? `. Must move off by ${m.switch_deadline}${m.switch_reason ? ` (${m.switch_reason})` : ""}` : ""}` : "",
    go_live_date: m.switch_deadline || "",
    shipping_notes: [m.checkout_notes, m.checkout_costs.deferment_fee_paid_by ? `5% deferment fee: ${DEFERMENT[m.checkout_costs.deferment_fee_paid_by]}` : ""].filter(Boolean).join(". "),
  };
  for (const k of Object.keys(o)) if (o[k] == null || o[k] === "") delete o[k];
  return o;
}

/* ---------------- validate + derive ---------------- */

// Each condition type carries exactly the fields that type needs, so nothing downstream ever renders a
// condition it doesn't understand. Returns null (after reporting an error) for anything malformed.
function normalizeCondition(c, at, collections, err) {
  if (!c.type) return null;
  if (c.type === "Order type") {
    if (!Object.hasOwn(ORDER_TYPES, c.value)) { err(`${at}: pick an order type`); return null; }
    return { type: c.type, value: c.value };
  }
  if (c.type === "Product collection") {
    if (!c.value) { err(`${at}: pick a collection`); return null; }
    if (!collections.has(c.value)) { err(`${at}: collection “${c.value}” doesn’t exist`); return null; }
    return { type: c.type, value: c.value };
  }
  const units = c.type === "Order value" ? CURRENCIES : WEIGHT_UNITS;
  const n = c.value.trim() ? Number(c.value) : NaN;
  if (!c.comparison) { err(`${at}: pick a comparison`); return null; }
  if (!Number.isFinite(n) || n < 0 || n > 1e7) { err(`${at}: the threshold must be a number of 0 or more`); return null; }
  if (!units.includes(c.unit)) { err(`${at}: the unit must be one of ${units.join(", ")}`); return null; }
  return { type: c.type, comparison: c.comparison, value: c.value, unit: c.unit };
}

// Only canonical ids are accepted, rewritten text is refused, and the output always carries the canonical text.
function canonicalAcknowledgements(given, ctx, err) {
  const byId = new Map();
  for (const a of given) {
    const def = ACKNOWLEDGEMENTS.find((x) => x.id === a.id);
    if (!def) { err(`acknowledgements: “${a.id}” isn’t one of ours`); continue; }
    if (byId.has(a.id)) { err(`acknowledgements: “${a.id}” is listed twice`); continue; }
    if (a.text && a.text !== cleanLine(def.text)) err(`acknowledgements: the text of “${a.id}” was changed`);
    byId.set(a.id, a);
  }
  const required = requiredAcknowledgements(ctx);
  const missing = required.filter((d) => byId.get(d.id)?.accepted !== true);
  if (missing.length) err(`acknowledgements must all be accepted (missing ${missing.map((d) => d.id).join(", ")})`);
  return required.map((d) => ({ id: d.id, text: d.text, accepted: byId.get(d.id)?.accepted === true }));
}

// Validates a payload built by the browser and returns the canonical onboarding.json content.
// Unknown keys are dropped, and server-owned fields (bot_tasks, tax_forms, intake_prefill, submitted_at)
// are always recomputed, so nothing a caller sends for them is kept.
export function validatePayload(input, { taxForms = [], submittedAt = new Date().toISOString() } = {}) {
  const errors = [];
  const p = INPUT_SHAPE(input, "", errors);
  const err = (m) => errors.push(m);

  if (p.platform === "shopify") {
    if (!p.shopify_plan) err("shopify_plan is required for Shopify stores");
    else if (BLOCKED_SHOPIFY_PLANS.includes(p.shopify_plan)) err("Shopify Basic isn’t supported. OpenBorder needs Shopify Grow or higher");
  } else p.shopify_plan = null;
  if (!p.contacts.main.name) err("contacts.main.name is required");
  if (!p.contacts.main.email) err("contacts.main.email is required");

  const m = p.markets;
  m.launch = uniq(m.launch);
  m.existing = m.sells_internationally_today ? uniq(m.existing) : [];
  if (!m.launch.length) err("markets.launch needs at least one market");
  if (m.test_order_market && !m.launch.includes(m.test_order_market)) err("markets.test_order_market must be one of the launch markets");
  if (!m.test_order_market) err("markets.test_order_market is required");
  const cp = uniq(m.checkout_costs.customer_pays);
  if (!cp.length) err("markets.checkout_costs.customer_pays needs at least one cost");
  m.checkout_costs = { ...checkoutCosts(cp), deferment_fee_paid_by: m.checkout_costs.deferment_fee_paid_by };
  m.tax_inclusive_launch = m.launch.filter(isTaxInclusive);

  // One location per country, and every launch market routed somewhere.
  const routedBy = {};
  p.fulfillment.routing.forEach((r, i) => {
    if (!r.location) err(`fulfillment.routing[${i}].location is required`);
    r.markets = uniq(r.markets);
    for (const c of r.markets) {
      if (!m.launch.includes(c)) err(`fulfillment.routing: ${countryName(c)} isn’t a launch market`);
      else if (routedBy[c]) err(`fulfillment.routing: ${countryName(c)} is routed to more than one location`);
      else routedBy[c] = r.location;
    }
  });
  for (const c of m.launch) if (!routedBy[c]) err(`fulfillment.routing: ${countryName(c)} has no location`);
  p.fulfillment.routing_by_market = routedBy;
  p.fulfillment.wms_integrated = !!p.fulfillment.wms && p.fulfillment.wms !== "Other";
  p.fulfillment.carriers = {
    first_mile: p.fulfillment.first_mile.provider === "openborder_ups" ? "OpenBorder UPS" : p.fulfillment.first_mile.carrier_name || null,
    international: "chosen_by_openborder",
  };

  // One zone per country, every launch market in a zone, and no rate that could go below zero.
  const zoneOf = {};
  const collections = new Set(p.product_collections.map((c) => c.name).filter(Boolean));
  p.product_collections.forEach((c, i) => { if (!c.name) err(`product_collections[${i}].name is required`); c.skus = uniq(c.skus); });
  p.shipping_zones = p.shipping_zones.map((z, i) => {
    const codes = uniq(z.countries);
    for (const c of codes) {
      if (!m.launch.includes(c)) err(`shipping_zones[${i}]: ${countryName(c)} isn’t a launch market`);
      else if (zoneOf[c] != null) err(`shipping_zones: ${countryName(c)} is in more than one zone`);
      else zoneOf[c] = i;
    }
    const adjs = z.adjustment.mode === "all_orders" ? [z.adjustment.all_orders] : z.adjustment.mode === "by_order_type" ? Object.values(z.adjustment.by_order_type) : [];
    for (const a of adjs) {
      if (!a.type || a.percent == null) err(`shipping_zones[${i}]: each price adjustment needs a type and a percentage`);
      else if (a.type === "Decrease" && a.percent > 100) err(`shipping_zones[${i}]: a decrease can’t be more than 100%`);
    }
    for (const r of z.collection_rules) {
      if (r.collection && !collections.has(r.collection)) err(`shipping_zones[${i}]: collection “${r.collection}” doesn’t exist`);
      if (r.action === "Free shipping") r.value = null;
      else if (r.action && r.value == null) err(`shipping_zones[${i}]: collection “${r.collection}” needs a value`);
      if (r.action === "Decrease" && r.value > 100) err(`shipping_zones[${i}]: a decrease can’t be more than 100%`);
    }
    z.custom_rates.forEach((r, ri) => {
      const at = `shipping_zones[${i}].custom_rates[${ri}]`;
      if (z.rate_mode === "custom" && r.amount == null) err(`${at}.amount is required`);
      r.conditions = r.conditions.map((c, ci) => normalizeCondition(c, `${at}.conditions[${ci}]`, collections, err)).filter(Boolean);
    });
    return {
      name: z.name, countries: codes.map((c) => ({ code: c, name: countryName(c) })), rate_mode: z.rate_mode || "openborder",
      adjustment: z.rate_mode === "custom" || !z.adjustment.mode || z.adjustment.mode === "none" ? { mode: "none" }
        : z.adjustment.mode === "all_orders" ? { mode: "all_orders", all_orders: z.adjustment.all_orders } : { mode: "by_order_type", by_order_type: z.adjustment.by_order_type },
      collection_rules: z.rate_mode === "custom" ? [] : z.collection_rules,
      custom_rates: z.rate_mode === "custom" ? z.custom_rates : [],
    };
  });
  for (const c of m.launch) if (zoneOf[c] == null) err(`shipping_zones: ${countryName(c)} has no shipping zone`);

  p.products.contains = uniq(p.products.contains);
  p.products.skus_not_for_international = uniq(p.products.skus_not_for_international);
  p.acknowledgements = canonicalAcknowledgements(p.acknowledgements, { platform: p.platform, shopify_plan: p.shopify_plan, launch: m.launch }, err);

  const out = { schema_version: SCHEMA_VERSION, submitted_at: submittedAt, ...p, tax_forms: taxForms };
  out.bot_tasks = deriveBotTasks(out);
  out.intake_prefill = intakePrefill(out);
  return { payload: out, errors };
}
