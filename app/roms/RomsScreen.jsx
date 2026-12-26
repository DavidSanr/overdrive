// ../pub-game-store/native/roms/RomsScreen.jsx
// Console games for the emulators and recompiled titles on this console: a game is downloaded
// straight into the folder its emulator reads, so no PC and no file shuffling are needed. The
// normal queue fetches it and the file leaves the download folder as soon as it is whole.
import '../assets/Inter-Regular.ttf';
import { jsx, jsxs } from 'react/jsx-runtime';
import { useEffect, useRef, useState } from 'react';
import { URLDialog } from '../downloads/URLDialog.jsx';
import { useT } from '../i18n/index.js';
import { cancellation } from '../state/download-sources.js';
import { downloadRoot } from '../state/download-root.js';
import { downloadQueue, storageRoots } from '../state/downloads.js';
import { linkGame, linkRelease } from '../state/link-download.js';
import { PLATFORMS, installName, search, targetFolder } from '../state/roms.js';
import { formatBytes } from '../state/size.js';
import { Button2 } from '../ui/Button.jsx';
import { ButtonHints } from '../ui/ButtonHints.jsx';
import { FocusRing } from '../ui/FocusRing.jsx';
import { Icon } from '../ui/Icon.jsx';
import { HINT } from '../ui/Legend.jsx';
import { Spinner } from '../ui/Spinner.jsx';
import { colors } from '../ui/colors.js';
import { FileSystem, FocusScope, Http, ScrollView, Text, View, useIsFocused } from '@ps5-react/core';

  var HINTS = [HINT.select, HINT.back, HINT.sections];
  // The states a job reaches once its file (or its unpacked contents) exist on disk.
  var READY = ["file-downloaded", "downloaded", "extracted"];
  var DIALOG = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 50, alignItems: "center", justifyContent: "center", backgroundColor: "#0d0d0ff2" };
  var SHEET = { width: 1100, gap: 18, borderRadius: 18, borderWidth: 1, borderColor: "#2a2a2f", backgroundColor: "#17171a", padding: 40 };

  function PlatformTab({ platform, current, onPress }) {
    const t2 = useT();
    const focused = useIsFocused();
    return /* @__PURE__ */ (0, jsxs)(View, { focusKey: `roms:tab:${platform.key}`, onPress, style: (_state) => [
      { position: "relative", height: 60, flexDirection: "row", alignItems: "center", borderRadius: 9999, paddingHorizontal: 20 },
      current ? { backgroundColor: "#f2f2f3" } : _state.focused ? { backgroundColor: "#212125" } : null
    ], children: [
      /* @__PURE__ */ (0, jsx)(FocusRing, { round: "md" }),
      /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 19, fontWeight: 600, color: current ? "#0d0d0f" : focused ? "#f2f2f3" : "#8a8a94", numberOfLines: 1 }, children: t2(platform.label) })
    ] });
  }

  function RomRow({ row, busy, onPress }) {
    const focused = useIsFocused();
    return /* @__PURE__ */ (0, jsxs)(View, {
      focusKey: `roms:${row.item}:${row.name}`,
      onPress,
      style: (_state) => [{ position: "relative", flexDirection: "row", alignItems: "center", gap: 16, borderRadius: 12, backgroundColor: "#17171a", paddingHorizontal: 18, paddingVertical: 13 }, _state.focused ? { backgroundColor: "#212125" } : null],
      children: [
        /* @__PURE__ */ (0, jsx)(FocusRing, {}),
        /* @__PURE__ */ (0, jsx)(Icon, { name: "chip", size: 19, color: focused ? colors.fg : colors.muted }),
        /* @__PURE__ */ (0, jsx)(Text, { style: { flex: 1, fontFamily: "Inter-Regular", fontSize: 22, color: "#f2f2f3", numberOfLines: 1, ellipsizeMode: "tail" }, children: installName(row.name).replace(/\.[a-z0-9]+$/i, "") }),
        /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 19, color: "#8a8a94" }, children: row.size ? formatBytes(row.size) : "" }),
        busy ? /* @__PURE__ */ (0, jsx)(Spinner, { size: 20 }) : /* @__PURE__ */ (0, jsx)(Icon, { name: "download", size: 18, color: focused ? colors.fg : colors.subtle })
      ]
    });
  }

  function RomsScreen({ onBack, onOpenDownloads }) {
    const t2 = useT();
    const [platform, setPlatform] = (0, useState)(PLATFORMS[0].key);
    const [query, setQuery] = (0, useState)("");
    const [asking, setAsking] = (0, useState)(false);
    const [rows, setRows] = (0, useState)([]);
    const [busy, setBusy] = (0, useState)(false);
    const [notice, setNotice] = (0, useState)(null);
    const [pick, setPick] = (0, useState)(null);
    const [pending, setPending] = (0, useState)({});
    const cache = useRef(/* @__PURE__ */ new Map());
    const active = useRef(null);
    // The jobs this screen queued: id -> { name, original, folder }, moved out of the download
    // folder once whole.
    const tracked = useRef(/* @__PURE__ */ new Map());
    const current2 = PLATFORMS.find((item) => item.key === platform) ?? PLATFORMS[0];
    const folder = () => targetFolder(current2, FileSystem);

    const run = async (text) => {
      active.current?.cancel();
      const request = cancellation();
      active.current = request;
      setBusy(true);
      setNotice(null);
      try {
        const found = await search(current2, text, { http: Http, signal: request.signal, cache: cache.current });
        if (!request.signal.aborted) setRows(found);
      } catch (error) {
        if (!request.signal.aborted) {
          setRows([]);
          setNotice({ kind: "error", text: /Cancelled/.test(error.message) ? "" : t2("roms.loadFailed") });
        }
      } finally {
        if (!request.signal.aborted) setBusy(false);
      }
    };

    const submitQuery = (value) => {
      const text = (Array.isArray(value) ? value[0] : String(value ?? "")).trim();
      if (!text) return;
      setQuery(text);
      void run(text);
    };

    useEffect(() => {
      setRows([]);
      setNotice(null);
      setQuery("");
      return () => active.current?.cancel();
    }, [platform]);

    useEffect(() => {
      let off = null;
      try {
        off = downloadQueue().subscribe(async (jobs) => {
          for (const [id, entry] of tracked.current) {
            const job = jobs.find((item) => item.id === id);
            if (!job) continue;
            if (job.state === "failed" || job.state === "cancelled") {
              tracked.current.delete(id);
              setNotice({ kind: "error", text: job.error || "" });
              continue;
            }
            if (!READY.includes(job.state)) continue;
            tracked.current.delete(id);
            try {
              const source = job.state === "extracted" && job.output ? null : job.downloadDestination || job.artifact?.destination;
              FileSystem.mkdir(entry.folder, { recursive: true });
              if (source) FileSystem.rename(source, `${entry.folder}/${entry.name}`);
              // An unpacked archive leaves a folder: each of its files is moved, then the row goes.
              else for (const file of FileSystem.readDir(job.output) ?? []) {
                if (!file?.isFile) continue;
                FileSystem.rename(`${job.output}/${file.name}`, `${entry.folder}/${installName(file.name)}`);
              }
              setNotice({ kind: "ok", text: t2("roms.added", { folder: entry.folder }) });
            } catch (error) {
              setNotice({ kind: "error", text: error.message });
            }
          }
        });
      } catch {
      }
      return () => off?.();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const enqueue = (row) => {
      setPick(null);
      setNotice(null);
      try {
        const name = installName(row.name);
        const release = linkRelease({ url: row.url, filename: name, title: row.name });
        const id = downloadQueue().enqueue(linkGame(row.name), release, downloadRoot() ?? storageRoots()[0]);
        tracked.current.set(id, { name, original: row.name, folder: folder() });
        setPending((map) => ({ ...map, [row.name]: true }));
        setNotice({ kind: "ok", text: t2("roms.added", { folder: folder() }) });
      } catch (error) {
        setNotice({ kind: "error", text: error.message });
      }
    };

    const back2 = () => {
      onBack();
      return true;
    };

    return /* @__PURE__ */ (0, jsx)(FocusScope, { autoFocus: true, onBack: back2, children: /* @__PURE__ */ (0, jsxs)(View, { style: { flex: 1 }, children: [
      /* @__PURE__ */ (0, jsxs)(View, { style: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 48, paddingHorizontal: 48, paddingTop: 36, paddingBottom: 14 }, children: [
        /* @__PURE__ */ (0, jsxs)(View, { style: { flex: 1, gap: 4 }, children: [
          /* @__PURE__ */ (0, jsxs)(View, { style: { flexDirection: "row", alignItems: "center", gap: 14 }, children: [
            /* @__PURE__ */ (0, jsx)(Icon, { name: "chip", size: 22, color: "#f2f2f3" }),
            /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 30, fontWeight: 600, color: "#f2f2f3", lineHeight: 40 }, children: t2("roms.title") })
          ] }),
          /* @__PURE__ */ (0, jsx)(Text, { style: { width: 1200, fontFamily: "Inter-Regular", fontSize: 21, color: "#8a8a94", numberOfLines: 2, ellipsizeMode: "tail", lineHeight: 30 }, children: t2("roms.lead") })
        ] }),
        /* @__PURE__ */ (0, jsxs)(View, { style: { alignItems: "flex-end", gap: 10 }, children: [
          /* @__PURE__ */ (0, jsx)(Button2, { size: "sm", variant: "outline", icon: "download", label: t2("downloads.title"), onPress: onOpenDownloads }),
          /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 19, color: "#8a8a94", numberOfLines: 1 }, children: t2("roms.folder", { folder: folder() }) })
        ] })
      ] }),
      /* @__PURE__ */ (0, jsx)(View, { style: { flexDirection: "row", gap: 8, paddingHorizontal: 48, paddingBottom: 12, flexWrap: "wrap" }, children: PLATFORMS.map((item) => /* @__PURE__ */ (0, jsx)(PlatformTab, { platform: item, current: item.key === platform, onPress: () => setPlatform(item.key) }, item.key)) }),
      /* @__PURE__ */ (0, jsxs)(View, {
        focusKey: "roms:query",
        autoFocus: true,
        onPress: () => setAsking(true),
        style: (_state) => [{ flexDirection: "row", alignItems: "center", gap: 14, marginHorizontal: 48, height: 68, borderRadius: 12, backgroundColor: "#17171a", paddingHorizontal: 18 }, _state.focused ? { backgroundColor: "#212125" } : null],
        children: [
          /* @__PURE__ */ (0, jsx)(FocusRing, {}),
          /* @__PURE__ */ (0, jsx)(Icon, { name: "search", size: 20, color: colors.muted }),
          /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 22, color: query ? "#f2f2f3" : "#8a8a94", numberOfLines: 1, ellipsizeMode: "tail" }, children: query || t2("roms.search.placeholder") })
        ]
      }),
      notice?.text ? /* @__PURE__ */ (0, jsxs)(View, { style: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 48, paddingTop: 10 }, children: [
        /* @__PURE__ */ (0, jsx)(Icon, { name: notice.kind === "error" ? "alert" : "circleCheck", size: 20, color: notice.kind === "error" ? colors.warn : colors.ok }),
        /* @__PURE__ */ (0, jsx)(Text, { style: { flex: 1, fontFamily: "Inter-Regular", fontSize: 19, color: notice.kind === "error" ? colors.warn : "#8a8a94", numberOfLines: 3, lineHeight: 27 }, children: notice.text })
      ] }) : null,
      busy ? /* @__PURE__ */ (0, jsxs)(View, { style: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 48, paddingTop: 10 }, children: [
        /* @__PURE__ */ (0, jsx)(Spinner, { size: 22 }),
        /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 19, color: "#8a8a94" }, children: t2("roms.searching") })
      ] }) : null,
      /* @__PURE__ */ (0, jsx)(View, { style: { flex: 1, paddingHorizontal: 48, paddingTop: 12 }, children: /* @__PURE__ */ (0, jsx)(ScrollView, { style: { flex: 1 }, children: /* @__PURE__ */ (0, jsxs)(View, { style: { gap: 6, paddingBottom: 40 }, children: [
        rows.length ? /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 19, color: colors.subtle, paddingVertical: 6 }, children: t2("roms.count", { count: String(rows.length) }) }) : null,
        ...rows.map((row) => /* @__PURE__ */ (0, jsx)(RomRow, { row, busy: Boolean(pending[row.name]), onPress: () => setPick(row) }, `${row.item}/${row.name}`)),
        !rows.length && !busy && query ? /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 21, color: "#8a8a94", lineHeight: 30 }, children: t2("roms.empty") }) : null,
        /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 18, color: colors.subtle, lineHeight: 26, paddingTop: 10 }, children: t2("roms.hint") })
      ] }) }) }),
      /* @__PURE__ */ (0, jsx)(ButtonHints, { hints: HINTS }),
      asking ? /* @__PURE__ */ (0, jsx)(URLDialog, { title: t2("roms.search.placeholder"), detail: t2("roms.lead"), initial: query, confirm: t2("hints.search"), submit: submitQuery, onClose: () => setAsking(false) }) : null,
      pick ? /* @__PURE__ */ (0, jsx)(FocusScope, { trap: true, autoFocus: true, onBack: () => { setPick(null); return true; }, children: /* @__PURE__ */ (0, jsx)(View, { style: DIALOG, children: /* @__PURE__ */ (0, jsxs)(View, { style: SHEET, children: [
        /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 30, color: "#f2f2f3", lineHeight: 42 }, children: t2("roms.confirm.title") }),
        /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 22, color: "#f2f2f3", numberOfLines: 2, ellipsizeMode: "tail", lineHeight: 32 }, children: installName(pick.name) }),
        /* @__PURE__ */ (0, jsx)(Text, { style: { fontFamily: "Inter-Regular", fontSize: 21, color: "#8a8a94", numberOfLines: 4, ellipsizeMode: "tail", lineHeight: 31 }, children: t2("roms.confirm.body", { folder: folder() }) }),
        /* @__PURE__ */ (0, jsxs)(View, { style: { flexDirection: "row", gap: 12 }, children: [
          /* @__PURE__ */ (0, jsx)(Button2, { variant: "primary", label: t2("roms.get"), onPress: () => enqueue(pick) }),
          /* @__PURE__ */ (0, jsx)(Button2, { variant: "outline", label: t2("urlDialog.cancel"), onPress: () => setPick(null) })
        ] })
      ] }) }) }) : null
    ] }) });
  }

export { RomsScreen };
