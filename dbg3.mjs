import { saveList } from "./app/state/saved.js";
import { createSourceResolver } from "./app/state/download-sources.js";
const PAGE = "https://vikingfile.com/f/DB0FUiavLg";
saveList("settings.json", "settings", { turnstileProvider: "2captcha", turnstileKey: "k" });
const asked = [];
const http = { request: async (url, o = {}) => {
  asked.push((o.method || "GET") + " " + url);
  if (url === PAGE) return { ok: true, status: 200, headers: { "content-type": "text/html" }, text: async () => "<p>no widget</p>" };
  return { ok: true, status: 200, json: async () => ({ status: 1, request: "t" }) };
} };
try { await createSourceResolver({ http }).resolve({ url: PAGE, browserUrl: PAGE }); } catch (e) { console.log("ERR", e.message.slice(0, 40)); }
console.log(asked);
