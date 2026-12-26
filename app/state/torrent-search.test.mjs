import assert from 'node:assert/strict';
import test from 'node:test';
import {cancellation} from './download-sources.js';

const {TRACKERS, createApibaySource, createSolidtorrentSource, createTorrentSearch, magnetFrom, speedClass} = await import('./torrent-search.js');

// Nothing here talks to a tracker: the HTTP answers are replayed, so the console test is the one
// that proves the real mirror.

const DOOM_PS5 = {id: '123', name: 'DOOM.The.Dark.Ages.PS5', category: '403', info_hash: '7ACF8FB590B2060DD9C3146EF770169D593433B0', seeders: '120', leechers: '30', size: '3959422976', added: '1700000000'};
const DOOM_PS4 = {id: '456', name: 'DOOM Eternal [PS4]', category: 403, info_hash: '1111111111111111111111111111111111111111', seeders: '5', leechers: '1', size: '1000', added: '1700000001'};
const NO_RESULTS = {id: '0', name: 'No results returned', info_hash: '0'.repeat(40), seeders: '0', leechers: '0', size: '0'};

function fakeHttp(routes) {
  const calls = [];
  return {
    calls,
    async request(url, options = {}) {
      calls.push({url, options});
      const route = routes.find((entry) => entry.match.test(url));
      if (!route) throw new Error('unexpected request: ' + url);
      const answer = typeof route.answer === 'function' ? route.answer(url, options) : route.answer;
      if (answer.error) throw answer.error;
      return {
        status: answer.status ?? 200,
        ok: (answer.status ?? 200) < 400,
        async json() { return answer.body; },
        async text() { return JSON.stringify(answer.body); }
      };
    }
  };
}

test('magnet carries the hash lowercase, the encoded name and every tracker', () => {
  const magnet = magnetFrom('7ACF8FB590B2060DD9C3146EF770169D593433B0', 'debian 12');
  assert.ok(magnet.startsWith('magnet:?xt=urn:btih:7acf8fb590b2060dd9c3146ef770169d593433b0'));
  assert.ok(magnet.includes('&dn=debian%2012'));
  assert.equal(magnet.match(/&tr=/g).length, TRACKERS.length);
  for (const tracker of TRACKERS) assert.ok(magnet.includes(encodeURIComponent(tracker)));
});

test('apibay entries map to results; the no-results sentinel is dropped', async () => {
  const http = fakeHttp([{match: /apibay\.org\/q\.php/, answer: {body: [
    DOOM_PS5, DOOM_PS4, NO_RESULTS,
    {...DOOM_PS5, info_hash: '0'.repeat(40)},
    {...DOOM_PS4, info_hash: 'invalid'}
  ]}}]);
  const source = createApibaySource({http});
  const results = await source.search('DOOM');
  assert.equal(results.length, 2);
  const game = results[0];
  assert.equal(game.hash, '7acf8fb590b2060dd9c3146ef770169d593433b0');
  assert.equal(game.seeds, 120);
  assert.equal(game.peers, 30);
  assert.equal(game.size, 3959422976);
  assert.ok(game.magnet.startsWith('magnet:?xt=urn:btih:' + game.hash));
  assert.equal(game.source, 'apibay');
  assert.equal(game.page, 'https://thepiratebay.org/description.php?id=123');
});

test('DOOM is scoped to PlayStation and mixed responses keep only PS4 and PS5', async () => {
  const rows = [
    {...DOOM_PS5, category: '207', seeders: '900'},
    {...DOOM_PS5, category: '101', seeders: '900'},
    {...DOOM_PS4, category: '505', seeders: '900'},
    {...DOOM_PS4, category: undefined, seeders: '900'},
    {...DOOM_PS4, category: '403/505', seeders: '900'},
    {...DOOM_PS4, category: '401', seeders: '900'},
    {...DOOM_PS4, category: '408', seeders: '900'},
    {...DOOM_PS4, name: 'Doom.3.BFG.Edition.PS3-DUPLEX', seeders: '900'},
    {...DOOM_PS4, name: 'Doom 6in1 - Col.Disc [PSX]', seeders: '900'},
    DOOM_PS5,
    DOOM_PS4
  ];
  const http = fakeHttp([{match: /./, answer: {body: rows}}]);
  const search = createTorrentSearch({sources: [createApibaySource({http})]});
  const {results, errors} = await search.search(' DOOM ');
  assert.equal(http.calls[0].url, 'https://apibay.org/q.php?q=DOOM&cat=403');
  assert.deepEqual(errors, []);
  assert.deepEqual(results.map(row => row.title), [DOOM_PS5.name, DOOM_PS4.name]);
});

test('generation labels and complete product IDs identify PS4 and PS5', async () => {
  const titles = ['Game_PlayStation_4', 'Game [PlayStation 5]', 'Game[CUSA01127]', 'Game.PPSA10000'];
  const other = ['Game PS2', 'Game PS3', 'Game PSP', 'Game PS Vita', 'Game for PlayStation', 'Game PS400', 'Game XCUSA01127', 'Game PPSA100001'];
  const source = createApibaySource({http: fakeHttp([{match: /./, answer: {body: [
    ...titles, ...other
  ].map(name => ({...DOOM_PS4, name}))}}])});
  assert.deepEqual((await source.search('Game')).map(row => row.title), titles);
});

