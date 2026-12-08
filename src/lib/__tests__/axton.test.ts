import assert from 'node:assert/strict';
import test from 'node:test';
import { catalog, getGameMirrors, getSizedCoverUrl, normalizeHttpsUrl } from '../../data/catalog';
import { gateGame, lowRam, type Capabilities } from '../capability';
import {
  clearProbeCache,
  getCachedMirror,
  resolveMirror,
  setCachedMirror,
} from '../frameable';
import { shortGamepadName } from '../devices';
import { computeBaseTier } from '../quality';
import { DEFAULT_SETTINGS } from '../settings';
import { buildZipBlob, hexChecksum, parseZipBytes } from '../zip';

const desktopCap: Capabilities = {
  webgpu: true,
  deviceMemory: 8,
  cores: 8,
  lowRam: false,
  coarsePointer: false,
  reducedMotion: false,
  isTvHeuristic: false,
};

test('catalog has 25+ AAA/GTA-likes with mirrors & resume saves, plus WIP Cyberpunk and retro state saves', () => {
  const aaa = catalog.filter((g) => g.class === 'aaa');
  const retro = catalog.filter((g) => g.class === 'retro');
  assert.ok(aaa.length >= 25, `Expected >=25 AAA/GTA-like entries, got ${aaa.length}`);
  assert.equal(retro.length, 4);

  assert.ok(aaa.every((g) => g.saveType === 'resume'));
  assert.ok(retro.every((g) => g.saveType === 'state' && g.offline === true));
  assert.ok(aaa.every((g) => getGameMirrors(g).length >= 1));
  assert.ok(catalog.every((g) => !g.embedUrl || g.embedUrl.startsWith('https://')));
  assert.equal(normalizeHttpsUrl('http://example.com/p'), 'https://example.com/p');

  const cp = catalog.find((g) => g.slug === 'cyberpunk-2077')!;
  assert.equal(cp.wip, true);
  assert.equal(cp.gate.webgpu, true);
  assert.equal(cp.gate.minMem, 8);
});

test('mobile RAM & offline gating: 4-6GB phone handoffs heavy AAA, allows mobile GTA-likes; lowRam blocks heavy AAA', () => {
  const phone4Gb: Capabilities = {
    ...desktopCap,
    webgpu: false,
    deviceMemory: 4,
    cores: 8,
    coarsePointer: true,
  };
  const lowCap: Capabilities = { ...desktopCap, webgpu: false, deviceMemory: 2, cores: 2, lowRam: true };
  assert.equal(lowRam(2, 4), true);

  const gtaV = catalog.find((g) => g.slug === 'gta-v')!;
  const taipei = catalog.find((g) => g.slug === 'taipei-rush')!;
  const doom = catalog.find((g) => g.slug === 'doom-wasm')!;

  // 4GB phone -> handoff heavy AAA ("Desktop-class GPU needed"), play mobile GTA-likes inline
  const phoneGtaGate = gateGame(gtaV, phone4Gb, true);
  assert.equal(phoneGtaGate.allowed, true);
  assert.equal(phoneGtaGate.forceHandoff, true);
  assert.equal(gateGame(taipei, phone4Gb, true).forceHandoff, undefined);

  // 2GB lowRam -> block heavy AAA, allow retro with warn
  assert.equal(gateGame(gtaV, lowCap, true).allowed, false);
  assert.equal(gateGame(doom, lowCap, true).allowed, true);
  assert.equal(gateGame(doom, lowCap, true).warn, true);

  // Offline -> block remote, allow offline retro
  assert.deepEqual(gateGame(gtaV, desktopCap, false), {
    allowed: false,
    reason: 'Needs connection',
  });
  assert.equal(gateGame(doom, lowCap, false).allowed, true);
});

test('quality & bandwidth rules: saveData/2g forces 720p & small art; latency >150ms caps 1080p', () => {
  assert.equal(
    computeBaseTier(desktopCap, { ...DEFAULT_SETTINGS, thermalMode: '4k-best' }, 3840, 2, true, false, false),
    720
  );
  assert.equal(
    computeBaseTier(desktopCap, { ...DEFAULT_SETTINGS, thermalMode: '4k-best' }, 3840, 2, false, true, false),
    1080
  );
  assert.ok(
    getSizedCoverUrl(catalog[0].img, 2160, true).includes('header.jpg')
  );
});

test('resolveMirror caches working mirror, handles all-blocked cleanly, and .axtonsave ZIP round-trips', async () => {
  clearProbeCache();
  setCachedMirror('gta-v', 'https://v2.fiveplay.lol/');
  assert.equal(getCachedMirror('gta-v'), 'https://v2.fiveplay.lol/');
  const cachedRes = await resolveMirror('gta-v', ['https://v2.fiveplay.lol/']);
  assert.equal(cachedRes.status, 'ok');
  assert.equal(cachedRes.url, 'https://v2.fiveplay.lol/');

  const emptyRes = await resolveMirror('missing-test', []);
  assert.equal(emptyRes.status, 'blocked');
  assert.equal(emptyRes.url, null);

  const manifest = new TextEncoder().encode(JSON.stringify({ format: 'axtonsave-profile-v3', slots: [] }));
  const savData = new Uint8Array([1, 3, 5, 7]);
  const blob = buildZipBlob([
    { name: 'manifest.json', data: manifest },
    { name: 'doom-wasm/slot-0.sav', data: savData },
  ]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(hexChecksum(bytes).length, 8);
  assert.equal(parseZipBytes(bytes).length, 2);
  assert.equal(shortGamepadName('Wireless Controller (Vendor: 054c Product: 0ce6)'), 'DualSense Controller');
  assert.equal(shortGamepadName('Xbox Wireless Controller (Vendor: 045e Product: 0b13)'), 'Xbox Controller');
});
