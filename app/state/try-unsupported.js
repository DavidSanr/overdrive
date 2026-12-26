import { useEffect, useState } from 'react';
import { loadList, saveList } from './saved.js';

  // Whether a link is offered to the saved debrid accounts even when the service's own host list
  // says it cannot take it (unsupported, marked down, or over TorBox's per-link cap). The lists are
  // updated by hand and trail the hosts, and a service does convert a link it lists as down more
  // often than not, so the attempt is often the only difference between a conversion and the
  // browser. Off by default: a host no account supports costs one refused call before its page.
  // Kept in settings.json beside the speed limit.
  var SETTINGS = "settings.json";
  var saved = loadList(SETTINGS, "settings").tryUnsupportedHosts === true;
  var listeners = /* @__PURE__ */ new Set();
  var triesUnsupported = () => loadList(SETTINGS, "settings").tryUnsupportedHosts === true;
  function setTryUnsupported(on) {
    saved = Boolean(on);
    const { tryUnsupportedHosts: _old, ...settings } = loadList(SETTINGS, "settings");
    saveList(SETTINGS, "settings", saved ? { ...settings, tryUnsupportedHosts: true } : settings);
    for (const listener of listeners) listener(saved);
  }
  function useTryUnsupported() {
    const [on, setOn] = (0, useState)(saved);
    (0, useEffect)(() => {
      listeners.add(setOn);
      return () => {
        listeners.delete(setOn);
      };
    }, []);
    return on;
  }

export { setTryUnsupported, triesUnsupported, useTryUnsupported };
