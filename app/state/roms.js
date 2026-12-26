// Console games for the emulators and recompiled titles this console runs. The collections are
// Archive.org items that keep one file per game, so a game is a plain download into the folder its
// emulator reads; nothing here extracts, renames into a database or talks to a debrid account.
var CACHE_TTL = 6 * 3600e3;

  var PLATFORMS = [
    { key: "n64", label: "roms.platform.n64", items: ["N64ROMsPACK"], extensions: [".z64", ".n64", ".v64"], folder: "/data/mupen64plus/roms" },
    {
      key: "ps1",
      label: "roms.platform.ps1",
      items: [
        "ef_Sony_PlayStation1_Redump_Collection_1of4",
        "ef_Sony_PlayStation1_Redump_Collection_2of4",
        "ef_Sony_PlayStation1_Redump_Collection_3of4",
        "ef_Sony_PlayStation1_Redump_Collection_4of4"
      ],
      extensions: [".zip"],
      folder: "/data/roms/ps1"
    },
    { key: "snes", label: "roms.platform.snes", items: ["super-nintendo-roms_202606"], extensions: [".sfc", ".smc"], folder: "/data/roms/snes" },
    { key: "gb", label: "roms.platform.gb", items: ["dragon-battle-world-demo-aftermarket-unl", "gbc-roms"], extensions: [".gb", ".gbc"], folder: "/data/roms/gb" },
    { key: "gba", label: "roms.platform.gba", items: ["2-games-in-1-sonic-advance-sonic-battle-europe-en-ja-fr-de-es-en-ja-fr-de-es-it"], extensions: [".gba"], folder: "/data/roms/gba" },
    { key: "md", label: "roms.platform.md", items: ["nointro.md"], extensions: [".7z"], folder: "/data/roms/md" }
  ];

  var MAX_RESULTS = 60;
  // What Archive.org derives from an upload beside the game itself: its own metadata, a thumbnail,
  // the torrent, the SQLite index. None of them is a game, whatever the item's extensions say.
  var DERIVED = /(?:^|\/)(?:_meta\.xml|_files\.xml|_archive\.torrent|[^/]+\.sqlite|__ia_thumb\.jpg|[^/]+_meta\.txt)$/i;

  var platformOf = (key) => PLATFORMS.find((platform) => platform.key === key) ?? PLATFORMS[0];

  function normalize(value) {
    return String(value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function downloadURL(item, name) {
    return `https://archive.org/download/${encodeURIComponent(item)}/${name.split("/").map(encodeURIComponent).join("/")}`;
  }

  // A name the console's filesystem takes as one segment: no separators, no control characters, and
  // the extension kept, since it is what the emulator reads the console from.
  function installName(value) {
    const cut = String(value ?? "").split("/").pop() ?? "";
    const clean = cut.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim();
    return clean && clean !== "." && clean !== ".." ? clean : "game.rom";
  }

  /** The folder the platform's files belong in; /data/roms/<key> when its own folder is not there. */
  function targetFolder(platform, fs) {
    try {
      if (fs.exists(platform.folder)) return platform.folder;
    } catch {
    }
    return `/data/roms/${platform.key}`;
  }

  /**
   * The games one collection lists: its own files that the platform can run, newest metadata first
   * read kept for CACHE_TTL. `cache` is the caller's Map, so a second search costs nothing.
   */
  async function filesOf(platform, { http, signal, cache = /* @__PURE__ */ new Map() } = {}) {
    const found = [];
    for (const item of platform.items) {
      if (signal?.aborted) throw new Error("Cancelled.");
      let entry = cache.get(item);
      if (!entry || Date.now() - entry.at > CACHE_TTL) {
        const response = await http.request(`https://archive.org/metadata/${encodeURIComponent(item)}`, { signal, maxBytes: 8 * 1024 * 1024, headers: { Accept: "application/json" } });
        if (response.status !== 200) throw new Error("Archive.org did not answer.");
        const body = await response.json();
        if (!Array.isArray(body?.files)) throw new Error("Archive.org did not answer.");
        const files = body.files
          .filter((file) => typeof file?.name === "string" && !DERIVED.test(file.name) && !file.name.includes("/"))
          .filter((file) => platform.extensions.some((extension) => file.name.toLowerCase().endsWith(extension)))
          .map((file) => ({ name: file.name, size: Number(file.size) || 0 }));
        entry = { at: Date.now(), files };
        cache.set(item, entry);
      }
      for (const file of entry.files) found.push({ ...file, item, url: downloadURL(item, file.name) });
    }
    return found.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Every token of the query has to appear in the game's name; the console's own accents do not. */
  async function search(platform, query, options = {}) {
    const tokens = normalize(query).split(" ").filter(Boolean);
    if (!tokens.length) return [];
    const files = await filesOf(platform, options);
    const matches = [];
    for (const file of files) {
      const name = normalize(file.name);
      if (!tokens.every((token) => name.includes(token))) continue;
      matches.push(file);
      if (matches.length >= MAX_RESULTS) break;
    }
    return matches;
  }

export { MAX_RESULTS, PLATFORMS, downloadURL, filesOf, installName, normalize, platformOf, search, targetFolder };
