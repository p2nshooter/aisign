import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Pusat from '../src/pusat.js';
import { BISNIS, PLATFORM, bisnisDari } from '../src/bisnis.js';
import * as LI from '../src/linkedin.js';
import app from '../src/index.js';

/** R2 palsu dengan etag, onlyIf (etagDoesNotMatch '*') dan list. */
function r2() {
  const m = new Map();
  let n = 0;
  return {
    m,
    get: async (k) => (m.has(k) ? { etag: m.get(k).etag, text: async () => m.get(k).v } : null),
    put: async (k, v, o = {}) => {
      if (o.onlyIf?.etagDoesNotMatch === '*' && m.has(k)) return null;
      const etag = `e${(n += 1)}`;
      m.set(k, { v: String(v), etag });
      return { key: k, etag };
    },
    delete: async (k) => { m.delete(k); },
    list: async ({ prefix }) => ({ objects: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
  };
}
const set = (S, k, v) => S.m.set(k, { v: JSON.stringify(v), etag: 'x' });
const baca = (S, k) => JSON.parse(S.m.get(k).v);
function linkedinSiap(S) {
  set(S, 'private/social-credentials.json', { pinterest: { app_id: 'p' }, linkedin: { apps: { AXTO: { client_id: 'cid', client_secret: 'rahasia' } } } });
  set(S, 'private/oauth/linkedin.json', { access_token: 'tok', expires_at: Date.parse('2027-02-01T00:00:00Z'), sub: 'abc123' });
}
function linkedin() {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, init });
    if (url.endsWith('/rest/posts')) return new Response('', { status: 201, headers: { 'x-restli-id': 'urn:li:share:9' } });
    return new Response('{}', { status: 404 });
  };
  return { f, calls };
}
const JAM = (hhmm) => Date.parse(`2026-12-29T${hhmm}:00+07:00`);

test('daftar bisnis: id unik, kanal unik per bisnis, setiap kanal punya platform yang dikenal', () => {
  const ids = BISNIS.map((b) => b.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const b of BISNIS) {
    assert.equal(new Set(b.kanal.map((k) => k.id)).size, b.kanal.length, b.id);
    for (const k of b.kanal) assert.ok(PLATFORM[k.platform], `${b.id}/${k.id}`);
  }
  assert.deepEqual(bisnisDari('axto-io').kanal.filter((k) => k.platform === 'x').map((k) => k.akun), ['@axtodigital', '@KPinisi', '@Flagship_2026']);
});

test('bawaan: semua bisnis dan kanal MATI; cron tidak memposting apa pun', async () => {
  const S = r2(); linkedinSiap(S);
  for (const b of BISNIS) {
    const c = await Pusat.bacaCfg({ STORE: S }, b);
    assert.equal(c.aktif, false);
    for (const k of Object.values(c.kanal)) assert.equal(k.aktif, false);
  }
  const L = linkedin();
  assert.deepEqual(await Pusat.tick({ STORE: S }, L.f, JAM('12:00')), {});
  assert.equal(L.calls.length, 0);
});

test('rapikan: jatah dibatasi platform, kanal bisnis lain diabaikan, jam tidak boleh terbalik', () => {
  const b = bisnisDari('axto-io');
  const c = Pusat.rapikan(b, { aktif: true, kanal: { 'x-kpinisi': { aktif: true, jatah: 99, mulai: '09:00', selesai: '08:00' }, linkedin: { aktif: true } } });
  assert.equal(c.kanal['x-kpinisi'].jatah, 17);
  assert.equal(c.kanal['x-kpinisi'].selesai, '22:00');
  assert.equal(c.kanal.linkedin, undefined);
});

test('pengaturan tiap bisnis tersimpan terpisah', async () => {
  const S = r2();
  await Pusat.simpanCfg({ STORE: S }, 'xaa', { aktif: true });
  assert.equal(baca(S, 'aisign/bisnis/xaa/cfg.json').aktif, true);
  assert.equal(S.m.has('aisign/bisnis/axto-dev/cfg.json'), false);
  await assert.rejects(Pusat.simpanCfg({ STORE: S }, 'tidak-ada', {}), /bisnis/);
});

test('menyala tanpa konten → tidak memposting; kanal tanpa adaptor → dilewati', async () => {
  const S = r2(); linkedinSiap(S);
  await Pusat.simpanCfg({ STORE: S }, 'axto-dev', { aktif: true, kanal: { linkedin: { aktif: true } } });
  await Pusat.simpanCfg({ STORE: S }, 'axto-io', { aktif: true, kanal: { 'x-axtodigital': { aktif: true } } });
  const L = linkedin();
  assert.deepEqual(await Pusat.tick({ STORE: S }, L.f, JAM('12:00')), { 'axto-dev/linkedin': 'tanpa_konten', 'axto-io/x-axtodigital': 'adaptor_belum' });
  assert.equal(L.calls.length, 0);
});

