// Every merchant-facing output is composed here from the validated canonical payload.
// The email body and the Google Doc render the same structured sections, so nothing is ever parsed
// back out of plain text.
import {
  PLATFORMS, FULFILLMENT_MODELS, ORDER_TYPES, DEFERMENT, TAX_FORMS, countryName, cleanLine,
} from "../../shared/schema.mjs";

const names = (codes) => codes.map(countryName).join(", ");
const addr = (a) => [a.line1, a.line2, a.city, a.state, a.postal, countryName(a.country)].filter(Boolean).join(", ");
const who = (x) => [x.name, x.title && `(${x.title})`, x.email && `<${x.email}>`, x.phone].filter(Boolean).join(" ");
const yn = (b) => (b == null ? "" : b ? "Yes" : "No");
const pct = (a) => `${a?.type === "Decrease" ? "−" : "+"}${a?.percent ?? 0}%`;
// Lookups never fall through to Object.prototype, whatever string reaches them.
const label = (map, k, fallback = "") => (typeof k === "string" && Object.hasOwn(map, k) ? map[k] : fallback);
const lower = (s) => String(s ?? "").toLowerCase();

function conditionText(c) {
  if (c?.type === "Order type") return `order type is ${label(ORDER_TYPES, c.value, String(c.value ?? ""))}`;
  if (c?.type === "Product collection") return `cart has products in “${String(c.value ?? "")}”`;
  return [lower(c?.type) || "condition", lower(c?.comparison), c?.value, c?.unit].filter((x) => x != null && x !== "").join(" ");
}

function zoneText(z) {
  const lines = [`Countries: ${z.countries.map((c) => c.name).join(", ") || "none"}`];
  if (z.rate_mode === "custom") {
    z.custom_rates.forEach((r, i) => {
      const conds = (r.conditions || []).map(conditionText);
      lines.push(`Rate ${i + 1}: ${r.name || z.name || "Rate"} ${r.amount ?? "?"} ${r.currency || ""}${conds.length ? ` when ${conds.join(" and ")}` : ""}`);
    });
  } else {
    const a = z.adjustment;
    lines.push(a.mode === "all_orders" ? `OpenBorder rates, ${pct(a.all_orders)} on all orders`
      : a.mode === "by_order_type" ? `OpenBorder rates by order type: ${Object.entries(a.by_order_type || {}).map(([k, v]) => `${label(ORDER_TYPES, k, k)} ${pct(v)}`).join(", ")}`
        : "OpenBorder rates at cost");
    for (const r of z.collection_rules) {
      const v = r.action === "Free shipping" ? "free shipping" : r.action === "Flat rate" ? `flat ${r.value ?? "?"}` : `${r.action === "Decrease" ? "−" : "+"}${r.value ?? "?"}%`;
      lines.push(`Collection “${r.collection}” (${r.order_type === "all" ? "all order types" : label(ORDER_TYPES, r.order_type, "order type not set")}): ${v}`);
    }
  }
  return lines.join("\n");
}

