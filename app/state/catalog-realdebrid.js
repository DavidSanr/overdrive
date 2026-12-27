import { createRealDebrid } from './realdebrid.js';
import { refreshRealDebrid } from './device-login.js';
import { webURL } from './download-sources.js';
import { TORBOX_ONLY_HOSTS } from './catalog-torbox.js';
import { triesUnsupported } from './try-unsupported.js';

function createCatalogRealDebridResolver({ http, getSettings, saveSettings, fallback, tryUnsupported = triesUnsupported,
  now = Date.now, log = message => console.log(message), createClient }) {
  let cached = {}, expires = 0, cachedKey;

  function client(settings) {
    if (createClient) return createClient(settings);
    const renew = settings.realdebridRefresh && settings.realdebridClient && settings.realdebridSecret
      ? async ({ signal }) => {
        const token = await refreshRealDebrid({ http, client: settings.realdebridClient,
          secret: settings.realdebridSecret, refresh: settings.realdebridRefresh, signal });
        saveSettings(token);
        return token;
      } : null;
    return createRealDebrid({ http, key: settings.realdebrid, renew,
      expiresAt: Number(settings.realdebridExpires) || 0 });
  }

  async function resolve(release, context = {}) {
    const settings = getSettings();
    if (context.catalog && !settings.realdebrid) log('[realdebrid-auto] no Real-Debrid token saved; using the original source');
    if (!context.catalog || !settings.realdebrid || context.directURL || release.manifestUrl ||
        release.headers && Object.keys(release.headers).length) return fallback.resolve(release, context);
    const url = release.browserUrl || release.url;
    let host, service;
    try {
      host = webURL(url).host;
      service = client(settings);
      if (cachedKey !== settings.realdebrid || now() >= expires) {
        const rows = await service.hosts({ signal: context.signal });
        if (!rows || typeof rows !== 'object' || Array.isArray(rows)) throw new Error('Invalid host list');
        cached = rows; cachedKey = settings.realdebrid; expires = now() + 5 * 60e3;
      }
      const domain = Object.keys(cached).find(value => /^[a-z0-9][a-z0-9.-]*\.[a-z0-9]+$/.test(value) &&
        (host === value || host.endsWith(`.${value}`)));
      const listed = domain && cached[domain]?.supported === 1 && cached[domain]?.status === 'up';
      // The list trails the hosts, and a domain it marks down is often converted anyway: with the
      // setting on, the attempt is made for both, and a refusal falls back like any other.
      if (!listed && !tryUnsupported())
        return fallback.resolve(release, context);
      // The hosts only TorBox covers (a page nothing without a browser passes) are left to it: an
      // attempt here would just be refused first, since Real-Debrid's list carries none of them.
      if (!listed && settings.torbox && TORBOX_ONLY_HOSTS.some(value => host === value || host.endsWith(`.${value}`))) {
        log(`[realdebrid-auto] ${host} needs TorBox, which is set up; leaving it there`);
        return fallback.resolve(release, context);
      }
      if (!listed)
        log(`[realdebrid-auto] ${host} is ${domain ? 'not supported or down' : 'not in the list'} at Real-Debrid; trying it anyway`);
    } catch (error) {
      if (context.signal?.aborted || error.name === 'AbortError') throw error;
      cached = {}; cachedKey = settings.realdebrid; expires = now() + 30e3;
      log('[realdebrid-auto] Host list unavailable; using the original source');
      return fallback.resolve(release, context);
    }
    try {
      log(`[realdebrid-auto] Preparing ${host} through Real-Debrid`);
      context.onProgress?.({ service: 'Real-Debrid', progress: 0 });
      const prepared = await service.prepare(url, { signal: context.signal });
      webURL(prepared.url);
      log(`[realdebrid-auto] ${host} converted through Real-Debrid`);
      return { url: prepared.url, rejectHtml: true, viaRealDebrid: true,
        ...(Number.isSafeInteger(prepared.sizeBytes) && prepared.sizeBytes > 0
          ? { expectedBytes: prepared.sizeBytes } : {}) };
    } catch (error) {
      if (context.signal?.aborted || error.name === 'AbortError') throw error;
      log(`[realdebrid-auto] Conversion failed for ${host}; using the original source`);
    } finally {
      context.onProgress?.(null);
    }
    return fallback.resolve(release, context);
  }
  return { resolve };
}

export { createCatalogRealDebridResolver };