test('slot: jatah dibagi rata di jam mulai–selesai; satu slot hanya sekali terbit, hanya untuk bisnisnya sendiri', async () => {
  const S = r2(); linkedinSiap(S);
  await Pusat.simpanCfg({ STORE: S }, 'xaa', { aktif: true, kanal: { linkedin: { aktif: true, jatah: 2, mulai: '08:00', selesai: '20:00' } } });
  set(S, 'aisign/bisnis/xaa/konten.json', [{ id: 'k1', teks: 'Halo dari xaa', tautan: 'https://xaa.es', tagar: ['Web'] }, { id: 'k2', teks: 'Dua' }]);
  set(S, 'aisign/bisnis/axto-dev/konten.json', [{ id: 'lain', teks: 'Bukan xaa' }]);
  const L = linkedin();
  assert.deepEqual(await Pusat.tick({ STORE: S }, L.f, JAM('07:00')), { 'xaa/linkedin': 'nanti' });
  assert.deepEqual(await Pusat.tick({ STORE: S }, L.f, JAM('08:05')), { 'xaa/linkedin': 'terbit' });
  assert.deepEqual(await Pusat.tick({ STORE: S }, L.f, JAM('08:15')), { 'xaa/linkedin': 'diambil' });
  assert.deepEqual(await Pusat.tick({ STORE: S }, L.f, JAM('14:05')), { 'xaa/linkedin': 'terbit' });
  const posts = L.calls.filter((c) => c.url.endsWith('/rest/posts')).map((c) => JSON.parse(c.init.body));
  assert.equal(posts.length, 2);
  assert.ok(posts.every((p) => !p.commentary.includes('Bukan xaa')));
  assert.equal(posts[0].author, 'urn:li:person:abc123');
  assert.equal(baca(S, 'aisign/bisnis/xaa/riwayat/20261229/linkedin_0.json').status, 'terbit');
});

test('ID halaman diisi → posting atas nama halaman; sambungan minta izin halaman', async () => {
  const S = r2(); linkedinSiap(S);
  await Pusat.simpanCfg({ STORE: S }, 'axto-dev', { aktif: true, kanal: { linkedin: { aktif: true, jatah: 1, org: 'urn:li:organization:42' } } });
  set(S, 'aisign/bisnis/axto-dev/konten.json', [{ id: 'k', teks: 'AXTO' }]);
  const L = linkedin();
  await Pusat.tick({ STORE: S }, L.f, JAM('12:00'));
  assert.equal(JSON.parse(L.calls.find((c) => c.url.endsWith('/rest/posts')).init.body).author, 'urn:li:organization:42');
  assert.equal(await Pusat.linkedinPakaiHalaman({ STORE: S }), true);
});

test('ringkasan: semua bisnis, jatah per platform, tanpa token atau secret', async () => {
  const S = r2(); linkedinSiap(S);
  const r = await Pusat.ringkasan({ STORE: S }, JAM('12:00'));
  assert.equal(r.bisnis.length, BISNIS.length);
  assert.equal(r.platform.x.jatah, 17);
  const t = JSON.stringify(r);
  assert.doesNotMatch(t, /"tok"|rahasia|abc123|cid/);
});

test('LinkedIn: aplikasi digabung tanpa menyentuh kredensial lain; token diperbarui 7 hari sebelum habis', async () => {
  const S = r2(); linkedinSiap(S);
  await LI.simpanAplikasi({ STORE: S }, { client_id: 'baru', client_secret: 's2' });
  assert.equal(baca(S, 'private/social-credentials.json').pinterest.app_id, 'p');
  const t = baca(S, 'private/oauth/linkedin.json');
  set(S, 'private/oauth/linkedin.json', { ...t, expires_at: JAM('12:00') + 3 * 86_400_000, refresh_token: 'r1' });
  const f = async () => new Response(JSON.stringify({ access_token: 'tok2', expires_in: 5_184_000 }), { status: 200 });
  assert.equal(await LI.rawatToken({ STORE: S }, f, JAM('12:00')), 'diperbarui');
  assert.equal(baca(S, 'private/oauth/linkedin.json').access_token, 'tok2');
});

test('router: API pusat butuh sesi', async () => {
  const env = { STORE: r2() };
  assert.equal((await app.fetch(new Request('https://aisign.my.id/api/pusat'), env)).status, 401);
  assert.equal((await app.fetch(new Request('https://aisign.my.id/api/bisnis', { method: 'POST', headers: { origin: 'https://aisign.my.id' }, body: '{}' }), env)).status, 401);
});
