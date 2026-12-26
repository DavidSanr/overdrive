// A torrent result the player picked: the magnet goes to the saved debrid account, which fetches it
// on its own servers and answers a direct link; that link becomes a queue job like any other file.
// Overdrive runs no torrent client, so a magnet is only ever as good as the account behind it.
import { addLink } from './link-download.js';
import { premiumize, realdebrid, torbox } from './download-services.js';
import { createPremiumize } from './premiumize.js';
import { createRealDebrid } from './realdebrid.js';
import { createTorbox } from './torbox.js';

  // The order the account is asked in: Real-Debrid first (the deepest cache in practice), TorBox
  // second, Premiumize last. Each is tried only when its key or token is saved.
  function servicesFor(http) {
    const list = [];
    const realdebridKey = realdebrid();
    if (realdebridKey) list.push({ name: "Real-Debrid", client: () => createRealDebrid({ http, key: realdebridKey }) });
    const torboxKey = torbox();
    if (torboxKey) list.push({ name: "TorBox", client: () => createTorbox({ http, key: torboxKey }) });
    const premiumizeKey = premiumize();
    if (premiumizeKey) list.push({ name: "Premiumize", client: () => createPremiumize({ http, key: premiumizeKey }) });
    return list;
  }

  var hasService = (http) => servicesFor(http).length > 0;

  /**
   * Prepares a magnet through the first account that takes it and resolves to what addLink() needs:
   * { url, filename, sizeBytes, service }. A refusal falls through to the next account, and the
   * last failure is rethrown with every account's own reason.
   */
  async function prepareTorrent(magnet, { http, signal, onProgress } = {}) {
    const list = servicesFor(http);
    if (!list.length) throw new Error("No debrid account is set up. Add one in the download settings first.");
    const failures = [];
    for (const service of list) {
      if (signal?.aborted) throw new Error("Cancelled.");
      try {
        console.log(`[torrents] preparing the magnet through ${service.name}`);
        const prepared = await service.client().prepare(magnet, {
          signal,
          onProgress: (report) => onProgress?.({ ...report, service: service.name })
        });
        if (!prepared?.url) throw new Error(`${service.name} gave no download link.`);
        return { ...prepared, service: service.name };
      } catch (error) {
        if (signal?.aborted) throw error;
        console.log(`[torrents] ${service.name} could not prepare it: ${error.message}`);
        failures.push(`${service.name}: ${error.message}`);
      }
    }
    throw new Error(failures.join(" · "));
  }

  /** Queues a prepared magnet's file on the chosen drive; the row is the release's own name. */
  function addTorrent(queue, prepared, root2) {
    return addLink(queue, { url: prepared.url, filename: prepared.filename, sizeBytes: prepared.sizeBytes, title: prepared.filename, root: root2 });
  }

export { addTorrent, hasService, prepareTorrent, servicesFor };
