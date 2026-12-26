// ../pub-game-store/native/state/torrent-search.js
// The app queries public sources directly over HTTPS and assembles magnets locally, without a
// separate search server or torrent client.

// The open trackers a found hash joins; any client that takes the magnet announces to these.
var TRACKERS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.tracker.cl:1337/announce",
  "udp://open.demonii.com:1337/announce",
  "udp://exodus.desync.com:6969/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://tracker.dler.org:6969/announce"
];

function magnetFrom(hash, name, trackers = TRACKERS) {
  const xt = `magnet:?xt=urn:btih:${String(hash).toLowerCase()}`;
  const dn = name ? `&dn=${encodeURIComponent(String(name))}` : "";
  const tr = trackers.map((tracker) => `&tr=${encodeURIComponent(tracker)}`).join("");
  return xt + dn + tr;
}

// What the seeds hint about the wait before any byte moves: nobody knows the real speed until
// the download runs, so the tab says "likely", from the swarm's size alone.
function speedClass(seeds) {
  if (seeds >= 20) return "high";
  if (seeds >= 5) return "medium";
  return "low";
}

var ZERO_HASH = "0".repeat(40);
var PLAYSTATION_CATEGORY = 403;
var PS4_OR_PS5 = /(?:^|[^a-z0-9])(?:ps[ ._-]*[45]|play[ ._-]*station[ ._-]*[45]|(?:cusa|ppsa)[0-9]{5})(?=$|[^a-z0-9])/i;
var PC_RELEASE = /(?:^|[^a-zа-яё0-9])(?:pc|windows|win(?:32|64)|steam|gog|fitgirl|dodi|shadps4|rpcs[345]|r[ ._-]*g[ ._-]*mechanics|р[ ._-]*г[ ._-]*механик[аи]?)(?=$|[^a-zа-яё0-9])/i;

// One apibay entry, or null for the "No results returned" sentinel and anything malformed.
function apibayEntry(entry, source) {
  // Some mirrors ignore the category parameter, and PlayStation groups all generations.
  if (String(entry?.category ?? "") !== String(PLAYSTATION_CATEGORY)) return null;
  const title = String(entry?.name ?? "").trim();
  if (!PS4_OR_PS5.test(title) || PC_RELEASE.test(title)) return null;
  const hash = String(entry?.info_hash ?? "").toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(hash) || hash === ZERO_HASH) return null;
  const id = String(entry?.id ?? "");
  return {
    hash,
    title,
    size: Number(entry.size) || 0,
    seeds: Number(entry.seeders) || 0,
    peers: Number(entry.leechers) || 0,
    added: Number(entry.added) * 1e3 || 0,
    magnet: magnetFrom(hash, title),
    source: source.id,
    sourceName: source.name,
    page: id && id !== "0" ? `https://thepiratebay.org/description.php?id=${id}` : ""
  };
}

var APIBAY = ["https://apibay.org"];

// The Pirate Bay's API mirror: one GET, a JSON array back, seeders and leechers included.
// `baseUrls` are tried in order, so a blocked or down mirror falls through to the next.
function createApibaySource({ http, baseUrls = APIBAY } = {}) {
  if (!http) throw new Error("apibay needs the console's Http.");
  const source = { id: "apibay", name: "The Pirate Bay" };
  async function search(query, { signal } = {}) {
    let failure = null;
    for (const base of baseUrls) {
      if (signal?.aborted) throw new Error("Cancelled.");
      try {
        const response = await http.request(`${base}/q.php?q=${encodeURIComponent(query)}&cat=${PLAYSTATION_CATEGORY}`, {
          signal,
          maxBytes: 4 * 1024 * 1024,
          headers: { Accept: "application/json" }
        });
        if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
        const body = await response.json();
        if (!Array.isArray(body)) throw new Error("Invalid response from The Pirate Bay.");
        return body.map((entry) => apibayEntry(entry, source)).filter(Boolean);
      } catch (error2) {
        if (signal?.aborted) throw error2;
        failure = error2;
      }
    }
    throw failure ?? new Error("The Pirate Bay did not answer.");
  }
  return { ...source, search };
}

var SOLID_GAMES_CATEGORY = 1;
var SOLID_PS5_SUBCATEGORY = 11;

