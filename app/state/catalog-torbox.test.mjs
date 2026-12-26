import assert from 'node:assert/strict';
import test from 'node:test';
import { createCatalogTorboxResolver, matchingHost } from './catalog-torbox.js';

const PAGE = 'https://datanodes.to/abc/game';
const CDN = 'https://download.tb-cdn.st/game.zip';
const release = () => ({ id: 'catalog-release', url: PAGE, browserUrl: PAGE,
  filename: 'catalog-game.binary', format: 'binary', archivePassword: 'example', sizeBytes: 999 });
const rows = status => [{ name: 'Data Nodes', domains: ['datanodes.to'], status }];

function harness({ entries = rows(true), hostError = false, key = 'test-key', prepareError, tries = false, now = () => 1000 } = {}) {
  const calls = [], originals = [], prepared = [], logs = [];
  let currentKey = key;
  const http = { async request(url, options) {
    calls.push({ url, options });
    if (hostError) throw new Error('offline');
    return { status: 200, text: async () => JSON.stringify({ success: true, data: entries }) };
  } };
  const fallback = { async resolve(value, context) {
    originals.push({ value, context });
    return { url: value.url, original: true };
  } };
  const resolver = createCatalogTorboxResolver({ http, fallback, now, tryUnsupported: () => tries,
    getKey: () => currentKey, log: message => logs.push(message),
    createClient: token => ({ async prepare(url, context) {
      prepared.push({ token, url, context });
      if (prepareError) throw prepareError;
      context.onProgress({ progress: 0.5 });
      return { url: CDN, sizeBytes: 1234, filename: 'actual-game.zip' };
    } }),
  });
  return { ...resolver, calls, originals, prepared, logs, setKey: value => { currentKey = value; } };
}

test('online supported catalog links convert with actual file size and intact release metadata', async () => {
  const h = harness(), entry = release(), before = structuredClone(entry), progress = [];
  const result = await h.resolve(entry, { catalog: true, onProgress: value => progress.push(value) });
  assert.deepEqual(result, { url: CDN, rejectHtml: true, expectedBytes: 1234, viaTorbox: true });
  assert.deepEqual(entry, before);
  assert.equal(h.originals.length, 0);
  assert.equal(h.prepared[0].url, PAGE);
  assert.equal(h.prepared[0].token, 'test-key');
  assert.deepEqual(progress, [{ service: 'TorBox', progress: 0 }, { service: 'TorBox', progress: 0.5 }, null]);
  assert.equal(h.calls[0].options.headers, undefined, 'the public host list never receives credentials');
});

test('a saved key enables conversion dynamically without restarting the resolver', async () => {
  const h = harness({ key: '' });
  assert.equal((await h.resolve(release(), { catalog: true })).original, true);
  assert.equal(h.calls.length, 0);
  h.setKey('new-key');
  assert.equal((await h.resolve(release(), { catalog: true })).url, CDN);
  assert.equal(h.prepared[0].token, 'new-key');
});

test('offline and unsupported hosts retain the original download flow', async () => {
  for (const entries of [rows(false), [], rows('true')]) {
    const h = harness({ entries });
    assert.equal((await h.resolve(release(), { catalog: true })).original, true);
    assert.equal(h.prepared.length, 0);
  }
});

test('host matching accepts subdomains and rejects domain suffix spoofing', () => {
  assert.ok(matchingHost(rows(true), 'files.datanodes.to'));
  assert.equal(matchingHost(rows(true), 'datanodes.to.evil.example'), undefined);
  assert.equal(matchingHost(rows(true), 'notdatanodes.to'), undefined);
  assert.equal(matchingHost([{ domains: ['.*'] }], 'datanodes.to'), undefined);
});

