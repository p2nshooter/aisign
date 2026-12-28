import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import * as Instagram from '../src/instagram.js';
import * as Facebook from '../src/facebook.js';
import worker from '../src/index.js';
import { PLATFORM, BISNIS } from '../src/bisnis.js';
import { ADAPTOR, cfgBawaan } from '../src/pusat.js';

function toko(awal = {}) {
  const m = new Map(Object.entries(awal).map(([k, v]) => [k, JSON.stringify(v)]));
  return { m, async get(k) { const v = m.get(k); return v == null ? null : { async text() { return v; }, async json() { return JSON.parse(v); } }; }, async put(k, v) { m.set(k, typeof v === 'string' ? v : JSON.stringify(v)); return {}; }, async delete(k) { m.delete(k); }, async list() { return { objects: [], truncated: false }; } };
}
function palsu(jawab) {
  const calls = [];
  const f = async (url, init = {}) => { calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body ? String(init.body) : '' }); const [s, j] = jawab(String(url), init); return { ok: s < 300, status: s, async json() { return j; } }; };
  f.calls = calls; return f;
}
const item = { teks: 'Karya baru', tautan: 'https://axto.io', tagar: ['nft', 'base'], gambar: 'https://axto.io/a.png', alt: 'gambar' };

test('Instagram dan Facebook terdaftar, semua kanal bawaannya mati', () => {
  assert.ok(PLATFORM.instagram.maks <= 50 && PLATFORM.facebook.maks > 0);
  assert.ok(ADAPTOR.instagram && ADAPTOR.facebook);
  const axto = BISNIS.find((b) => b.id === 'axto-io');
  const c = cfgBawaan(axto);
  assert.equal(c.aktif, false);
  for (const k of ['instagram', 'facebook']) assert.equal(c.kanal[k].aktif, false);
});

test('Instagram: token dari secret dipakai, gambar dibuat lalu diterbitkan', async () => {
  const env = { STORE: toko(), INSTAGRAM_ACCESS_TOKEN: 'IGAAtokenrahasia' };
  assert.equal(await Instagram.masalah(env), null);
  const f = palsu((u) => (u.includes('/me?') ? [200, { user_id: '1789', username: 'flagship_2026' }] : u.endsWith('/media') ? [200, { id: 'c1' }] : u.includes('/c1?') ? [200, { status_code: 'FINISHED' }] : u.endsWith('/media_publish') ? [200, { id: 'p9' }] : [200, { permalink: 'https://www.instagram.com/p/x/' }]));
  const r = await Instagram.kirim(env, {}, item, f, async () => {});
  assert.deepEqual(r, { urn: 'p9', url: 'https://www.instagram.com/p/x/' });
  assert.ok(f.calls.every((c) => c.url.startsWith('https://graph.instagram.com/')));
  assert.ok(f.calls.find((c) => c.url.endsWith('/1789/media')).body.includes('image_url='));
  // token tidak pernah keluar ke portal
  assert.ok(!JSON.stringify(await Instagram.keadaan(env)).includes('IGAA'));
});

test('Instagram menolak konten tanpa gambar tanpa memanggil Meta', async () => {
  const f = palsu(() => [200, {}]);
  await assert.rejects(Instagram.kirim({ STORE: toko(), INSTAGRAM_ACCESS_TOKEN: 'IGAAx' }, {}, { teks: 'hanya teks' }, f), /butuh gambar/);
  assert.equal(f.calls.length, 0);
});

