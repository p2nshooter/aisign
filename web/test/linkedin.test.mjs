import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as LI from '../src/linkedin.js';
import { LIBRARY, libraryFor, postUrl } from '../src/linkedin-pustaka.js';
import app from '../src/index.js';

/** R2 palsu dengan etag, onlyIf (etagDoesNotMatch '*' / etagMatches) dan list. */
function r2() {
  const m = new Map();
  let n = 0;
  return {
    m,
    get: async (k) => (m.has(k) ? { etag: m.get(k).etag, text: async () => m.get(k).v } : null),
    put: async (k, v, o = {}) => {
      const cur = m.get(k);
      if (o.onlyIf?.etagDoesNotMatch === '*' && cur) return null;
      if (o.onlyIf?.etagMatches && (!cur || cur.etag !== o.onlyIf.etagMatches)) return null;
      const etag = `e${(n += 1)}`;
      m.set(k, { v: String(v), etag });
      return { key: k, etag };
    },
    delete: async (k) => { m.delete(k); },
    list: async ({ prefix }) => ({ objects: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
  };
}
const baca = (S, k) => JSON.parse(S.m.get(k).v);
const siap = (S, cfg = {}) => {
  S.m.set('private/social-credentials.json', { v: JSON.stringify({ pinterest: { app_id: 'p' }, linkedin: { apps: { AXTO: { client_id: 'cid', client_secret: 'rahasia' } } } }), etag: 'x' });
  S.m.set('private/oauth/linkedin.json', { v: JSON.stringify({ access_token: 'tok', expires_at: Date.parse('2027-02-01T00:00:00Z'), sub: 'abc123' }), etag: 'y' });
  S.m.set('aisign/cfg/linkedin.json', { v: JSON.stringify({ aktif: true, ...cfg }), etag: 'z' });
};
/** LinkedIn palsu: mencatat panggilan; `tolak` = status jawaban posting. */
function linkedin({ tolak = 0, putus = false } = {}) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, init });
    if (url.includes('images?action=initializeUpload')) return new Response(JSON.stringify({ value: { uploadUrl: 'https://upload.test/x', image: 'urn:li:image:1' } }), { status: 200 });
    if (url.startsWith('https://upload.test/')) return new Response('', { status: 201 });
    if (url.endsWith('/rest/posts')) {
      if (putus) throw new Error('socket hang up');
      if (tolak) return new Response(JSON.stringify({ message: 'ditolak' }), { status: tolak });
      return new Response('', { status: 201, headers: { 'x-restli-id': 'urn:li:share:99' } });
    }
    return new Response('{}', { status: 404 });
  };
  return { f, calls };
}
const ASSETS = { fetch: async () => new Response(new Uint8Array([255, 216, 255]), { headers: { 'content-type': 'image/jpeg' } }) };
const JAM10 = Date.parse('2026-12-29T03:00:00Z'); // 10:00 WIB

test('pustaka: 28 posting per merek, axto.dev menggantikan axto.io, tautan ke situs merek', () => {
  assert.equal(libraryFor('axto').length, 28);
  assert.equal(libraryFor('xaa').length, 28);
  for (const p of LIBRARY) {
    assert.doesNotMatch(p.text, /axto\.io/);
    assert.match(postUrl(p), p.brand === 'axto' ? /^https:\/\/axto\.dev/ : /^https:\/\/xaa\.es/);
  }
});

test('bawaan: posting otomatis MATI sampai pemilik menyalakannya', async () => {
  const S = r2();
  assert.equal((await LI.bacaCfg({ STORE: S })).aktif, false);
  assert.deepEqual(await LI.tick({ STORE: S }, linkedin().f, JAM10), { lewati: 'mati' });
});

test('rapikan: jam, ID halaman dan posting yang dimatikan disaring', () => {
  const c = LI.rapikan({ aktif: true, merek: { axto: { jam: '25:00', org: 'urn:li:organization:123' }, xaa: { aktif: false, jam: '07:30' } }, nonaktif: ['axto-01-ten-apps', 'bukan'] });
  assert.equal(c.merek.axto.jam, '09:00');
  assert.equal(c.merek.axto.org, '123');
  assert.equal(c.merek.xaa.jam, '07:30');
  assert.equal(c.merek.xaa.aktif, false);
  assert.deepEqual(c.nonaktif, ['axto-01-ten-apps']);
});

