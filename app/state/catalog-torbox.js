// Automatically prepare supported catalog hosts through the user's saved TorBox
// account. A failed/offline service leaves the original source available.
import { createTorbox } from './torbox.js';
import { webURL } from './download-sources.js';
import { triesUnsupported } from './try-unsupported.js';

const HOSTERS = 'https://api.torbox.app/v1/api/webdl/hosters';
const HOST_TTL = 5 * 60e3;
// Their own pages ask for a browser check the app cannot pass: TorBox is the only path to the file,
// so these convert whenever TorBox lists them as up, whatever the tryUnsupported setting says.
const ALWAYS = ['vikingfile.com', 'vikingf1le.us.to', 'vik1ngfile.site', 'buzzheavier.com', 'bzzhr.to', 'bzzhr.co', 'akirabox.to', 'akirabox.com'];

// Some catalog links use a mirror of the host; the list names the canonical one.
var ALIASES = { 'vik1ngf1le.online': 'vikingfile.com', 'vik1ngfile.com': 'vikingfile.com', 'datanodes.co': 'datanodes.to', 'ts.buzzheavier.com': 'buzzheavier.com' };

function matchingHost(rows, host) {
  host = ALIASES[host] ?? host;
  return rows.find(row => Array.isArray(row?.domains) && row.domains.some(value => {
    if (typeof value !== 'string') return false;
    const domain = value.toLowerCase();
    return /^[a-z0-9][a-z0-9.-]*\.[a-z0-9]+$/.test(domain) &&
      (host === domain || host.endsWith(`.${domain}`));
  }));
}

/** TorBox caps each file host's link size apart from the plan's own limit, and publishes the cap as per_link_size_limit. */
function overLinkLimit(entry, sizeBytes) {
  const limit = entry?.per_link_size_limit;
  return Number.isSafeInteger(limit) && limit > 0 && Number.isSafeInteger(sizeBytes) && sizeBytes > limit ? limit : 0;
}

/** TorBox's createwebdownload answers "File size too big." when the file is over the host or plan limit. */
const TOO_BIG = /size too big/i;

function createCatalogTorboxResolver({ http, getKey, fallback, now = Date.now, tryUnsupported = triesUnsupported,
  createClient = key => createTorbox({ http, key }), log = message => console.log(message) }) {
  let cached = [], expires = 0;

  async function hosters(signal) {
    if (now() < expires) return cached;
    const response = await http.request(HOSTERS, { signal, maxBytes: 1024 * 1024 });
    if (response.status < 200 || response.status >= 300) throw new Error('Host list unavailable');
    const body = JSON.parse(await response.text());
    if (!body?.success || !Array.isArray(body.data)) throw new Error('Invalid host list');
    cached = body.data;
    expires = now() + HOST_TTL;
    return cached;
  }

  /** Reports the skip before the host's own resolver runs, since that one may throw to ask for the browser. */
  function skipped(release, context, skip) {
    context.onTorboxSkip?.(skip);
    // The row says why as well: a toast is easy to miss and the log needs a PC.
    if (skip?.reason) context.onNotice?.(`TorBox: ${skip.reason} (${skip.host})`);
    return fallback.resolve(release, context);
  }

  async function resolve(release, context = {}) {
    const key = getKey();
    if (context.catalog && !key) log('[torbox-auto] no TorBox key saved; using the original source');
    // Captured/manual links and split manifests retain their explicit route.
    if (!context.catalog || !key || context.directURL || release.manifestUrl ||
        release.headers && Object.keys(release.headers).length) return fallback.resolve(release, context);
    // Tells the source resolver an account exists, so its browser message does not ask for one.
    context = { ...context, torbox: true };
    const url = release.browserUrl || release.url;
    let host, entry, always;
    try {
      host = webURL(url).host;
      entry = matchingHost(await hosters(context.signal), host);
      const listed = Boolean(entry) && entry.status === true;
      always = listed && Boolean(matchingHost([{ domains: ALWAYS }], host));
      // The published list trails the hosts, and a domain marked down often works anyway: with the
      // setting on, the attempt is made for both, and a refusal is reported like any other failure.
      if (!listed && !tryUnsupported()) {
        if (!entry) return fallback.resolve(release, context);
        log(`[torbox-auto] ${host} is offline at TorBox; using the original source`);
        return skipped(release, context, { reason: 'offline', host });
      }
      if (!listed)
        log(`[torbox-auto] ${host} is ${entry ? 'offline' : 'not in the list'} at TorBox; trying it anyway`);
    } catch (error) {
      if (context.signal?.aborted || error.name === 'AbortError') throw error;
      // Back off after an outage instead of querying the API for every catalog row.
      cached = []; expires = now() + 30e3;
      log('[torbox-auto] Host list unavailable; using the original source');
      return fallback.resolve(release, context);
    }
    const limitBytes = overLinkLimit(entry, release.sizeBytes);
    if (limitBytes && !tryUnsupported()) {
      log(`[torbox-auto] ${host} links are limited to ${limitBytes} bytes at TorBox and this file is ${release.sizeBytes}; using the original source`);
      return skipped(release, context, { reason: 'size', host, limitBytes });
    }
    if (limitBytes) log(`[torbox-auto] ${host} links are limited to ${limitBytes} bytes at TorBox; trying the ${release.sizeBytes} byte file anyway`);
    if (always) log(`[torbox-auto] ${host} needs the browser on its own; converting through TorBox`);
    let reason = 'failed';
    try {
      log(`[torbox-auto] Preparing ${host} through TorBox`);
      context.onProgress?.({ service: 'TorBox', progress: 0 });
      const prepared = await createClient(key).prepare(url, {
        signal: context.signal,
        onProgress: report => context.onProgress?.({ ...report, service: 'TorBox' }),
      });
      // Validate the result without changing the catalog release, its identity,
      // archive password, hashes, or the selected storage location.
      webURL(prepared.url);
      log(`[torbox-auto] ${host} converted through TorBox`);
      return { url: prepared.url, rejectHtml: true, viaTorbox: true,
        ...(Number.isSafeInteger(prepared.sizeBytes) && prepared.sizeBytes > 0
          ? { expectedBytes: prepared.sizeBytes } : {}) };
    } catch (error) {
      if (context.signal?.aborted || error.name === 'AbortError') throw error;
      // Never log API errors/URLs here: their text can contain the user's key.
      if (TOO_BIG.test(error?.message || '')) reason = 'size';
      log(`[torbox-auto] Conversion failed for ${host}${reason === 'size' ? ' (file too big)' : ''}; using the original source`);
    } finally {
      context.onProgress?.(null);
    }
    return skipped(release, context, { reason, host });
  }

  return { resolve };
}

export { ALWAYS as TORBOX_ONLY_HOSTS, createCatalogTorboxResolver, matchingHost };
