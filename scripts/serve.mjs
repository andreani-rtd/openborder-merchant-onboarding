// Local dev server: serves public/ with the headers from netlify.toml and runs the submit function.
// Usage: npm run dev   (reads .env if present; PORT defaults to 8888)
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse } from "smol-toml";
import { createHandler } from "../netlify/functions/submit-onboarding.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUBLIC = path.join(ROOT, "public");
const FUNCTION_PATH = "/.netlify/functions/submit-onboarding";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

function loadDotEnv(file = path.join(ROOT, ".env")) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return out;
}

const globToRe = (g) => new RegExp(`^${g.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);

export function netlifyHeaders() {
  const conf = parse(readFileSync(path.join(ROOT, "netlify.toml"), "utf8"));
  const rules = (conf.headers || []).map((h) => ({ re: globToRe(h.for), values: h.values }));
  return (pathname) => Object.assign({}, ...rules.filter((r) => r.re.test(pathname)).map((r) => r.values));
}

export async function startServer({ port = 8888, host = "127.0.0.1", env, deps = {} } = {}) {
  const headersFor = netlifyHeaders();
  const handler = createHandler({ env: env ?? { ...loadDotEnv(), ...process.env }, ...deps });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const send = (status, headers, body) => { res.writeHead(status, { ...headersFor(url.pathname), ...headers }); res.end(body); };
    try {
      if (url.pathname === FUNCTION_PATH) {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const r = await handler(new Request(url, {
          method: req.method,
          headers: Object.entries(req.headers).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]])),
          body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
        }), { ip: req.socket.remoteAddress });
        return send(r.status, Object.fromEntries(r.headers), Buffer.from(await r.arrayBuffer()));
      }
      if (!["GET", "HEAD"].includes(req.method)) return send(405, { Allow: "GET, HEAD" }, "");
      let file = path.normalize(path.join(PUBLIC, decodeURIComponent(url.pathname)));
      if (!file.startsWith(PUBLIC)) return send(404, {}, "Not found");
      if (existsSync(file) && (await stat(file)).isDirectory()) file = path.join(file, "index.html");
      if (!existsSync(file)) return send(404, { "Content-Type": "text/plain" }, "Not found");
      send(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" }, req.method === "HEAD" ? "" : await readFile(file));
    } catch (err) {
      console.error(err);
      send(500, { "Content-Type": "text/plain" }, "Server error");
    }
  });
  await new Promise((resolve) => server.listen(port, host, resolve));
  const { port: actual } = server.address();
  return { server, url: `http://${host}:${actual}`, close: () => new Promise((r) => server.close(r)) };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const { url } = await startServer({ port: Number(process.env.PORT) || 8888 });
  console.log(`Onboarding form running at ${url}/?code=<ONBOARDING_ACCESS_CODE>`);
}