test('tick: tiap merek satu posting per hari atas nama profil, dengan gambar; cron kedua tidak memposting lagi', async () => {
  const S = r2(); siap(S);
  const L = linkedin();
  const env = { STORE: S, ASSETS };
  assert.deepEqual(await LI.tick(env, L.f, Date.parse('2026-12-29T01:00:00Z')), { axto: 'nanti', xaa: 'nanti' }); // 08:00 WIB
  assert.deepEqual(await LI.tick(env, L.f, Date.parse('2026-12-29T06:30:00Z')), { axto: 'terbit', xaa: 'terbit' }); // 13:30 WIB
  const posts = L.calls.filter((c) => c.url.endsWith('/rest/posts')).map((c) => JSON.parse(c.init.body));
  assert.equal(posts.length, 2);
  assert.equal(posts[0].author, 'urn:li:person:abc123');
  assert.equal(posts[0].content.media.id, 'urn:li:image:1');
  assert.match(posts[0].commentary, /axto\.dev/);
  assert.match(posts[0].commentary, /\{hashtag\|\\#\|/);
  const rec = baca(S, 'aisign/linkedin/run/axto_20261229.json');
  assert.equal(rec.status, 'terbit');
  assert.equal(rec.url, 'https://www.linkedin.com/feed/update/urn:li:share:99/');
  assert.deepEqual(await LI.tick(env, L.f, Date.parse('2026-12-29T06:40:00Z')), { axto: 'terbit', xaa: 'terbit' });
  assert.equal(L.calls.filter((c) => c.url.endsWith('/rest/posts')).length, 2);
});

test('tick: ID halaman diisi → posting atas nama organisasi', async () => {
  const S = r2(); siap(S, { merek: { axto: { org: '777' }, xaa: { aktif: false } } });
  const L = linkedin();
  await LI.tick({ STORE: S, ASSETS }, L.f, JAM10);
  assert.equal(JSON.parse(L.calls.find((c) => c.url.endsWith('/rest/posts')).init.body).author, 'urn:li:organization:777');
});

test('tick: penolakan pasti dicoba lagi setelah 15 menit, paling banyak 3 kali; jawaban yang hilang tidak diulang', async () => {
  const S = r2(); siap(S, { merek: { xaa: { aktif: false } } });
  const env = { STORE: S, ASSETS };
  const T = linkedin({ tolak: 422 });
  assert.equal((await LI.tick(env, T.f, JAM10)).axto, 'gagal');
  assert.equal((await LI.tick(env, T.f, JAM10 + 5 * 60_000)).axto, 'gagal'); // belum 15 menit: tidak dicoba
  assert.equal(T.calls.filter((c) => c.url.endsWith('/rest/posts')).length, 1);
  await LI.tick(env, T.f, JAM10 + 16 * 60_000);
  await LI.tick(env, T.f, JAM10 + 32 * 60_000);
  await LI.tick(env, T.f, JAM10 + 48 * 60_000);
  assert.equal(T.calls.filter((c) => c.url.endsWith('/rest/posts')).length, 3);
  assert.equal(baca(S, 'aisign/linkedin/run/axto_20261229.json').coba, 3);

  const S2 = r2(); siap(S2, { merek: { xaa: { aktif: false } } });
  const P = linkedin({ putus: true });
  assert.equal((await LI.tick({ STORE: S2, ASSETS }, P.f, JAM10)).axto, 'gagal');
  assert.equal(baca(S2, 'aisign/linkedin/run/axto_20261229.json').pasti, false);
  await LI.tick({ STORE: S2, ASSETS }, P.f, JAM10 + 60 * 60_000);
  assert.equal(P.calls.filter((c) => c.url.endsWith('/rest/posts')).length, 1);
});

test('tick: tanpa aplikasi atau sambungan → belum siap, tidak ada panggilan', async () => {
  const S = r2();
  S.m.set('aisign/cfg/linkedin.json', { v: JSON.stringify({ aktif: true }), etag: 'z' });
  const L = linkedin();
  assert.deepEqual(await LI.tick({ STORE: S }, L.f, JAM10 + 4 * 3_600_000), { axto: 'belum_siap', xaa: 'belum_siap' }); // 14:00 WIB
  assert.equal(L.calls.length, 0);
});

test('simpanAplikasi menggabung tanpa menyentuh kredensial lain; ringkasan tidak memuat token atau secret', async () => {
  const S = r2(); siap(S);
  await LI.simpanAplikasi({ STORE: S }, { client_id: 'baru', client_secret: 's2' });
  const k = baca(S, 'private/social-credentials.json');
  assert.equal(k.pinterest.app_id, 'p');
  assert.equal(k.linkedin.apps.AXTO.client_id, 'baru');
  const r = JSON.stringify(await LI.ringkasan({ STORE: S }, JAM10));
  assert.doesNotMatch(r, /tok"|s2|rahasia|abc123/);
  assert.match(r, /"hariIni"/);
});

test('rawatToken: diperbarui 7 hari sebelum habis bila ada refresh token', async () => {
  const S = r2(); siap(S);
  const t = baca(S, 'private/oauth/linkedin.json');
  S.m.set('private/oauth/linkedin.json', { v: JSON.stringify({ ...t, expires_at: JAM10 + 3 * 86_400_000, refresh_token: 'r1' }), etag: 'y' });
  const f = async () => new Response(JSON.stringify({ access_token: 'tok2', expires_in: 5_184_000 }), { status: 200 });
  assert.equal(await LI.rawatToken({ STORE: S }, f, JAM10), 'diperbarui');
  assert.equal(baca(S, 'private/oauth/linkedin.json').access_token, 'tok2');
  assert.equal(baca(S, 'private/oauth/linkedin.json').refresh_token, 'r1');
});

test('router: API LinkedIn butuh sesi', async () => {
  const env = { STORE: r2() };
  const r = await app.fetch(new Request('https://aisign.my.id/api/linkedin'), env);
  assert.equal(r.status, 401);
  const k = await app.fetch(new Request('https://aisign.my.id/api/linkedin/kirim', { method: 'POST', headers: { origin: 'https://aisign.my.id' }, body: '{}' }), env);
  assert.equal(k.status, 401);
});
