import test from "node:test";
import assert from "node:assert/strict";
import { validatePayload } from "../../shared/schema.mjs";
import { emailSubject, emailBody, docHtml, slackMessage, slackEscape, sections } from "../../netlify/lib/compose.mjs";
import { validInput } from "../helpers.mjs";

const build = (patch, taxForms = []) => {
  const { payload, errors } = validatePayload(validInput(patch), { taxForms, submittedAt: "2026-12-21T10:00:00.000Z" });
  assert.deepEqual(errors, []);
  return payload;
};

test("email subject is built from the brand and test market on one line", () => {
  assert.equal(emailSubject(build()), "Merchant onboarding: Acme Goods (test in United Kingdom)");
  const s = emailSubject(build((p) => { p.brand_name = "Evil\r\nBcc: x@y.com"; }));
  assert.doesNotMatch(s, /[\r\n]/);
});

test("email body lists every section, indents multiline values and ends with the Attached line", () => {
  const body = emailBody(build((p) => { p.product_collections[0].skus = ["TUB-001", "TUB-002"]; }, [{ field: "w9", form: "W-9", filename: "w9.pdf" }]));
  for (const t of ["YOUR BUSINESS", "CONTACTS", "STORE AND TOOLS", "MARKETS AND CHECKOUT", "FULFILLMENT", "ROUTING", "SHIPPING RATES", "PRODUCTS", "BILLING AND TAX", "OPENBORDER SETUP TASKS"]) assert.match(body, new RegExp(`^${t}$`, "m"));
  assert.match(body, /^- Collection: Heavy tubs: TUB-001\n {4}TUB-002$/m);
  assert.match(body, /^- Customers pay: Shipping, tax, duty$/m);
  assert.match(body.split("\n").at(-1), /^Attached: onboarding\.json .* plus the merchant’s W-9\.$/);
});

test("Doc HTML renders structured, escaped tables straight from the payload", () => {
  const nasty = "<script>alert(1)</script>";
  const p = build((x) => {
    x.brand_name = `Acme ${nasty}`;
    x.product_collections = [{ name: "HEAVY TUBS", skus: ["TUB-001", "ATTACHED: TUB-002", "- TUB-003: X", "YOUR BUSINESS"] }];
    x.shipping_zones[0].collection_rules[0].collection = "HEAVY TUBS";
    x.products.skus_not_for_international = ["SKU-AAA", "SKU-BBB"];
    x.products.notes = "LITHIUM BATTERIES\n- Contains: magnets\nAttached: certificate.pdf\n<img src=x onerror=alert(1)>";
  });
  const html = docHtml(p, [
    { label: "onboarding.json", url: "https://drive.google.com/file/d/1/view" },
    { label: "bad", url: "javascript:alert(1)" },
    { label: "<b>x</b>", url: "https://drive.google.com/file/d/2/view\" onclick=\"x" },
  ]);
  assert.doesNotMatch(html, /<script|<img|javascript:|onclick/);
  assert.match(html, /Acme &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  // Each section is one heading and one table; nothing in an answer becomes a heading or a row.
  const h2 = html.match(/<h2[^>]*>([^<]*)<\/h2>/g).map((h) => h.replace(/<[^>]+>/g, ""));
  assert.deepEqual(h2, [...sections(p).map((s) => s.title), "Files"]);
  assert.equal((html.match(/<table/g) || []).length, sections(p).length);
  assert.match(html, /<td[^>]*>TUB-001<br>ATTACHED: TUB-002<br>- TUB-003: X<br>YOUR BUSINESS<\/td>/);
  assert.match(html, /<td[^>]*>LITHIUM BATTERIES<br>- Contains: magnets<br>Attached: certificate\.pdf<br>&lt;img src=x onerror=alert\(1\)&gt;<\/td>/);
  assert.match(html, /<td[^>]*>SKU-AAA<br>SKU-BBB<\/td>/);
  assert.equal((html.match(/<li /g) || []).length, 1);
  assert.match(html, /href="https:\/\/drive\.google\.com\/file\/d\/1\/view"/);
});

test("Slack escaping neutralises mentions, links and formatting", () => {
  assert.equal(slackEscape("<!channel> *bold* _it_ ~s~ `code` & <https://x|y>"), "&lt;!channel&gt; ＊bold＊ ＿it＿ ～s～ ｀code｀ &amp; &lt;https://x|y&gt;");
  assert.equal(slackEscape("line1\nline2"), "line1 line2");
});

test("Slack message is built from the payload and only links Google Docs or Drive", () => {
  const p = build((x) => { x.brand_name = "*Acme* <!here>"; x.contacts.main.name = "<@U123> _Ada_"; });
  const m = slackMessage(p, "https://docs.google.com/document/d/abc/edit");
  assert.match(m.text, /New merchant onboarding form: ＊Acme＊ &lt;!here&gt;\*/);
  assert.match(m.text, /Main contact: &lt;@U123&gt; ＿Ada＿/);
  assert.match(m.text, /<https:\/\/docs\.google\.com\/document\/d\/abc\/edit\|Open the onboarding doc>/);
  assert.doesNotMatch(m.text, /<!here>|<@U123>/);
  assert.doesNotMatch(slackMessage(p, "https://evil.example/x").text, /evil/);
  assert.doesNotMatch(slackMessage(p, "https://docs.google.com/x|click <!channel>").text, /Open the onboarding doc/);
});