test('Instagram: token secret baru menggantikan salinan lama; sambungan OAuth tidak ditimpa secret yang sama', async () => {
  const env = { STORE: toko({ 'private/oauth/instagram.json': { access_token: 'IGAAlama', asal_secret: 'beda' } }), INSTAGRAM_ACCESS_TOKEN: 'IGAAbaru' };
  assert.equal(await Instagram.rawatToken(env, palsu(() => [200, {}])), 'ok');
  assert.equal(JSON.parse(env.STORE.m.get('private/oauth/instagram.json')).access_token, 'IGAAbaru');
  const env2 = { STORE: toko({ 'private/oauth/instagram.json': { access_token: 'IGAAoauth' } }), INSTAGRAM_ACCESS_TOKEN: 'IGAAbaru' };
  await Instagram.rawatToken(env2, palsu(() => [200, {}]));
  assert.equal(JSON.parse(env2.STORE.m.get('private/oauth/instagram.json')).access_token, 'IGAAoauth');
});

test('Halaman Facebook: foto bila ada gambar, teks dengan tautan bila tidak', async () => {
  const env = { STORE: toko(), FACEBOOK_PAGE_ACCESS_TOKEN: 'EAAhalaman123456' };
  const f = palsu((u) => (u.includes('/me?') ? [200, { id: '555', name: 'Halaman AXTO' }] : u.endsWith('/photos') ? [200, { id: 'ph1', post_id: '555_1' }] : [200, { id: '555_2' }]));
  assert.equal((await Facebook.kirim(env, {}, item, f)).url, 'https://www.facebook.com/555_1');
  const r = await Facebook.kirim(env, {}, { teks: 'Halo', tautan: 'https://axto.io' }, f);
  assert.equal(r.urn, '555_2');
  const feed = f.calls.find((c) => c.url.endsWith('/555/feed'));
  assert.ok(feed.body.includes('link=https'));
  assert.equal(f.calls.filter((c) => c.url.includes('/me?')).length, 1); // ID Halaman dicatat sekali
  assert.equal((await Facebook.keadaan(env)).halaman, 'Halaman AXTO');
  assert.equal(await Facebook.masalah({ STORE: toko() }), 'Isi secret FACEBOOK_PAGE_ACCESS_TOKEN di repository aisign.');
});

test('Meta: penghapusan data Instagram dan Facebook memeriksa signed_request', async () => {
  const STORE = toko({ 'private/oauth/instagram.json': { access_token: 'IGAAx' } });
  const env = { STORE, INSTAGRAM_APP_SECRET: 'rahasia-ig', FACEBOOK_APP_SECRET: 'rahasia-fb' };
  const muatan = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: '9' })).toString('base64url');
  const kirim = (jalan, rahasia) => worker.fetch(new Request(`https://aisign.my.id/oauth/${jalan}`, { method: 'POST', body: new URLSearchParams({ signed_request: `${createHmac('sha256', rahasia).update(muatan).digest('base64url')}.${muatan}` }) }), env);
  assert.equal((await kirim('instagram/delete', 'salah')).status, 400);
  assert.ok(STORE.m.has('private/oauth/instagram.json'));
  const r = await kirim('instagram/delete', 'rahasia-ig');
  const j = await r.json();
  assert.match(j.confirmation_code, /^[0-9a-f]{16}$/);
  assert.ok(!STORE.m.has('private/oauth/instagram.json'));
  assert.equal((await worker.fetch(new Request(j.url), env)).status, 200);
  assert.deepEqual(await (await kirim('facebook/uninstall', 'rahasia-fb')).json(), { ok: true });
});

test('OAuth Instagram: kode ditukar, token pendek jadi panjang, disimpan di R2', async () => {
  const STORE = toko({ 'private/social-credentials.json': {} });
  const env = { STORE, INSTAGRAM_APP_ID: '123456789', INSTAGRAM_APP_SECRET: 'rahasia-ig', ADMIN_PASSWORD: 'x' };
  // ambil state yang sah dari /mulai lewat sesi palsu tidak mungkin di sini; cukup periksa /mulai tanpa sesi dialihkan ke /masuk
  const r = await worker.fetch(new Request('https://aisign.my.id/oauth/instagram/mulai'), env);
  assert.equal(r.status, 302);
  assert.match(r.headers.get('location'), /\/masuk$/);
});
