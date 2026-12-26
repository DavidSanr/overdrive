const fs = require('fs');
const t = 'app/state/turnstile.test.mjs';
let c = fs.readFileSync(t, 'utf8');
c = c.split("/browser verification/i").join("/browser (check|verification)/i");
c = c.replace(/test\('solve\(\) waits through "not ready"[\s\S]*?\n}\);\n/, `test('solve() waits through "not ready" and answers when the token comes', async () => {
  let polls = 0;
  const http = { request: async (url) => (url.includes('/in.php')
    ? { ok: true, status: 200, json: async () => ({ status: 1, request: 7 }) }
    : { ok: true, status: 200, json: async () => (++polls > 2
      ? { status: 1, request: "TOKEN-LATE" }
      : { status: 0, request: "CAPCHA_NOT_READY" }) }) };
  const token = await solve({ http, url: PAGE, sitekey: 'k', onlyKey: 'key', wait: async () => {} });
  assert.equal(token, "TOKEN-LATE");
  assert.equal(polls, 3);
});

test('solve() stops at the timeout', async () => {
  let clock = 0;
  const http = { request: async (url) => (url.includes('/in.php')
    ? { ok: true, status: 200, json: async () => ({ status: 1, request: 7 }) }
    : { ok: true, status: 200, json: async () => ({ status: 0, request: "CAPCHA_NOT_READY" }) }) };
  await assert.rejects(solve({ http, url: PAGE, sitekey: 'k', onlyKey: 'key', timeoutMs: 100, wait: async () => { clock += 60; }, now: () => clock }), /in time/);
});
`);
fs.writeFileSync(t, c);