test('legacy, unmarked and explicitly PC releases stay hidden without a fallback', async () => {
  const body = [
    {...DOOM_PS4, name: 'DOOM 3 BFG Edition 3.55 FIX EBOOT by duplex'},
    {...DOOM_PS5, name: 'DOOM 3: BFG Edition [R.G. Mechanics]', category: '401'},
    ...['DOOM PS4 [R.G. Mechanics]', 'DOOM PS5 [Р.Г. Механики]', 'DOOM for PC (PS4 port)', 'DOOM PS4 (ShadPS4)', 'DOOM PS5 Windows', 'DOOM PS4 GOG'].map(name => ({...DOOM_PS4, name}))
  ];
  const http = fakeHttp([{match: /./, answer: {body}}]);
  const search = createTorrentSearch({sources: [createApibaySource({http})]});
  assert.deepEqual(await search.search('DOOM'), {results: [], errors: []});
  assert.equal(http.calls.length, 1, 'do not retry the search without a category');
});

test('a down mirror falls through to the next base URL', async () => {
  const http = fakeHttp([
    {match: /one\.example/, answer: {error: new Error('blocked')}},
    {match: /two\.example/, answer: {body: [DOOM_PS5]}}
  ]);
  const source = createApibaySource({http, baseUrls: ['https://one.example', 'https://two.example']});
  const results = await source.search('DOOM');
  assert.equal(results.length, 1);
  assert.equal(http.calls.length, 2);
});

test('a non-200 answer on every mirror rejects the search', async () => {
  const http = fakeHttp([{match: /apibay\.org/, answer: {status: 502, body: []}}]);
  const source = createApibaySource({http});
  await assert.rejects(() => source.search('DOOM'), /HTTP 502/);
});

test('a JSON error object is a failed mirror, not an empty search', async () => {
  const http = fakeHttp([
    {match: /one\.example/, answer: {body: {error: 'temporarily unavailable'}}},
    {match: /two\.example/, answer: {body: [DOOM_PS5]}}
  ]);
  const source = createApibaySource({http, baseUrls: ['https://one.example', 'https://two.example']});
  assert.equal((await source.search('DOOM'))[0]?.title, DOOM_PS5.name);
  assert.equal(http.calls.length, 2);

  const broken = createApibaySource({http, baseUrls: ['https://one.example']});
  const {results, errors} = await createTorrentSearch({sources: [broken]}).search('DOOM');
  assert.deepEqual(results, []);
  assert.equal(errors[0]?.source, 'apibay');
  assert.match(errors[0].message, /invalid response/i);
});

test('a successful no-results response has no errors', async () => {
  const source = createApibaySource({http: fakeHttp([{match: /./, answer: {body: [NO_RESULTS]}}])});
  assert.deepEqual(await createTorrentSearch({sources: [source]}).search('no results'), {results: [], errors: []});
});

test('cancellation reaches the active request without starting another mirror', async () => {
  const cancel = cancellation();
  const calls = [];
  const http = {
    request(url, {signal}) {
      calls.push(url);
      if (signal.aborted) return Promise.reject(new Error('Cancelled.'));
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('Cancelled.'))));
    }
  };
  const source = createApibaySource({http, baseUrls: ['https://one.example', 'https://two.example']});
  const pending = source.search('DOOM', {signal: cancel.signal});
  cancel.cancel();
  await assert.rejects(pending, /cancelled/i);
  await assert.rejects(source.search('another game', {signal: cancel.signal}), /cancelled/i);
  assert.deepEqual(calls, ['https://one.example/q.php?q=DOOM&cat=403']);
});

test('merged search dedups by hash, keeps the strongest seeds and sorts by them', async () => {
  const stronger = {...DOOM_PS5, seeders: '200'};
  const first = createApibaySource({http: fakeHttp([{match: /./, answer: {body: [DOOM_PS5, DOOM_PS4]}}])});
  const second = {...createApibaySource({http: fakeHttp([{match: /./, answer: {body: [stronger]}}])}), id: 'mirror', name: 'Mirror'};
  const search = createTorrentSearch({sources: [first, second]});
  const {results, errors} = await search.search('DOOM');
  assert.deepEqual(errors, []);
  assert.equal(results.length, 2);
  assert.equal(results[0].seeds, 200);
  assert.equal(results[0].hash, DOOM_PS5.info_hash.toLowerCase());
  assert.equal(results[1].seeds, 5);
});

const SOLID_PS5 = {id: 'a', infohash: 'ABCDEF0123456789ABCDEF0123456789ABCDEF01', title: '[PS5] God of War Ragnarok (PPSA08330) v5.005', size: 90000000000, category: 1, subCategory: 11, seeders: 40, leechers: 7, createdAt: '2026-01-02T03:04:05.000Z'};
const SOLID_UNLABELLED = {...SOLID_PS5, infohash: '2222222222222222222222222222222222222222', title: 'God of War Ragnarok', seeders: 9};
const SOLID_PS4 = {...SOLID_PS5, infohash: '3333333333333333333333333333333333333333', title: '-PS4-THE LAST OF US PART II', subCategory: 10, seeders: 3};
const SOLID_PC = {...SOLID_PS5, infohash: '4444444444444444444444444444444444444444', title: 'God of War Ragnarok [FitGirl Repack]', subCategory: 2};

