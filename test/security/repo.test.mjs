import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "smol-toml";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const read = (p) => readFileSync(path.join(ROOT, p), "utf8");
const walk = (dir) => readdirSync(path.join(ROOT, dir)).flatMap((f) => {
  const rel = path.join(dir, f);
  return statSync(path.join(ROOT, rel)).isDirectory() ? walk(rel) : [rel];
});
const SOURCE_DIRS = ["public", "netlify", "shared", "scripts"];
const sourceFiles = () => [...SOURCE_DIRS.flatMap(walk), "README.md", ".env.example", "netlify.toml"].filter((f) => !f.endsWith("schema.js"));

test("netlify.toml publishes only public/ and sets the security headers", () => {
  const conf = parse(read("netlify.toml"));
  assert.equal(conf.build.publish, "public");
  assert.equal(conf.build.functions, "netlify/functions");
  const all = conf.headers.find((h) => h.for === "/*").values;
  assert.equal(all["Content-Security-Policy"], "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
  assert.equal(all["X-Content-Type-Options"], "nosniff");
  assert.equal(all["Referrer-Policy"], "same-origin");
  assert.equal(all["X-Frame-Options"], "DENY");
  assert.equal(conf.headers.find((h) => h.for === "/.netlify/functions/*").values["Cache-Control"], "no-store");
});

test("dead and duplicate files are gone", () => {
  for (const f of ["netlify/functions/new onboarding form.html", "submit-onboarding.mjs", "index.html"]) assert.equal(existsSync(path.join(ROOT, f)), false, f);
  assert.deepEqual(readdirSync(path.join(ROOT, "netlify/functions")), ["submit-onboarding.mjs"]);
});

test("public/ has no inline scripts or third-party assets, so the CSP holds", () => {
  const html = read("public/index.html");
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/);
  assert.doesNotMatch(html, /\son[a-z]+=/i);
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/);
  assert.doesNotMatch(read("public/styles.css"), /@import|url\(\s*["']?https?:/);
  assert.doesNotMatch(read("public/app.js"), /\beval\(|new Function|\son[a-z]+=["']/);
});

test("no internal names, prototypes or dead integrations in shipped files", () => {
  const banned = [/Gowtham/i, /ob-external-onboarding-flow-v2/i, /tam\.openborderx\.com/i, /portless/i, /window\.claude/, /\bMSA\b/, /msa[-_ ]?extract/i, /Daily Greens/i, /allowFileDiscovery/];
  for (const f of sourceFiles()) {
    const text = read(f);
    for (const re of banned) assert.doesNotMatch(text, re, `${f} matches ${re}`);
  }
});

test("Drive code never touches sharing permissions and uses the drive.file scope", () => {
  const files = walk("netlify").map(read).join("\n");
  assert.doesNotMatch(files, /permissions|"domain"|type:\s*["']domain/);
  assert.match(files, /auth\/drive\.file"/);
  assert.doesNotMatch(files, /auth\/drive"/);
});

test(".env.example documents every variable the function reads", () => {
  const used = new Set();
  for (const f of walk("netlify")) for (const m of read(f).matchAll(/v\(env, "([A-Z0-9_]+)"\)|int\(env, "([A-Z0-9_]+)"|env\.([A-Z0-9_]+)/g)) used.add(m[1] || m[2] || m[3]);
  const documented = new Set([...read(".env.example").matchAll(/^([A-Z0-9_]+)=/gm)].map((m) => m[1]));
  for (const k of used) assert.ok(documented.has(k), `${k} missing from .env.example`);
});

test("the function never reads caller-supplied subject, body or bot_tasks", () => {
  const fn = read("netlify/functions/submit-onboarding.mjs");
  assert.doesNotMatch(fn, /body\.(subject|body|bot_tasks|text|html)/);
});
