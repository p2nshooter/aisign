import { test } from 'node:test';
import assert from 'node:assert/strict';
import app, { totpOk, masuk, kembaliSah, halamanMasuk, halamanPortal } from '../src/index.js';

function r2() {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? { text: async () => m.get(k), body: m.get(k) } : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async (k) => { m.delete(k); } };
}
// RFC 6238 lampiran B: kunci ASCII "12345678901234567890", T=59 → 94287082 (6 angka terakhir 287082)
const RFC = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

test('TOTP sesuai vektor RFC 6238; kode salah ditolak', async () => {
  assert.equal(await totpOk(RFC, '287082', 59_000), true);
  assert.equal(await totpOk(RFC, '287083', 59_000), false);
  assert.equal(await totpOk(RFC, 'abc', 59_000), false);
});

test('masuk: sandi diperiksa ulyah.com, 2FA dengan kunci pemilik di R2; sandi salah & kode salah ditolak', async () => {
  const STORE = r2();
  STORE.m.set('private/aisign-2fa.json', JSON.stringify({ totp: RFC })); // kunci 2FA khusus aisign
  const env = { STORE, ULYAH_API: 'https://api.test' };
  const ulyah = (status, body) => async () => new Response(JSON.stringify(body), { status });
  await assert.rejects(masuk(env, { email: 'a@b.c', password: 'x', code: '000000' }, ulyah(401, { code: 'wrong_password' })), /sandi/);
  await assert.rejects(masuk(env, { email: 'a@b.c', password: 'x', code: '000000' }, ulyah(200, { needsTotpCode: true })), /kode_2fa/);
  const realNow = Date.now; Date.now = () => 59_000;
  try {
    const cookie = await masuk(env, { email: 'a@b.c', password: 'x', code: '287082' }, ulyah(200, { needsTotpCode: true }));
    assert.match(cookie, /^aisign_s=[\w-]{40,}; Path=\/; Max-Age=43200; HttpOnly; Secure; SameSite=Strict$/);
    assert.equal([...STORE.m.keys()].filter((k) => k.startsWith('aisign/sesi/')).length, 1);
  } finally { Date.now = realNow; }
});

test('router: beranda = login; portal & API butuh sesi; robots menutup situs; POST lintas asal ditolak', async () => {
  const env = { STORE: r2() };
  const get = (p, h = {}) => app.fetch(new Request(`https://aisign.my.id${p}`, { headers: h }), env);
  const home = await get('/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Kode 2FA/);
  assert.equal(home.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal((await get('/portal')).status, 302);
  const masukPage = await get('/masuk');
  assert.equal(masukPage.status, 200);
  assert.match(await masukPage.text(), /Kode 2FA/);
  assert.match((await get('/portal')).headers.get('location'), /\/masuk$/);
  // with the static journal bound, other paths go to the assets
  const aset = await app.fetch(new Request('https://aisign.my.id/kurasi/'), { ...env, ASSETS: { fetch: () => new Response('jurnal') } });
  assert.equal(await aset.text(), 'jurnal');
  assert.equal((await get('/api/status')).status, 401);
  assert.match(await (await get('/robots.txt')).text(), /Disallow: \//);
  const lintas = await app.fetch(new Request('https://aisign.my.id/api/masuk', { method: 'POST', headers: { origin: 'https://jahat.example' }, body: '{}' }), env);
  assert.equal(lintas.status, 403);
});

test('OAuth: kembali hanya ke situs pemilik; state palsu ditolak', async () => {
  assert.equal(kembaliSah('https://xaa.es/portal'), true);
  assert.equal(kembaliSah('https://axto.io/en/admin'), true);
  assert.equal(kembaliSah('https://evil.com/?x=xaa.es'), false);
  assert.equal(kembaliSah('http://xaa.es/'), false);
  const env = { STORE: r2() };
  env.STORE.m.set('private/social-credentials.json', JSON.stringify({ pinterest: { app_id: '1', app_secret: 's' } }));
  const r = await app.fetch(new Request('https://aisign.my.id/oauth/pinterest/callback?code=abc&state=palsu.palsu'), env);
  assert.match(await r.text(), /tidak sah/);
  assert.equal([...env.STORE.m.keys()].some((k) => k.startsWith('private/oauth/')), false);
});

test('halaman: tanpa kata koin, tanpa kunci; animasi menghormati prefers-reduced-motion', () => {
  for (const h of [halamanMasuk(), halamanPortal()]) {
    assert.ok(!/\b(coin|koin|staking|airdrop)\b/i.test(h));
    assert.ok(!/consumer_secret|access_token_secret|app_secret/.test(h));
    assert.match(h, /prefers-reduced-motion/);
  }
});