test('manual/captured links, authenticated links and manifests never auto-convert', async () => {
  for (const [entry, context] of [
    [release(), {}], [release(), { catalog: false }],
    [release(), { catalog: true, directURL: 'https://final.example/file.pkg' }],
    [{ ...release(), manifestUrl: 'https://manifest.example/set.json' }, { catalog: true }],
    [{ ...release(), headers: { Authorization: 'private' } }, { catalog: true }],
  ]) {
    const h = harness();
    assert.equal((await h.resolve(entry, context)).original, true);
    assert.equal(h.calls.length, 0);
    assert.equal(h.prepared.length, 0);
  }
});

test('host list caches refresh and outages back off before retrying', async () => {
  let clock = 1000;
  const h = harness({ now: () => clock });
  await h.resolve(release(), { catalog: true });
  await h.resolve(release(), { catalog: true });
  assert.equal(h.calls.length, 1);
  clock += 5 * 60e3;
  await h.resolve(release(), { catalog: true });
  assert.equal(h.calls.length, 2);
  const broken = harness({ hostError: true, now: () => clock });
  await broken.resolve(release(), { catalog: true });
  await broken.resolve(release(), { catalog: true });
  assert.equal(broken.calls.length, 1);
  assert.equal(broken.prepared.length, 0);
  clock += 30000;
  await broken.resolve(release(), { catalog: true });
  assert.equal(broken.calls.length, 2);
});

test('conversion errors fall back without logging keys or resetting the original release', async () => {
  const h = harness({ prepareError: new Error('denied https://host/?token=test-key') });
  const entry = release();
  assert.equal((await h.resolve(entry, { catalog: true })).original, true);
  assert.equal(h.originals[0].value, entry);
  assert.ok(!h.logs.join('\n').includes('test-key'));
});

test('cancellation never falls through to another download attempt', async () => {
  const signal = { aborted: true };
  const h = harness({ prepareError: new Error('Cancelled') });
  await assert.rejects(h.resolve(release(), { catalog: true, signal }), /Cancelled/);
  assert.equal(h.originals.length, 0);
  assert.equal(h.prepared[0].context.signal, signal);
});

test('the real TorBox client submits the original catalog URL and resolves its web download', async () => {
  const calls = [];
  const ok = data => ({ success: true, data });
  const http = { async request(url, options = {}) {
    calls.push({ url, options });
    const body = url.endsWith('/hosters') ? ok(rows(true))
      : url.endsWith('/createwebdownload') ? ok({ web_id: 7 })
      : url.includes('/mylist?') ? ok({ id: 7, download_finished: true,
        files: [{ id: 3, name: 'game.zip', size: 1234 }] })
      : ok(CDN);
    return { status: 200, text: async () => JSON.stringify(body) };
  } };
  const resolver = createCatalogTorboxResolver({ http, getKey: () => 'test-key',
    fallback: { resolve: () => assert.fail('unexpected original download') }, log() {} });
  assert.equal((await resolver.resolve(release(), { catalog: true })).url, CDN);
  const create = calls.find(call => call.url.endsWith('/createwebdownload'));
  assert.equal(new URLSearchParams(create.options.body).get('link'), PAGE);
  assert.equal(create.options.headers.Authorization, 'Bearer test-key');
  assert.match(calls.at(-1).url, /web_id=7&file_id=3$/);
});

/** Resolves through the harness and returns the result with the skip TorBox reported, if any. */
async function resolveWithSkip(h, entry) {
  let skip;
  const result = await h.resolve(entry, { catalog: true, onTorboxSkip: value => { skip = value; } });
  return { result, skip };
}

test('a release over the host per-link limit skips TorBox before asking it and says why', async () => {
  const entries = [{ ...rows(true)[0], per_link_size_limit: 100 }];
  const h = harness({ entries });
  const { result, skip } = await resolveWithSkip(h, { ...release(), sizeBytes: 101 });
  assert.equal(result.original, true);
  assert.equal(h.prepared.length, 0);
  assert.deepEqual(skip, { reason: 'size', host: 'datanodes.to', limitBytes: 100 });
});

test('a release within the host per-link limit still converts', async () => {
  const entries = [{ ...rows(true)[0], per_link_size_limit: 100 }];
  const { result, skip } = await resolveWithSkip(harness({ entries }), { ...release(), sizeBytes: 100 });
  assert.equal(result.url, CDN);
  assert.equal(skip, undefined);
});

