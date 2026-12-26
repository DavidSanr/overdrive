// A Cloudflare Turnstile the console cannot compute, solved by a paid service: the page hands a
// sitekey, the service answers the token the site's own script would have produced, and the caller
// posts it back. Both providers are the user's own key and account, kept in settings.json; nothing
// else about it is stored. The solver is the last way to a file, tried only when no debrid account
// could take the link.
import { useEffect, useState } from 'react';
import { loadList, saveList } from './saved.js';

  var SETTINGS = "settings.json";
  // 2Captcha's own "the worker is still on it" answer.
  var NOT_READY = "CAPCHA_NOT_READY";
  var POLL_MS = 5e3;
  var TIMEOUT_MS = 120e3;
  var state = read();
  var listeners = /* @__PURE__ */ new Set();

  function read() {
    const saved = loadList(SETTINGS, "settings");
    return {
      provider: saved.turnstileProvider === "capsolver" ? "capsolver" : "2captcha",
      key: typeof saved.turnstileKey === "string" ? saved.turnstileKey.trim() : ""
    };
  }
  // The headless service and the TV process share the settings file, not this memory.
  function reload() {
    const next = read();
    if (next.provider === state.provider && next.key === state.key) return;
    state = next;
    for (const listener of listeners) listener(state);
  }
  var provider = () => read().provider;
  var key = () => read().key;

  function save(values) {
    const settings = { ...loadList(SETTINGS, "settings") };
    if (values.provider !== undefined) {
      if (!["2captcha", "capsolver"].includes(values.provider)) throw new Error("Unknown captcha service.");
      settings.turnstileProvider = values.provider;
    }
    if (values.key !== undefined) {
      const text = String(values.key ?? "").trim();
      if (text) settings.turnstileKey = text;
      else delete settings.turnstileKey;
    }
    saveList(SETTINGS, "settings", settings);
    reload();
  }
  var setProvider = (value) => save({ provider: value });
  var setKey = (value) => save({ key: value });

  function useTurnstile() {
    const [current, setCurrent] = (0, useState)(state);
    (0, useEffect)(() => {
      listeners.add(setCurrent);
      setCurrent(state);
      return () => {
        listeners.delete(setCurrent);
      };
    }, []);
    return current;
  }

  var masked = (value) => value ? `${value.slice(0, 4)}…${value.slice(-4)}` : "";

  // The page's own sitekey, from the widget it renders: `data-sitekey` when it is a rendered div,
  // or the string in the `turnstile.render` call the site runs itself.
  function sitekeyFrom(markup) {
    const text = String(markup ?? "");
    return /data-sitekey\s*=\s*["']([^"']+)["']/i.exec(text)?.[1]
      ?? /sitekey\s*:\s*["']([^"']+)["']/i.exec(text)?.[1]
      ?? "";
  }

  var pause = (ms, signal) => new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal?.addEventListener("abort", finish);
    if (signal?.aborted) finish();
  });

  function client(which, key2) {
    if (which === "capsolver") return {
      create: async ({ http, url, sitekey, signal }) => {
        const response = await http.request("https://api.capsolver.com/createTask", {
          method: "POST",
          signal,
          maxBytes: 256 * 1024,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientKey: key2, task: { type: "AntiTurnstileTaskProxyLess", websiteURL: url, websiteKey: sitekey } })
        });
        const body = await response.json();
        if (body?.errorId) throw new Error(`CapSolver: ${body.errorDescription || body.errorCode}.`);
        if (!body?.taskId) throw new Error("CapSolver took no task.");
        return body.taskId;
      },
      poll: async ({ http, id, signal }) => {
        const response = await http.request("https://api.capsolver.com/getTaskResult", {
          method: "POST",
          signal,
          maxBytes: 256 * 1024,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientKey: key2, taskId: id })
        });
        const body = await response.json();
        if (body?.errorId) throw new Error(`CapSolver: ${body.errorDescription || body.errorCode}.`);
        if (body?.status === "ready" && body.solution?.token) return body.solution.token;
        return "";
      }
    };
    return {
      create: async ({ http, url, sitekey, signal }) => {
        const form = `method=turnstile&key=${encodeURIComponent(key2)}&sitekey=${encodeURIComponent(sitekey)}&pageurl=${encodeURIComponent(url)}&json=1`;
        const response = await http.request("https://2captcha.com/in.php", {
          method: "POST",
          signal,
          maxBytes: 256 * 1024,
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: form
        });
        const body = await response.json();
        if (body?.status !== 1 || !body.request) throw new Error(`2Captcha: ${body?.request || "no task"} `);
        return String(body.request);
      },
      poll: async ({ http, id, signal }) => {
        const url = `https://2captcha.com/res.php?key=${encodeURIComponent(key2)}&action=get&id=${encodeURIComponent(id)}&json=1`;
        const response = await http.request(url, { signal, maxBytes: 256 * 1024 });
        const body = await response.json();
        if (body?.status === 1 && body.request) return String(body.request);
        if (String(body?.request ?? "") === NOT_READY) return "";
        throw new Error(`2Captcha: ${body?.request || "refused"}`);
      }
    };
  }

  /** The token for one page. No key answers "No captcha service is set up." */
  async function solve({ http, url, sitekey, signal, which = provider(), onlyKey = key(), wait = pause, now = Date.now, timeoutMs = TIMEOUT_MS, pollMs = POLL_MS } = {}) {
    if (!onlyKey) throw new Error("No captcha service is set up.");
    if (!sitekey) throw new Error("The page names no captcha sitekey.");
    const worker = client(which, onlyKey);
    console.log(`[turnstile] ${which}: solving ${sitekey} for ${url}`);
    const id = await worker.create({ http, url, sitekey, signal });
    const end = now() + timeoutMs;
    for (;;) {
      if (signal?.aborted) throw new Error("Cancelled.");
      if (now() >= end) throw new Error(`${which} did not answer the captcha in time.`);
      await wait(pollMs, signal);
      const token = await worker.poll({ http, id, signal });
      if (token) {
        console.log(`[turnstile] ${which}: token after ${Math.round((now() - end + timeoutMs) / 1e3)} s`);
        return token;
      }
    }
  }

export { key, masked, provider, reload, setKey, setProvider, sitekeyFrom, solve, useTurnstile };
