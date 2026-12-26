const fs = require('fs');
const t = 'app/state/torrent-search.test.mjs';
let c = fs.readFileSync(t, 'utf8');
c = c.replace("assert.equal(http.calls[0].url, 'https://solidtorrents.to/api/v1/search?q=god%20of%20war&category=1');",
  "assert.equal(http.calls[0].url, 'https://bitsearch.eu/api/v1/search?q=god%20of%20war&category=1');");
c = c.replace("  await assert.rejects(createSolidtorrentSource({http: limited, retryMs: 0}).search('god of war'), /HTTP 429/);\n  assert.equal(limited.calls.length, 2);",
  "  await assert.rejects(createSolidtorrentSource({http: limited, retryMs: 0}).search('god of war'), /HTTP 429/);\n  // Each of the two mirrors is asked, and each gets its one retry.\n  assert.equal(limited.calls.length, 4);");
fs.writeFileSync(t, c);
const m = 'app/state/torrent-search.js';
let d = fs.readFileSync(m, 'utf8');
d = d.replace("added: Date.parse(row.createdAt) || 0,", "added: Date.parse(row.createdAt) || Date.parse(row.updatedAt) || 0,");
fs.writeFileSync(m, d);
console.log('ok');
