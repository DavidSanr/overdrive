const fs = require('fs');

let t = fs.readFileSync('app/state/catalog-torbox.js', 'utf8');
t = t.replace(
  "    const key = getKey();",
  "    const key = getKey();\n    if (context.catalog && !key) log('[torbox-auto] no TorBox key saved; using the original source');"
);
t = t.replace(
  "  function skipped(release, context, skip) {\n    context.onTorboxSkip?.(skip);",
  "  function skipped(release, context, skip) {\n    context.onTorboxSkip?.(skip);\n    // The row says it too: a toast is easy to miss and the log needs a PC.\n    if (skip?.reason) context.onNotice?.(`TorBox: ${skip.reason} (${skip.host})`);"
);
fs.writeFileSync('app/state/catalog-torbox.js', t);

let r = fs.readFileSync('app/state/catalog-realdebrid.js', 'utf8');
r = r.replace(
  "    if (!context.catalog || !settings.realdebrid || context.directURL || release.manifestUrl ||",
  "    if (context.catalog && !settings.realdebrid) log('[realdebrid-auto] no Real-Debrid token saved; using the original source');\n    if (!context.catalog || !settings.realdebrid || context.directURL || release.manifestUrl ||"
);
fs.writeFileSync('app/state/catalog-realdebrid.js', r);

let q = fs.readFileSync('app/state/download-queue.js', 'utf8');
q = q.replace(
  "        onTorboxSkip: (skip) => announceTorboxSkip(job2, skip),",
  "        onTorboxSkip: (skip) => announceTorboxSkip(job2, skip),\n        onNotice: (text) => {\n          job2.message = text;\n          emit2();\n        },"
);
fs.writeFileSync('app/state/download-queue.js', q);
console.log('ok');