export function sections(p) {
  const c = p.contacts, m = p.markets, f = p.fulfillment, s = p.store, t = p.tech_stack;
  const S = (title, rows) => ({ title, rows: rows.filter(([, v]) => v !== "" && v != null).map(([k, v]) => [k, String(v)]) });
  return [
    S("Your business", [
      ["Brand name", p.brand_name], ["Legal business name", p.legal_name], ["Website", p.website], ["DUNS number", p.duns],
      ["Business address", addr(p.business.address)], ["Business phone", p.business.phone], ["General inbox", p.business.general_inbox],
      ["Time zone", p.business.timezone], ["Years in business", p.business.years_in_business],
      ["Product category", p.business.product_category], ["What they sell", p.business.what_you_sell],
    ]),
    S("Contacts", [
      ["Main contact", who(c.main)],
      ["Fulfillment contact", c.fulfillment.same_as_main ? "Same as main contact" : who(c.fulfillment)],
      ["Billing contact", c.billing.same_as_main ? "Same as main contact" : who(c.billing)],
      ...c.additional.filter((x) => x.name || x.email).map((x) => ["Also invite", [who(x), x.role, x.portal_access && x.portal_access !== "No portal access" ? `portal: ${x.portal_access}` : ""].filter(Boolean).join(" · ")]),
    ]),
    S("Store and tools", [
      ["Platform", PLATFORMS[p.platform]], ["Shopify plan", p.shopify_plan], ["Store URL", s.url],
      ["Shopify collaborator code", p.platform === "shopify" ? (s.collaborator_code_unknown ? "Merchant couldn’t find it" : s.collaborator_code) : ""],
      ["BigCommerce plan", s.bigcommerce_plan], ["Store platform", s.api_platform], ["Needs from the API", s.api_scope.join(", ")],
      ["Sandbox keys first", p.platform === "direct_api" ? yn(s.api_sandbox_first) : ""],
      ["ERP", t.erp], ["Order confirmation emails", t.order_emails], ["Fraud protection", t.fraud_tool],
      ["Order hold rules", t.order_hold], ["Hold rule details", t.order_hold_detail],
      ["Subscription app", p.subscriptions.provider], ["International subscribers today", p.subscriptions.international_subscribers_today],
      ["Returns platform", t.returns_platform], ["Other apps that touch orders", t.other_apps],
    ]),
    S("Markets and checkout", [
      ["Sells internationally today", yn(m.sells_internationally_today)], ["Sells today in", names(m.existing)],
      ["Current provider", m.current_provider], ["Must switch by", m.switch_deadline], ["Why that date", m.switch_reason],
      ["Launch with OpenBorder", names(m.launch)], ["Test order first in", countryName(m.test_order_market)],
      ["Tax-inclusive launch markets", names(m.tax_inclusive_launch)],
      ["Customers pay", m.checkout_costs.label], ["Merchant covers", m.checkout_costs.merchant_covers.join(", ") || "Nothing"],
      ["5% deferment fee", DEFERMENT[m.checkout_costs.deferment_fee_paid_by]], ["Checkout notes", m.checkout_notes],
    ]),
    S("Fulfillment", [
      ["Who ships", FULFILLMENT_MODELS[f.model]], ["3PL name", f.threepl_name], ["OpenBorder fulfillment center", f.openborder_fc],
      ["Warehouse address", addr(f.address)], ["WMS", f.wms === "Other" ? `${f.wms_other || "Other"} (not integrated, labels in the OpenBorder portal)` : f.wms],
      ["International orders per day", f.daily_volume], ["TSA verified", f.tsa_verified],
      ["First-mile carrier", f.carriers.first_mile],
    ]),
    S("Routing", f.routing.map((r) => [r.location, names(r.markets)])),
    S("Shipping rates", [
      ...p.shipping_zones.map((z, i) => [`Zone ${i + 1}: ${z.name || "Unnamed"}`, zoneText(z)]),
      ...p.product_collections.map((col) => [`Collection: ${col.name}`, col.skus.join("\n")]),
    ]),
    S("Products", [
      ["Made in", p.products.made_in], ["Contains", p.products.contains.join(", ")],
      ["SKUs not for international sale", p.products.skus_not_for_international.join("\n")],
      ["Wholesale abroad", p.products.wholesale && `${p.products.wholesale}${p.products.wholesale_share != null ? ` (${p.products.wholesale_share}% of revenue)` : ""}`],
      ["Orders over $2,500", p.products.high_value && `${p.products.high_value}${p.products.high_value_share != null ? ` (${p.products.high_value_share}% of revenue)` : ""}`],
      ["Notes for carriers", p.products.notes],
    ]),
    S("Billing and tax", [
      ["Tax ID", p.billing.tax_id_unknown ? "Not sure yet" : p.billing.tax_id], ["Country of tax residence", countryName(p.billing.tax_country)],
      ["Tax form", p.tax_forms.length ? p.tax_forms.map((x) => `${x.form}: ${x.filename}`).join("\n") : "Sending later"],
      ["Invoice currency", p.billing.invoice_currency],
      ["Billing address", p.billing.address_same_as_business ? "Same as business address" : addr(p.billing.address)],
    ]),
    S("Acknowledgements", p.acknowledgements.map((a) => [a.accepted ? "Accepted" : "Not accepted", a.text])),
    S("OpenBorder setup tasks", p.bot_tasks.map((x) => [x.task, [x.status, x.note].filter(Boolean).join(" · ")])),
  ].filter((x) => x.rows.length);
}

export function emailSubject(p) {
  const tm = countryName(p.markets.test_order_market);
  return cleanLine(`Merchant onboarding: ${p.brand_name}${tm ? ` (test in ${tm})` : ""}`).slice(0, 250);
}

