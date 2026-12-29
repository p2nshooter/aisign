import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import app, { totpOk, masuk, kembaliSah, halamanMasuk, halamanPortal } from '../src/index.js';

function r2() {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? { text: async () => m.get(k), body: m.get(k) } : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async (k) => { m.delete(k); } };
}
// RFC 6238 lampiran B: kunci ASCII "12345678901234567890", T=59 → 94287082 (6 angka terakhir 287082)
const RFC = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

/** Kode TOTP saat ini dari sebuah kunci base32, dihitung terpisah dari kode Worker. */
function kodeKini(b32) {
  const bits = [...b32].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const kunci = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
  const langkah = Buffer.alloc(8); langkah.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac('sha1', kunci).update(langkah).digest();
  return String((h.readUInt32BE(h[19] & 0xf) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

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

test('OAuth: izin yang diminta portal Media Bahari diteruskan ke situsnya', async () => {
  const s = `mb-${'a1'.repeat(32)}`, r = await app.fetch(new Request(`https://aisign.my.id/oauth/facebook/callback?code=abc%2Fd&state=${s}`), { STORE: { get: async () => null } });
  assert.equal(r.status, 302); assert.equal(r.headers.get('location'), `https://mediabahari.id/api/sosial/kembali/facebook?code=abc%2Fd&state=${s}`);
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

test('halaman: tanpa kata koin, tanpa kunci, tanpa skrip di dalam halaman; gerak menghormati prefers-reduced-motion', () => {
  const aset = (n) => readFileSync(new URL(`../public/aset/${n}`, import.meta.url), 'utf8');
  for (const h of [halamanMasuk(), halamanPortal(), aset('masuk.js'), aset('portal.js')]) {
    assert.ok(!/\b(coin|koin|staking|airdrop)\b/i.test(h));
    assert.ok(!/consumer_secret|access_token_secret|app_secret/.test(h));
  }
  for (const h of [halamanMasuk(), halamanPortal()]) {
    assert.ok(!/<script(?![^>]*\bsrc=)/.test(h));
    for (const [, u] of h.matchAll(/(?:href|src)="\/aset\/([^"]+)"/g)) assert.ok(existsSync(new URL(`../public/aset/${u}`, import.meta.url)), u);
  }
  assert.match(aset('aisign.css'), /prefers-reduced-motion/);
});

test('halaman masuk ditutup 15 menit setelah delapan kali gagal dari alamat yang sama', async () => {
  const env = { STORE: r2(), ADMIN_EMAIL: 'admin@contoh.id', ADMIN_PASSWORD: 'rahasia-uji' };
  env.STORE.m.set('private/aisign-2fa.json', JSON.stringify({ totp: RFC }));
  const coba = (ip) => app.fetch(new Request('https://aisign.my.id/api/masuk', { method: 'POST', headers: { 'cf-connecting-ip': ip }, body: JSON.stringify({ email: 'admin@contoh.id', password: 'salah', code: '000000' }) }), env);
  for (let i = 0; i < 8; i += 1) assert.equal((await coba('192.0.2.1')).status, 401);
  assert.equal((await coba('192.0.2.1')).status, 429);
  assert.equal((await coba('192.0.2.2')).status, 401);
  assert.ok(![...env.STORE.m.keys()].join().includes('192.0.2'));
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
  const code = kodeKini(daftar.secret);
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

test('first sign-in with the 2FA box left empty shows the new key; with a key in place an empty box is refused', async () => {
  const mod = await import('../src/index.js');
  const data = new Map();
  const STORE = { get: async (k) => (data.has(k) ? { text: async () => data.get(k) } : null), put: async (k, v) => { data.set(k, String(v)); }, delete: async (k) => { data.delete(k); } };
  const env = { STORE, ADMIN_EMAIL: 'admin@contoh.id', ADMIN_PASSWORD: 'rahasia-uji' };
  await assert.rejects(mod.masuk(env, { email: 'admin@contoh.id', password: 'salah', code: '' }), /sandi/);
  let daftar;
  try { await mod.masuk(env, { email: 'admin@contoh.id', password: 'rahasia-uji', code: '' }); } catch (e) { assert.equal(e.message, '2fa_daftar'); daftar = e.daftar; }
  assert.match(daftar.secret, /^[A-Z2-7]{32}$/);
  const code = kodeKini(daftar.secret);
  assert.match(await mod.masuk(env, { email: 'admin@contoh.id', password: 'rahasia-uji', code }), /aisign_s=/);
  await assert.rejects(mod.masuk(env, { email: 'admin@contoh.id', password: 'rahasia-uji', code: '' }), /kode_2fa/);
  await assert.rejects(mod.masuk(env, { email: 'admin@contoh.id', password: 'rahasia-uji', code: '12ab' }), /kode_2fa/);
});
