// ../pub-game-store/native/torrents/TorrentsScreen.jsx
// The Torrents tab searches a public index and hands the magnet to the user's debrid account, which
// fetches it and answers a direct link the normal queue downloads. No torrent client runs here, so
// the account is the engine: the tab says so when none is set up.
import '../assets/Inter-Regular.ttf';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { useEffect, useRef, useState } from 'react';
import { URLDialog } from '../downloads/URLDialog.jsx';
import { useT } from '../i18n/index.js';
import { cancellation } from '../state/download-sources.js';
import { downloadRoot } from '../state/download-root.js';
import { downloadQueue, storageRoots } from '../state/downloads.js';
import { formatBytes } from '../state/size.js';
import { createApibaySource, createSolidtorrentSource, createTorrentSearch, speedClass } from '../state/torrent-search.js';
import { addTorrent, hasService, prepareTorrent } from '../state/torrent-download.js';
import { Button2 } from '../ui/Button.jsx';
import { ButtonHints } from '../ui/ButtonHints.jsx';
import { FocusRing } from '../ui/FocusRing.jsx';
import { Icon } from '../ui/Icon.jsx';
import { HINT } from '../ui/Legend.jsx';
import { Spinner } from '../ui/Spinner.jsx';
import { colors } from '../ui/colors.js';
import { FocusScope, Http, ScrollView, Text, View, useIsFocused } from '@ps5-react/core';

  var META = { fontFamily: "Inter-Regular", fontSize: 19, color: "#8a8a94", numberOfLines: 1, ellipsizeMode: "tail" };
  var SPEED_TINT = { high: colors.ok, medium: colors.warn, low: colors.muted };
  var HINTS = [HINT.select, HINT.back, HINT.sections];
  var DIALOG = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 50, alignItems: "center", justifyContent: "center", backgroundColor: "#0d0d0ff2" };
  var SHEET = { width: 1100, gap: 18, borderRadius: 18, borderWidth: 1, borderColor: "#2a2a2f", backgroundColor: "#17171a", padding: 40 };

  function ResultRow({ result, busy, onPress }) {
    const t2 = useT();
    const focused = useIsFocused();
    return /* @__PURE__ */ (0, jsxs)(View, {
      focusKey: `torrents:${result.hash}`,
      onPress,
      style: (_state) => [{ position: "relative", flexDirection: "row", alignItems: "center", gap: 14, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 13, backgroundColor: "#17171a" }, _state.focused ? { backgroundColor: "#212125" } : null],
      children: [
        /* @__PURE__ */ (0, jsx)(FocusRing, {}),
        /* @__PURE__ */ (0, jsx)(Icon, { name: "magnet", size: 19, color: focused ? colors.fg : colors.muted }),
        /* @__PURE__ */ (0, jsxs)(View, { style: { flex: 1, gap: 5 }, children: [
          /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 22, fontWeight: 600, color: "#f2f2f3", numberOfLines: 1, ellipsizeMode: "tail" }, children: result.title }),
          /* @__PURE__ */ (0, jsxs)(View, { style: { flexDirection: "row", alignItems: "center", gap: 16 }, children: [
            /* @__PURE__ */ (0, jsx)(Text, { style: META, children: result.size ? formatBytes(result.size) : t2("torrents.size.unknown") }),
            /* @__PURE__ */ (0, jsx)(Text, { style: META, children: t2("torrents.swarm", { seeds: String(result.seeds), peers: String(result.peers) }) }),
            /* @__PURE__ */ (0, jsx)(Text, { style: [META, { color: SPEED_TINT[speedClass(result.seeds)] }], children: t2(`torrents.speed.${speedClass(result.seeds)}`) }),
            /* @__PURE__ */ (0, jsx)(Text, { style: [META, { color: colors.subtle }], children: result.sourceName })
          ] })
        ] }),
        busy ? /* @__PURE__ */ (0, jsx)(Spinner, { size: 20 }) : /* @__PURE__ */ (0, jsx)(Icon, { name: "download", size: 18, color: focused ? colors.fg : colors.subtle })
      ]
    });
  }

  function Confirm({ result, onConfirm, onClose }) {
    const t2 = useT();
    return /* @__PURE__ */ (0, jsx)(FocusScope, { trap: true, autoFocus: true, onBack: () => { onClose(); return true; }, children: /* @__PURE__ */ (0, jsx)(View, { style: DIALOG, children: /* @__PURE__ */ (0, jsxs)(View, { style: SHEET, children: [
      /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 30, color: "#f2f2f3", lineHeight: 42 }, children: t2("torrents.pick.title") }),
      /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 22, color: "#f2f2f3", numberOfLines: 2, ellipsizeMode: "tail", lineHeight: 32 }, children: result.title }),
      /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 21, color: "#8a8a94", numberOfLines: 4, ellipsizeMode: "tail", lineHeight: 31 }, children: t2("torrents.pick.body") }),
      /* @__PURE__ */ (0, jsxs)(View, { style: { flexDirection: "row", gap: 12 }, children: [
        /* @__PURE__ */ (0, jsx)(Button2, { variant: "primary", label: t2("torrents.pick.confirm"), onPress: onConfirm }),
        /* @__PURE__ */ (0, jsx)(Button2, { variant: "outline", label: t2("urlDialog.cancel"), onPress: onClose })
      ] })
    ] }) }) });
  }

  function TorrentsScreen({ onBack, onOpenSettings, onOpenDownloads }) {
    const t2 = useT();
    const [service] = (0, useState)(() => createTorrentSearch({ sources: [createApibaySource({ http: Http }), createSolidtorrentSource({ http: Http })] }));
    const [query, setQuery] = (0, useState)("");
    const [state, setState] = (0, useState)({ searching: false, searched: false, results: [], errors: [] });
    const [dialog, setDialog] = (0, useState)(null);
    const [pending, setPending] = (0, useState)(null);
    const [progress, setProgress] = (0, useState)(null);
    const [notice, setNotice] = (0, useState)(null);
    const active = useRef(null);
    const works = useRef(null);
    const setup = hasService(Http);

    useEffect(() => () => {
      active.current?.cancel();
      works.current?.cancel();
    }, []);

    const run = async (text) => {
      active.current?.cancel();
      const request = cancellation();
      active.current = request;
      setState({ searching: true, searched: false, results: [], errors: [] });
      try {
        const found = await service.search(text, { signal: request.signal });
        if (!request.signal.aborted) setState({ searching: false, searched: true, results: found.results, errors: found.errors });
      } catch (error) {
        if (!request.signal.aborted) setState({ searching: false, searched: true, results: [], errors: [{ message: error.message }] });
      } finally {
        if (active.current === request) active.current = null;
      }
    };

    const submitQuery = (value) => {
      const text = (Array.isArray(value) ? value[0] : String(value ?? "")).trim();
      if (!text) throw new Error(t2("torrents.query.required"));
      setQuery(text);
      setNotice(null);
      void run(text);
    };

    const add = async (result) => {
      setDialog(null);
      setNotice(null);
      if (!setup) {
        setNotice({ kind: "error", text: t2("torrents.noService") });
        return;
      }
      works.current?.cancel();
      const request = cancellation();
      works.current = request;
      setPending(result.hash);
      setProgress({ service: "", progress: 0 });
      try {
        const prepared = await prepareTorrent(result.magnet, {
          http: Http,
          signal: request.signal,
          onProgress: (report) => setProgress({ service: report.service, progress: report.progress })
        });
        if (request.signal.aborted) return;
        addTorrent(downloadQueue(), prepared, downloadRoot() ?? storageRoots()[0]);
        setNotice({ kind: "ok", text: t2("torrents.added") });
      } catch (error) {
        if (!request.signal.aborted) setNotice({ kind: "error", text: error.message });
      } finally {
        if (works.current === request) works.current = null;
        setPending(null);
        setProgress(null);
      }
    };

    const back2 = () => {
      onBack();
      return true;
    };
    const percent = progress?.progress ? ` ${Math.round(Math.min(1, progress.progress) * 100)}%` : "";

    return /* @__PURE__ */ (0, jsx)(FocusScope, { autoFocus: true, onBack: back2, children: /* @__PURE__ */ (0, jsxs)(View, { style: { flex: 1 }, children: [
      /* @__PURE__ */ (0, jsxs)(View, { style: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 48, paddingHorizontal: 48, paddingTop: 36, paddingBottom: 14 }, children: [
        /* @__PURE__ */ (0, jsxs)(View, { style: { flex: 1, gap: 4 }, children: [
          /* @__PURE__ */ (0, jsxs)(View, { style: { flexDirection: "row", alignItems: "center", gap: 14 }, children: [
            /* @__PURE__ */ (0, jsx)(Icon, { name: "magnet", size: 22, color: "#f2f2f3" }),
            /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 30, fontWeight: 600, color: "#f2f2f3", lineHeight: 40 }, children: t2("torrents.title") })
          ] }),
          /* @__PURE__ */ (0, jsx)(Text, { style: { width: 1200, fontFamily: "Inter-Regular", fontSize: 21, color: "#8a8a94", numberOfLines: 2, ellipsizeMode: "tail", lineHeight: 30 }, children: t2("torrents.lead") })
        ] }),
        /* @__PURE__ */ (0, jsxs)(View, { style: { flexDirection: "row", alignItems: "center", gap: 12 }, children: [
          pending ? /* @__PURE__ */ (0, jsx)(Spinner, { size: 22 }) : null,
          pending && progress ? /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 19, color: "#f2f2f3", numberOfLines: 1 }, children: t2("torrents.adding", { service: progress.service, progress: percent }) }) : null,
          /* @__PURE__ */ (0, jsx)(Button2, { size: "sm", variant: "outline", icon: "download", label: t2("downloads.title"), onPress: onOpenDownloads }),
          !setup ? /* @__PURE__ */ (0, jsx)(Button2, { size: "sm", variant: "primary", icon: "key", label: t2("add.debrid"), onPress: onOpenSettings }) : null
        ] })
      ] }),
      /* @__PURE__ */ (0, jsxs)(View, { style: { flexDirection: "row", gap: 10, paddingHorizontal: 48, paddingBottom: 12 }, children: [
        /* @__PURE__ */ (0, jsxs)(View, {
          focusKey: "torrents:query",
          autoFocus: true,
          onPress: () => setDialog({ kind: "query" }),
          style: (_state) => [{ flexDirection: "row", alignItems: "center", gap: 14, flex: 1, height: 68, borderRadius: 12, backgroundColor: "#17171a", paddingHorizontal: 18 }, _state.focused ? { backgroundColor: "#212125" } : null],
          children: [
            /* @__PURE__ */ (0, jsx)(FocusRing, {}),
            /* @__PURE__ */ (0, jsx)(Icon, { name: "search", size: 20, color: colors.muted }),
            /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 22, color: query ? "#f2f2f3" : "#8a8a94", numberOfLines: 1, ellipsizeMode: "tail" }, children: query || t2("torrents.query.placeholder") })
          ]
        }),
        /* @__PURE__ */ (0, jsxs)(View, {
          focusKey: "torrents:magnet",
          onPress: () => setDialog({ kind: "magnet" }),
          style: (_state) => [{ flexDirection: "row", alignItems: "center", gap: 12, height: 68, borderRadius: 12, borderWidth: 1, borderColor: "#2a2a2f", paddingHorizontal: 18 }, _state.focused ? { backgroundColor: "#212125" } : null],
          children: [
            /* @__PURE__ */ (0, jsx)(FocusRing, {}),
            /* @__PURE__ */ (0, jsx)(Icon, { name: "link", size: 18, color: colors.muted }),
            /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 21, color: "#8a8a94" }, children: t2("torrents.magnet") })
          ]
        })
      ] }),
      notice ? /* @__PURE__ */ (0, jsxs)(View, { style: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 48, paddingBottom: 10 }, children: [
        /* @__PURE__ */ (0, jsx)(Icon, { name: notice.kind === "error" ? "alert" : "circleCheck", size: 20, color: notice.kind === "error" ? colors.warn : colors.ok }),
        /* @__PURE__ */ (0, jsx)(Text, { style: { flex: 1, fontFamily: "Inter-Regular", fontSize: 19, color: notice.kind === "error" ? colors.warn : "#8a8a94", numberOfLines: 3, lineHeight: 27 }, children: notice.text })
      ] }) : null,
      state.searching ? /* @__PURE__ */ (0, jsxs)(View, { style: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 48, paddingBottom: 10 }, children: [
        /* @__PURE__ */ (0, jsx)(Spinner, { size: 22 }),
        /* @__PURE__ */ (0, jsx)(Text, { style: META, children: t2("torrents.searching") })
      ] }) : null,
      /* @__PURE__ */ (0, jsx)(View, { style: { flex: 1, paddingHorizontal: 48 }, children: /* @__PURE__ */ (0, jsx)(ScrollView, { style: { flex: 1 }, children: /* @__PURE__ */ (0, jsxs)(View, { style: { gap: 6, paddingBottom: 40 }, children: [
        ...state.results.map((result) => /* @__PURE__ */ (0, jsx)(ResultRow, { result, busy: pending === result.hash, onPress: () => setDialog({ kind: "pick", result }) }, result.hash)),
        state.searched && !state.results.length && !state.errors.length ? /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 21, color: "#8a8a94", lineHeight: 30 }, children: t2("torrents.empty") }) : null,
        ...state.errors.map((failure, index) => /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 18, color: colors.warn, lineHeight: 26 }, children: failure.sourceName ? t2("torrents.sourceFailed", { source: failure.sourceName, message: failure.message }) : failure.message }, `error:${index}`))
      ] }) }) }),
      /* @__PURE__ */ (0, jsx)(ButtonHints, { hints: HINTS }),
      dialog?.kind === "query" ? /* @__PURE__ */ (0, jsx)(URLDialog, { title: t2("torrents.search.title"), detail: t2("torrents.search.body"), initial: query, confirm: t2("hints.search"), submit: submitQuery, onClose: () => setDialog(null) }) : null,
      dialog?.kind === "magnet" ? /* @__PURE__ */ (0, jsx)(URLDialog, { title: t2("torrents.magnetTitle"), detail: t2("torrents.magnetBody"), initial: "magnet:?xt=urn:btih:", confirm: t2("torrents.add"), submit: (value) => add({ magnet: Array.isArray(value) ? value[0] : value, title: "" }), onClose: () => setDialog(null) }) : null,
      dialog?.kind === "pick" ? /* @__PURE__ */ (0, jsx)(Confirm, { result: dialog.result, onConfirm: () => add(dialog.result), onClose: () => setDialog(null) }) : null
    ] }) });
  }

export { TorrentsScreen };