export function emailBody(p) {
  const out = [`Merchant onboarding submitted by ${p.brand_name}`, ""];
  for (const s of sections(p)) {
    out.push(s.title.toUpperCase());
    for (const [k, v] of s.rows) out.push(`- ${k}: ${v.split("\n").join("\n    ")}`);
    out.push("");
  }
  out.push(`Attached: onboarding.json (full submission) and intake-prefill.json (load into the intake form)${p.tax_forms.length ? `, plus the merchant’s ${p.tax_forms.map((x) => x.form).join(" and ")}.` : "."}`);
  return out.join("\n");
}

export const escHtml = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const safeUrl = (u) => (/^https:\/\/[^\s"'<>]+$/.test(String(u || "")) ? u : "");

// Renders every section up front and returns a function that only appends the file links. The handler
// calls this before uploading anything, so a rendering problem can't leave orphaned files in Drive.
export function prepareDocHtml(p) {
  const F = "font-family:Manrope,Arial,Helvetica,sans-serif;";
  const cell = "font-size:9.5pt;padding:6px 8px;border:1px solid #dde2df;vertical-align:top;";
  const h2 = (t) => `<h2 style="${F}font-size:14pt;font-weight:700;color:#0b0f0f;margin:20px 0 4px">${escHtml(t)}</h2>`;
  let html = `<p style="${F}font-size:9pt;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#00878e;margin:0 0 6px">OpenBorder · Merchant onboarding</p>`
    + `<h1 style="${F}font-size:22pt;font-weight:700;color:#0b0f0f;margin:0">${escHtml(p.brand_name)}</h1>`
    + `<p style="${F}font-size:9pt;color:#67706f;margin:6px 0 0">Submitted through the merchant onboarding form on ${escHtml(new Date(p.submitted_at).toUTCString())}</p>`;
  for (const s of sections(p)) {
    html += h2(s.title) + `<table style="width:100%;border-collapse:collapse;margin:6px 0 4px;${F}">`
      + s.rows.map(([k, v]) => `<tr><td style="${cell}width:38%;background:#f6f8f6;color:#3c4544;font-weight:700">${escHtml(k)}</td><td style="${cell}color:#0b0f0f">${escHtml(v).replace(/\n/g, "<br>")}</td></tr>`).join("")
      + `</table>`;
  }
  const title = escHtml(p.brand_name);
  return (links = []) => {
    const files = links.filter((l) => safeUrl(l.url));
    const list = files.length ? h2("Files") + `<ul style="${F}">` + files.map((l) => `<li style="font-size:9.5pt"><a href="${escHtml(l.url)}">${escHtml(l.label)}</a></li>`).join("") + `</ul>` : "";
    return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body style="${F}">${html}${list}</body></html>`;
  };
}
export const docHtml = (p, links = []) => prepareDocHtml(p)(links);

// Slack mrkdwn has no backslash escape, so the formatting characters are swapped for their full-width forms.
// &, < and > become entities, which stops <!channel>, <!here>, <@user> and <url|text> from being parsed.
export const slackEscape = (s) => cleanLine(s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/\*/g, "＊").replace(/_/g, "＿").replace(/~/g, "～").replace(/`/g, "｀");

export function slackMessage(p, docUrl) {
  const e = slackEscape, main = p.contacts.main, m = p.markets;
  const url = /^https:\/\/(docs|drive)\.google\.com\/[^\s<>|]*$/.test(String(docUrl || "")) ? docUrl : "";
  const lines = [
    `:inbox_tray: *New merchant onboarding form: ${e(p.brand_name)}*`,
    [`Platform: ${e(PLATFORMS[p.platform])}${p.shopify_plan ? ` (${e(p.shopify_plan)})` : ""}`,
      m.launch.length ? `Launch markets: ${e(names(m.launch))}` : "",
      m.test_order_market ? `Test order in ${e(countryName(m.test_order_market))}` : ""].filter(Boolean).join(" · "),
    main.name ? `Main contact: ${e(main.name)}${main.email ? ` (${e(main.email)})` : ""}` : "",
    p.tax_forms.length ? `Tax form: ${e(p.tax_forms.map((x) => TAX_FORMS[x.field] || x.form).join(", "))}` : "",
    url ? `<${url}|Open the onboarding doc>` : "",
  ].filter(Boolean);
  return { text: lines.join("\n") };
}
