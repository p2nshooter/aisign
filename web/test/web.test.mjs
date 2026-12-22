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
  // autopost hub only: the old journal pages are gone
  assert.equal((await get('/kurasi/')).status, 404);
  assert.equal((await get('/en/')).status, 404);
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

test('first sign-in in a new account: 2FA key is set up only after the password, and only with a valid code', async () => {
  const mod = await import('../src/index.js');
  const store = new Map();
  const env = { ULYAH_API: 'https://api.example', STORE: {
    get: async (k) => (store.has(k) ? { text: async () => store.get(k) } : null),
    put: async (k, v) => { store.set(k, typeof v === 'string' ? v : String(v)); },
    delete: async (k) => { store.delete(k); },
  } };
  const okPw = async () => new Response('{}', { status: 200 });
  const badPw = async () => new Response('{"code":"wrong_password"}', { status: 401 });
  await assert.rejects(mod.masuk(env, { email: 'a@b.c', password: 'x', code: '000000' }, badPw), /sandi/);
  assert.equal(store.size, 0);
  let daftar;
  try { await mod.masuk(env, { email: 'a@b.c', password: 'x', code: '000000' }, okPw); } catch (e) { assert.equal(e.message, '2fa_daftar'); daftar = e.daftar; }
  assert.match(daftar.secret, /^[A-Z2-7]{32}$/);
  assert.ok(!store.has('private/aisign-2fa.json'));
  // a code from the shown key activates it
  const code = await (async () => { for (let c = 0; c < 1e6; c += 1) { const s = String(c).padStart(6, '0'); if (await mod.totpOk(daftar.secret, s)) return s; } })();
  const cookie = await mod.masuk(env, { email: 'a@b.c', password: 'x', code }, okPw);
  assert.match(cookie, /aisign_s=/);
  assert.ok(store.has('private/aisign-2fa.json'));
  assert.ok(!store.has('private/aisign-2fa-baru.json'));
});

test('masuk: with aisign own admin secrets, api.ulyah.com is not called', async () => {
  const data = new Map();
  const STORE = { get: async (k) => (data.has(k) ? { text: async () => data.get(k) } : null), put: async (k, v) => { data.set(k, v); }, delete: async (k) => { data.delete(k); } };
  data.set('private/aisign-2fa.json', JSON.stringify({ totp: 'JBSWY3DPEHPK3PXP' }));
  const env = { STORE, ADMIN_EMAIL: 'Admin@Contoh.id', ADMIN_PASSWORD: 'rahasia-uji' };
  const mati = async () => { throw new Error('api.ulyah.com tidak boleh dipanggil'); };
  await assert.rejects(masuk(env, { email: 'lain@contoh.id', password: 'rahasia-uji', code: '000000' }, mati), /email/);
  await assert.rejects(masuk(env, { email: 'admin@contoh.id', password: 'salah', code: '000000' }, mati), /sandi/);
  await assert.rejects(masuk(env, { email: 'admin@contoh.id', password: 'rahasia-uji', code: '000000' }, mati), /kode_2fa/);
});

test('pool kunci: simpan, status tanpa nilai, hapus; tanpa sesi ditolak', async () => {
  const data = new Map();
  const STORE = { get: async (k) => (data.has(k) ? { text: async () => data.get(k) } : null), put: async (k, v) => { data.set(k, v); }, delete: async (k) => { data.delete(k); } };
  const env = { STORE };
  assert.equal((await app.fetch(new Request('https://aisign.my.id/api/kunci'), env)).status, 401);
  // a session as the sign-in makes it
  const tok = 'sesi-uji-0123456789abcdef';
  const { createHash } = await import('node:crypto');
  data.set(`aisign/sesi/${createHash('sha256').update(tok).digest('hex')}.json`, JSON.stringify({ exp: Date.now() + 60_000 }));
  const h = { cookie: `aisign_s=${tok}`, origin: 'https://aisign.my.id', 'content-type': 'application/json' };
  const kirim = (b) => app.fetch(new Request('https://aisign.my.id/api/kunci', { method: 'POST', headers: h, body: JSON.stringify(b) }), env);
  assert.equal((await kirim({ nama: 'KAGGLE_KEY', nilai: 'rahasia-uji-123' })).status, 200);
  assert.equal((await kirim({ nama: 'salah nama', nilai: 'x' })).status, 400);
  const j = await (await app.fetch(new Request('https://aisign.my.id/api/kunci', { headers: h }), env)).json();
  const k = j.grup.find((g) => g.grup === 'Kaggle').kunci.find((x) => x.nama === 'KAGGLE_KEY');
  assert.equal(k.ada, true);
  assert.ok(!JSON.stringify(j).includes('rahasia-uji-123'), 'the value never comes back');
  assert.equal((await kirim({ nama: 'KAGGLE_KEY', nilai: '' })).status, 200);
  assert.ok(!data.get('private/kunci-pool.json').includes('KAGGLE_KEY'));
});

test('first sign-in with the 2FA box left empty shows the new key; with a key in place an empty box is refused', async () => {
  const mod = await import('../src/index.js');
  const data = new Map();
  const STORE = { get: async (k) => (data.has(k) ? { text: async () => data.get(k) } : null), put: async (k, v) => { data.set(k, String(v)); }, delete: async (k) => { data.delete(k); } };
  const env = { STORE, ADMIN_EMAIL: 'admin@contoh.id', ADMIN_PASSWORD: 'rahasia-uji' };
  await assert.rejects(mod.masuk(env, { email: 'admin@contoh.id', password: 'salah', code: '' }), /sandi/);
  let daftar;
  try { await mod.masuk(env, { email: 'admin@contoh.id', password: 'rahasia-uji', code: '' }); } catch (e) { assert.equal(e.message, '2fa_daftar'); daftar = e.daftar; }
  assert.match(daftar.secret, /^[A-Z2-7]{32}$/);
  const code = await (async () => { for (let c = 0; c < 1e6; c += 1) { const s = String(c).padStart(6, '0'); if (await mod.totpOk(daftar.secret, s)) return s; } })();
  assert.match(await mod.masuk(env, { email: 'admin@contoh.id', password: 'rahasia-uji', code }), /aisign_s=/);
  await assert.rejects(mod.masuk(env, { email: 'admin@contoh.id', password: 'rahasia-uji', code: '' }), /kode_2fa/);
  await assert.rejects(mod.masuk(env, { email: 'admin@contoh.id', password: 'rahasia-uji', code: '12ab' }), /kode_2fa/);
});
