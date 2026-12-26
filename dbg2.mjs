import { saveList } from "./app/state/saved.js";
import { createSourceResolver } from "./app/state/download-sources.js";
const PAGE = "https://vikingfile.com/f/DB0FUiavLg", FILE = "https://s3.vikingfile.com/a/b.pkg";
saveList("settings.json", "settings", { turnstileProvider: "2captcha", turnstileKey: "k" });
const asked = [];
const http = { request: async (url, o = {}) => {
  asked.push((o.method || "GET") + " " + url);
  if (url === PAGE && o.method === "POST") return { ok: true, status: 200, headers: {}, text: async () => JSON.stringify({ link: FILE }) };
  if (url === PAGE) return { ok: true, status: 200, headers: { "content-type": "text/html" }, text: async () => '<script>turnstile.render("#c",{sitekey:"0xAA"})</script>' };
  if (url.includes("2captcha.com/in.php")) return { ok: true, status: 200, json: async () => ({ status: 1, request: 9 }) };
  if (url.includes("2captcha.com/res.php")) return { ok: true, status: 200, json: async () => ({ status: 1, request: "TOK" }) };
  if (o.method === "HEAD") return { ok: true, status: 200, headers: { "content-type": "binary/octet-stream", "content-length": "5" }, url };
  return { ok: true, status: 200, headers: {} };
} };
try { console.log(await createSourceResolver({ http }).resolve({ url: PAGE, browserUrl: PAGE, format: "binary" })); }
catch (e) { console.log("ERR", e.message); }
console.log(asked);