// One SolidTorrents row, or null for the no-results sentinel and anything malformed.
function solidEntry(row, source) {
  const title = String(row?.title ?? "").trim();
  if (!title || PC_RELEASE.test(title)) return null;
  // Its own PS5 mark counts even when the title carries no label.
  if (!PS4_OR_PS5.test(title) && Number(row.subCategory) !== SOLID_PS5_SUBCATEGORY) return null;
  const hash = String(row.infohash ?? "").toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(hash) || hash === ZERO_HASH) return null;
  return {
    hash,
    title,
    size: Number(row.size) || 0,
    seeds: Number(row.seeders) || 0,
    peers: Number(row.leechers) || 0,
    added: Date.parse(row.createdAt) || Date.parse(row.updatedAt) || 0,
    magnet: magnetFrom(hash, title),
    source: source.id,
    sourceName: source.name,
    page: ""
  };
}

// The site moved its API to Bitsearch and redirects there; the old name stays as a mirror, since
// both speak the same JSON.
var SOLIDTORRENTS = ["https://bitsearch.eu", "https://solidtorrents.to"];

// A wait that cancelling the search ends early.
var pause = (ms, signal) => new Promise((resolve2) => {
  const finish = () => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", finish);
    resolve2();
  };
  const timer = setTimeout(finish, ms);
  signal?.addEventListener("abort", finish);
  if (signal?.aborted) finish();
});

// Bitsearch's JSON API (SolidTorrents' engine, same path), no key needed. It rate-limits hard,
// so a 429 gets one later retry.
function createSolidtorrentSource({ http, baseUrls = SOLIDTORRENTS, retryMs = 1500 } = {}) {
  if (!http) throw new Error("Bitsearch needs the console's Http.");
  const source = { id: "bitsearch", name: "Bitsearch" };
  async function search(query, { signal } = {}) {
    let failure = null;
    for (const base of baseUrls) {
      if (signal?.aborted) throw new Error("Cancelled.");
      try {
        const request = () => http.request(`${base}/api/v1/search?q=${encodeURIComponent(query)}&category=${SOLID_GAMES_CATEGORY}`, {
          signal,
          maxBytes: 4 * 1024 * 1024,
          headers: { Accept: "application/json" }
        });
        let response = await request();
        if (response.status === 429) {
          await pause(retryMs, signal);
          if (signal?.aborted) throw new Error("Cancelled.");
          response = await request();
        }
        if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
        const body = await response.json();
        if (!Array.isArray(body?.results)) throw new Error("Invalid response from Bitsearch.");
        return body.results.map((row) => solidEntry(row, source)).filter(Boolean);
      } catch (error2) {
        if (signal?.aborted) throw error2;
        failure = error2;
      }
    }
    throw failure ?? new Error("Bitsearch did not answer.");
  }
  return { ...source, search };
}

// Every source answers the same query; the lists merge by hash (the same swarm, whichever site
// named it), the strongest seeds win, and a source that failed is a line under the results, not
// a failed search.
function createTorrentSearch({ sources }) {
  const list = (sources ?? []).filter(Boolean);
  async function search(query, { signal } = {}) {
    const text = String(query ?? "").trim();
    if (!text) return { results: [], errors: [] };
    const settled = await Promise.allSettled(list.map(async (source) => {
      const results = await source.search(text, { signal });
      if (!Array.isArray(results)) throw new Error("Invalid search results.");
      return results;
    }));
    const byHash = /* @__PURE__ */ new Map();
    const errors = [];
    settled.forEach((outcome, index) => {
      if (outcome.status === "rejected") {
        errors.push({ source: list[index].id, sourceName: list[index].name, message: outcome.reason?.message ?? String(outcome.reason) });
        return;
      }
      for (const result of outcome.value) {
        const known = byHash.get(result.hash);
        if (!known || result.seeds > known.seeds) byHash.set(result.hash, result);
      }
    });
    const results = [...byHash.values()].sort((a, b) => b.seeds - a.seeds || b.peers - a.peers || b.size - a.size || a.title.localeCompare(b.title));
    return { results, errors };
  }
  return { sources: list, search };
}

export { TRACKERS, createApibaySource, createSolidtorrentSource, createTorrentSearch, magnetFrom, speedClass };