test('Bitsearch keeps PS4 and PS5 rows, including its own PS5 mark, and drops PC', async () => {
  const http = fakeHttp([{match: /solidtorrents\.to/, answer: {body: {results: [SOLID_PS5, SOLID_UNLABELLED, SOLID_PS4, SOLID_PC, {...SOLID_PC, subCategory: 11}]}}}]);
  const results = await createSolidtorrentSource({http}).search('god of war');
  assert.equal(http.calls[0].url, 'https://bitsearch.eu/api/v1/search?q=god%20of%20war&category=1');
  assert.deepEqual(results.map(row => row.title), [SOLID_PS5.title, SOLID_UNLABELLED.title, SOLID_PS4.title]);
  const hash = SOLID_PS5.infohash.toLowerCase();
  assert.deepEqual(results[0], {
    hash, title: SOLID_PS5.title, size: 90000000000, seeds: 40, peers: 7, added: Date.parse(SOLID_PS5.createdAt),
    magnet: magnetFrom(hash, SOLID_PS5.title), source: 'bitsearch', sourceName: 'Bitsearch', page: ''
  });
});

test('Bitsearch drops malformed rows and the no-results sentinel', async () => {
  const http = fakeHttp([{match: /./, answer: {body: {results: [
    null, {}, NO_RESULTS,
    {...SOLID_PS5, infohash: 'invalid'},
    {...SOLID_PS5, infohash: '0'.repeat(40)},
    {...SOLID_PS5, title: ''}
  ]}}}]);
  assert.deepEqual(await createSolidtorrentSource({http}).search('nothing'), []);
});

test('Bitsearch retries a 429 once, then reports the source as failed', async () => {
  const answers = [{status: 429}, {body: {results: [SOLID_PS5]}}];
  const http = fakeHttp([{match: /./, answer: () => answers.shift()}]);
  assert.equal((await createSolidtorrentSource({http, retryMs: 0}).search('god of war')).length, 1);
  assert.equal(http.calls.length, 2);

  const limited = fakeHttp([{match: /./, answer: {status: 429}}]);
  await assert.rejects(createSolidtorrentSource({http: limited, retryMs: 0}).search('god of war'), /HTTP 429/);
  assert.equal(limited.calls.length, 4);
});

test('cancelling ends the Bitsearch retry wait without asking again', async () => {
  const cancel = cancellation();
  const http = fakeHttp([{match: /./, answer: {status: 429}}]);
  const pending = createSolidtorrentSource({http, retryMs: 60000}).search('god of war', {signal: cancel.signal});
  await new Promise(resolve => setImmediate(resolve));
  cancel.cancel();
  await assert.rejects(pending, /cancelled/i);
  assert.equal(http.calls.length, 1);
});

test('apibay and Bitsearch merge by hash, keeping the stronger row under its own source name', async () => {
  const shared = {...SOLID_PS5, infohash: DOOM_PS5.info_hash, title: 'DOOM The Dark Ages [PS5]', seeders: 300};
  const apibay = createApibaySource({http: fakeHttp([{match: /./, answer: {body: [DOOM_PS5, DOOM_PS4]}}])});
  const solid = createSolidtorrentSource({http: fakeHttp([{match: /./, answer: {body: {results: [shared]}}}])});
  const {results, errors} = await createTorrentSearch({sources: [apibay, solid]}).search('DOOM');
  assert.deepEqual(errors, []);
  assert.deepEqual(results.map(row => [row.seeds, row.sourceName]), [[300, 'Bitsearch'], [5, 'The Pirate Bay']]);
});

test('a failed source is a reported error, never a failed search', async () => {
  const good = createApibaySource({http: fakeHttp([{match: /./, answer: {body: [DOOM_PS4]}}])});
  const bad = {
    id: 'dead', name: 'Dead source',
    search() { throw new Error('DNS says no'); }
  };
  const {results, errors} = await createTorrentSearch({sources: [bad, good]}).search('DOOM');
  assert.equal(results.length, 1);
  assert.equal(results[0].title, DOOM_PS4.name);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].source, 'dead');
  assert.match(errors[0].message, /DNS says no/);
});

test('a blank query asks nothing', async () => {
  const http = fakeHttp([{match: /./, answer: {body: [DOOM_PS5]}}]);
  const search = createTorrentSearch({sources: [createApibaySource({http})]});
  assert.deepEqual(await search.search('   '), {results: [], errors: []});
  assert.equal(http.calls.length, 0);
});

test('speed classes read the swarm size', () => {
  assert.equal(speedClass(200), 'high');
  assert.equal(speedClass(20), 'high');
  assert.equal(speedClass(19), 'medium');
  assert.equal(speedClass(5), 'medium');
  assert.equal(speedClass(4), 'low');
  assert.equal(speedClass(0), 'low');
});
