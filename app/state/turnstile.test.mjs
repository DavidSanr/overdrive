import assert from 'node:assert/strict';
import test from 'node:test';
import { createSourceResolver } from './download-sources.js';
import { saveList } from './saved.js';
import { sitekeyFrom, solve } from './turnstile.js';

// settings.json lives in the console's data folder: the tests write it directly.
const settings = (values) => saveList('settings.json', 'settings', values);

const PAGE = 'https://vikingfile.com/f/DB0FUiavLg';
const FILE = 'https://s3.vikingfile.com/abc/DRIVECLUB.pkg?sig=1';
const release = { format: 'binary', url: PAGE, browserUrl: PAGE };
const MARKUP = '<div id="captcha"></div><script>turnstile.render("#captcha", {sitekey: "0x4AAAAAAAgbsMNBuk2d3Qp6"});</script>';

// The page, the captcha service and the file, replayed. `service` decides what the solver sees.
function consoleHttp({ service = 'ok', link = FILE, status = 200, error = null } = {}) {
  const asked = [];
  return {
    asked,
    request: async (url, options = {}) => {
      asked.push({ url, method: options.method || 'GET', body: options.body, headers: options.headers });
      if (url === PAGE && options.method === 'POST') {
        if (error) return { ok: false, status: 400, headers: {}, text: async () => JSON.stringify({ error }) };
        return { ok: true, status: 200, headers: {}, text: async () => JSON.stringify({ link }) };
      }
      if (url === PAGE) return { ok: true, status: 200, headers: { 'content-type': 'text/html' }, text: async () => MARKUP };
      if (url.startsWith('https://2captcha.com/in.php')) {
        if (service === 'refused') return { ok: true, status: 200, json: async () => ({ status: 0, request: 'ERROR_WRONG_USER_KEY' }) };
        return { ok: true, status: 200, json: async () => ({ status: 1, request: 55001 }) };
      }
      if (url.startsWith('https://2captcha.com/res.php')) return { ok: true, status: 200, json: async () => ({ status: 1, request: 'TOKEN-123' }) };
      if (options.method === 'HEAD') return { ok: true, status: 200, headers: { 'content-type': 'binary/octet-stream', 'content-length': '1048576' }, url };
      return { ok: true, status: 200, headers: {}, url };
    }
  };
}

const resolveWith = (http) => createSourceResolver({ http }).resolve(release);

test('the sitekey is read from the render call, not only from a rendered widget', () => {
  assert.equal(sitekeyFrom(MARKUP), '0x4AAAAAAAgbsMNBuk2d3Qp6');
  assert.equal(sitekeyFrom('<div class="cf-turnstile" data-sitekey="0xABC"></div>'), '0xABC');
  assert.equal(sitekeyFrom('<p>nothing</p>'), '');
});

test('without a key the page still asks for the browser', async () => {
  settings({});
  const http = consoleHttp();
  await assert.rejects(resolveWith(http), /browser (check|verification)/i);
  assert.equal(http.asked.length, 0, 'no page is read when there is nobody to solve it');
});

test('a solved captcha posts the token back and returns the file the page named', async () => {
  settings({ turnstileProvider: '2captcha', turnstileKey: 'test-key' });
  const http = consoleHttp();
  const found = await resolveWith(http);
  assert.equal(found.url, FILE);
  assert.equal(found.expectedBytes, 1048576);
  const post = http.asked.find(ask => ask.method === 'POST' && ask.url === PAGE);
  assert.equal(post.url, PAGE);
  assert.equal(post.body, 'cf-turnstile-response=TOKEN-123');
  assert.equal(post.headers.Accept, 'application/json');
  assert.match(post.headers.Referer, /vikingfile\.com/);
});

test('a refused captcha is the browser again, with the service reason logged', async () => {
  settings({ turnstileProvider: '2captcha', turnstileKey: 'bad-key' });
  const http = consoleHttp({ service: 'refused' });
  await assert.rejects(resolveWith(http), /browser (check|verification)/i);
  assert.equal(http.asked.filter(ask => ask.method === 'POST' && ask.url === PAGE).length, 0);
});

test('a page that refuses the token falls back to the browser', async () => {
  settings({ turnstileProvider: '2captcha', turnstileKey: 'test-key' });
  await assert.rejects(resolveWith(consoleHttp({ error: 'bad captcha' })), /browser (check|verification)/i);
});

test('a page with no sitekey does not ask the service', async () => {
  settings({ turnstileProvider: '2captcha', turnstileKey: 'test-key' });
  const http = consoleHttp();
  const bare = { ...http, request: async (url, options = {}) => url === PAGE && !options.method
    ? { ok: true, status: 200, headers: { 'content-type': 'text/html' }, text: async () => '<p>no widget</p>' }
    : http.request(url, options) };
  await assert.rejects(resolveWith(bare), /browser (check|verification)/i);
  assert.equal(http.asked.filter(ask => ask.url.startsWith('https://2captcha.com')).length, 0);
});

test('solve() waits through "not ready" and answers when the token comes', async () => {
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

test('solve() fails with the provider reason, and with no key at all', async () => {
  const refused = { request: async () => ({ ok: true, status: 200, json: async () => ({ status: 0, request: 'ERROR_WRONG_USER_KEY' }) }) };
  await assert.rejects(solve({ http: refused, url: PAGE, sitekey: 'k', onlyKey: 'key', wait: async () => {} }), /ERROR_WRONG_USER_KEY/);
  await assert.rejects(solve({ http: refused, url: PAGE, sitekey: 'k', onlyKey: '' }), /No captcha service is set up/);
});

test('CapSolver builds its task and reads the token from the solution', async () => {
  const asked = [];
  const http = { request: async (url, options) => {
    asked.push(url);
    if (url.endsWith('createTask')) return { ok: true, status: 200, json: async () => ({ errorId: 0, taskId: 'task-1' }) };
    return { ok: true, status: 200, json: async () => ({ errorId: 0, status: 'ready', solution: { token: 'TOKEN-CS' } }) };
  } };
  const token = await solve({ http, url: PAGE, sitekey: 'k', onlyKey: 'cs-key', which: 'capsolver', wait: async () => {} });
  assert.equal(token, 'TOKEN-CS');
  assert.equal(asked[0], 'https://api.capsolver.com/createTask');
});