test('TorBox refusing the file as too big reports the size reason', async () => {
  const { result, skip } = await resolveWithSkip(harness({ prepareError: new Error('File size too big.') }), release());
  assert.equal(result.original, true);
  assert.deepEqual(skip, { reason: 'size', host: 'datanodes.to' });
});

test('other conversion failures and offline hosts report their reason without error text', async () => {
  const failed = await resolveWithSkip(harness({ prepareError: new Error('denied test-key') }), release());
  assert.deepEqual(failed.skip, { reason: 'failed', host: 'datanodes.to' });
  const offline = await resolveWithSkip(harness({ entries: rows(false) }), release());
  assert.deepEqual(offline.skip, { reason: 'offline', host: 'datanodes.to' });
});

test('hosts TorBox does not support and releases without a key report nothing', async () => {
  assert.equal((await resolveWithSkip(harness({ entries: [] }), release())).skip, undefined);
  assert.equal((await resolveWithSkip(harness({ key: '' }), release())).skip, undefined);
});

test('with the setting on, an offline or unlisted host is tried anyway', async () => {
  for (const entries of [rows(false), []]) {
    const h = harness({ entries, tries: true });
    assert.deepEqual(await h.resolve(release(), { catalog: true }), { url: CDN, rejectHtml: true, expectedBytes: 1234, viaTorbox: true });
    assert.equal(h.prepared.length, 1);
    assert.equal(h.originals.length, 0);
  }
});

const VIKING = 'https://vikingfile.com/f/Ab01234567';
const VIKING_LIMIT = 107374182400;
const vikingRows = [{ name: 'ViKiNG FiLE', domains: ['vikingfile.com', 'vikingf1le.us.to', 'vik1ngfile.site'],
  status: true, per_link_size_limit: VIKING_LIMIT }];
const viking = sizeBytes => ({ ...release(), url: VIKING, browserUrl: VIKING, sizeBytes });

test('a vikingfile page converts through TorBox with the setting off', async () => {
  const h = harness({ entries: vikingRows });
  const { result, skip } = await resolveWithSkip(h, viking(999));
  assert.equal(result.url, CDN);
  assert.equal(h.prepared[0].url, VIKING);
  assert.equal(h.originals.length, 0);
  assert.equal(skip, undefined);
  assert.ok(h.logs.includes('[torbox-auto] vikingfile.com needs the browser on its own; converting through TorBox'));
});

test('a vikingfile file over the host cap is skipped with the setting off and converted with it on', async () => {
  const off = harness({ entries: vikingRows });
  const { result, skip } = await resolveWithSkip(off, viking(VIKING_LIMIT + 1));
  assert.equal(result.original, true);
  assert.equal(off.prepared.length, 0);
  assert.deepEqual(skip, { reason: 'size', host: 'vikingfile.com', limitBytes: VIKING_LIMIT });
  const on = harness({ entries: vikingRows, tries: true });
  assert.equal((await on.resolve(viking(VIKING_LIMIT + 1), { catalog: true })).url, CDN);
  assert.equal(on.prepared[0].url, VIKING);
});

test('an unrelated host with no entry falls back untouched with the setting off', async () => {
  const h = harness({ entries: vikingRows }), entry = release();
  const { result, skip } = await resolveWithSkip(h, entry);
  assert.equal(result.original, true);
  assert.equal(h.originals[0].value, entry);
  assert.equal(h.prepared.length, 0);
  assert.equal(skip, undefined);
});

test('with the setting on, a file over the host cap is still offered to TorBox', async () => {
  const capped = [{ name: 'Data Nodes', domains: ['datanodes.to'], status: true, per_link_size_limit: 500 }];
  const h = harness({ entries: capped, tries: true });
  assert.deepEqual(await h.resolve(release(), { catalog: true }), { url: CDN, rejectHtml: true, expectedBytes: 1234, viaTorbox: true });
  assert.equal(h.prepared.length, 1);
});