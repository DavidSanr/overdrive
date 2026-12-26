import { createSolidtorrentSource } from "./app/state/torrent-search.js";
const answers = [{status: 429}, {body: {results: [{infohash: "a".repeat(40), title: "[PS5] X", subCategory: 11, seeders: 1}]}}];
const calls = [];
const http = { async request(url) {
  calls.push(url);
  const a = answers.shift() ?? {};
  return { status: a.status ?? 200, ok: (a.status ?? 200) < 400, async json() { return a.body ?? {}; }, async text() { return JSON.stringify(a.body ?? {}); } };
} };
const rows = await createSolidtorrentSource({ http, retryMs: 0 }).search("x");
console.log(rows.length, calls);
