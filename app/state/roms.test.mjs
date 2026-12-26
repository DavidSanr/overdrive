import assert from 'node:assert/strict';
import test from 'node:test';

const { MAX_RESULTS, PLATFORMS, downloadURL, filesOf, installName, normalize, platformOf, search, targetFolder } = await import('./roms.js');

// Nothing here talks to Archive.org: the metadata answers are replayed.

const N64 = platformOf('n64');

function fakeHttp(files, status = 200) {
  const calls = [];
  return {
    calls,
    async request(url, options = {}) {
      calls.push({url, options});
      return {status, ok: status < 400, async json() { return {files}; }};
    }
  };
}

const ROM_FILES = [
  {name: 'Super Mario 64 (USA).z64', size: '8388608', source: 'original'},
  {name: 'Zelda (Europe).z64', size: '4194304', source: 'original'},
  {name: 'Pokemon (Japan) (Rev 1).n64', size: '2048', source: 'original'},
  {name: 'Mario (USA).v64', size: '1024', source: 'original'},
  {name: 'N64ROMsPACK_meta.xml', size: '900', source: 'original'},
  {name: 'N64ROMsPACK_archive.torrent', size: '900', source: 'original'},
  {name: '__ia_thumb.jpg', size: '900', source: 'derived'},
  {name: 'collection.sqlite', size: '900', source: 'derived'},
  {name: 'Readme.txt', size: '900', source: 'original'},
  {name: 'folder/game.z64', size: '900', source: 'original'}
];

test('only the platform extensions survive, and a derived file never does', async () => {
  const files = await filesOf(N64, {http: fakeHttp(ROM_FILES)});
  assert.deepEqual(files.map(file => file.name), [
    'Mario (USA).v64', 'Pokemon (Japan) (Rev 1).n64', 'Super Mario 64 (USA).z64', 'Zelda (Europe).z64'
  ]);
  assert.equal(files[0].size, 1024);
  assert.equal(files[0].item, 'N64ROMsPACK');
  assert.ok(files[0].url.startsWith('https://archive.org/download/N64ROMsPACK/'));
});

test('a collection is read once and the second search costs nothing', async () => {
  const http = fakeHttp(ROM_FILES);
  const cache = new Map();
  await search(N64, 'mario', {http, cache});
  const before = http.calls.length;
  await search(N64, 'zelda', {http, cache});
  assert.equal(http.calls.length, before);
});

test('search is diacritic and case blind and needs every token', async () => {
  const http = fakeHttp([{name: 'Pokémon Stadium (Été).z64', size: '1'}]);
  assert.deepEqual((await search(N64, '  POKEMON   ete ', {http, cache: new Map()})).map(row => row.name),
    ['Pokémon Stadium (Été).z64']);
  assert.deepEqual(await search(N64, 'pokemon rouge', {http, cache: new Map()}), []);
});

test('the list is capped', async () => {
  const many = Array.from({length: MAX_RESULTS + 10}, (_, i) => ({name: `Game ${String(i).padStart(3, '0')}.z64`, size: '1'}));
  assert.equal((await search(N64, 'game', {http: fakeHttp(many), cache: new Map()})).length, MAX_RESULTS);
});

test('a blank query asks nothing', async () => {
  const http = fakeHttp(ROM_FILES);
  assert.deepEqual(await search(N64, '   ', {http}), []);
  assert.equal(http.calls.length, 0);
});

test('a non-200 metadata answer fails', async () => {
  await assert.rejects(() => filesOf(N64, {http: fakeHttp([], 404)}), /did not answer/);
});

test('download links encode each segment', () => {
  assert.equal(downloadURL('an item', 'Super Mario 64 (USA) #1.z64'),
    'https://archive.org/download/an%20item/Super%20Mario%2064%20(USA)%20%231.z64');
});

test('the folder falls back to /data/roms when the emulator folder is absent', () => {
  assert.equal(targetFolder(N64, {exists: () => true}), '/data/mupen64plus/roms');
  assert.equal(targetFolder(N64, {exists: () => false}), '/data/roms/n64');
  assert.equal(targetFolder(platformOf('snes'), {exists: () => false}), '/data/roms/snes');
});

test('a name is one filesystem segment', () => {
  assert.equal(installName('Super Mario 64 (USA).z64'), 'Super Mario 64 (USA).z64');
  assert.equal(installName('a/b:c*z?.z64'), 'b_c_z_.z64');
  assert.equal(installName('../'), 'game.rom');
});

test('the normalized name keeps letters and digits only', () => {
  assert.equal(normalize('  Pokémon™  Stadium: (USA)  '), 'pokemon stadium usa');
});

test('every platform has its own folder and extensions', () => {
  assert.equal(new Set(PLATFORMS.map(platform => platform.folder)).size, PLATFORMS.length);
  for (const platform of PLATFORMS) assert.ok(platform.extensions.length && platform.items.length && platform.label.startsWith('roms.platform.'));
});
