import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import * as Instagram from '../src/instagram.js';
import * as Facebook from '../src/facebook.js';
import worker from '../src/index.js';
import * as Ayrshare from '../src/ayrshare.js';
import { PLATFORM, bisnisDari } from '../src/bisnis.js';
import { ADAPTOR } from '../src/pusat.js';

const MUSEUM = bisnisDari('axto-io'), RUBIY = bisnisDari('rubiy');
const IG = 'private/oauth/instagram.json', FB = 'private/oauth/facebook.json';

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

const tanpaTunggu = async () => {};
const AKUN = [{ id: '111', nama: '@lain' }, { id: '1789', nama: '@flagship_2026' }];

test('Instagram, Facebook dan Ayrshare terdaftar dengan batas yang aman', () => {
  assert.ok(PLATFORM.instagram.maks <= 100 && PLATFORM.facebook.maks > 0);
  assert.ok(ADAPTOR.instagram && ADAPTOR.facebook && ADAPTOR.ayrshare);
});

test('Instagram: token System User menjangkau beberapa akun; setiap situs memakai akunnya sendiri', async () => {
  const env = { STORE: toko(), INSTAGRAM_ACCESS_TOKEN: 'EAAsistem' };
  const f = palsu((u) => (u.includes('/me?') ? [200, { assigned_instagram_accounts: { data: AKUN.map((x) => ({ id: x.id, username: x.nama.slice(1) })) } }]
    : u.includes('/me/accounts?') ? [200, { data: [] }]
      : u.endsWith('/media') ? [200, { id: 'c1' }]
        : u.includes('/c1?') ? [200, { status_code: 'FINISHED' }]
          : u.endsWith('/media_publish') ? [200, { id: 'p9' }] : [200, { permalink: 'https://www.instagram.com/p/x/' }]));
  assert.equal(await Instagram.rawatToken(env, null, f), 'ok');
  assert.deepEqual(JSON.parse(env.STORE.m.get(IG)).akun, AKUN);
  assert.equal(await Instagram.masalah(env, MUSEUM, {}), null);
  assert.equal(await Instagram.masalah(env, RUBIY, {}), null); // akunnya dipilih sendiri
  assert.deepEqual(await Instagram.kirim(env, MUSEUM, {}, item, f, tanpaTunggu), { urn: 'p9', url: 'https://www.instagram.com/p/x/' });
  assert.ok(f.calls.every((c) => c.url.startsWith('https://graph.facebook.com/')));
  assert.ok(f.calls.find((c) => c.url.endsWith('/1789/media')).body.includes('image_url='));
  await Instagram.kirim(env, RUBIY, { org: '111' }, item, f, tanpaTunggu);
  assert.ok(f.calls.some((c) => c.url.endsWith('/111/media_publish')));
  assert.equal(Instagram.akunSitus({ id: 'baru', nama: 'Situs baru', situs: ['baru.id'] }, {}, AKUN), Instagram.akunSitus({ id: 'baru', nama: 'Situs baru', situs: ['baru.id'] }, {}, AKUN)); // acak, tetapi tetap
  assert.ok(!JSON.stringify(await Instagram.keadaan(env, MUSEUM, {})).includes('EAA')); // token tidak pernah keluar ke portal
});

test('Instagram menolak konten tanpa gambar tanpa memanggil Meta; gambar yang ditolak dilaporkan', async () => {
  const env = { STORE: toko({ [IG]: { access_token: 'EAAx', akun: AKUN } }) };
  const f = palsu((u) => (u.endsWith('/media') ? [200, { id: 'c1' }] : [200, { status_code: 'ERROR', status: 'Error: aspect ratio' }]));
  await assert.rejects(Instagram.kirim(env, MUSEUM, {}, { teks: 'hanya teks' }, f), /butuh gambar/);
  assert.equal(f.calls.length, 0);
  await assert.rejects(Instagram.kirim(env, MUSEUM, {}, item, f, tanpaTunggu), (e) => e.pasti === true && /aspect ratio/.test(e.message));
});

test('Instagram: token secret baru menggantikan salinan lama; sambungan tombol tidak ditimpa secret yang sama', async () => {
  const jawab = palsu((u) => (u.includes('/me?') ? [200, { user_id: '5', username: 'baru' }] : [200, {}]));
  const env = { STORE: toko({ [IG]: { access_token: 'IGAAlama', asal_secret: 'beda' } }), INSTAGRAM_ACCESS_TOKEN: 'IGAAbaru' };
  assert.equal(await Instagram.rawatToken(env, null, jawab), 'ok');
  assert.equal(JSON.parse(env.STORE.m.get(IG)).access_token, 'IGAAbaru');
  assert.deepEqual(JSON.parse(env.STORE.m.get(IG)).akun, [{ id: '5', nama: '@baru' }]);
  const env2 = { STORE: toko({ [IG]: { access_token: 'IGAAoauth', at: new Date().toISOString() } }), INSTAGRAM_ACCESS_TOKEN: 'IGAAbaru' };
  await Instagram.rawatToken(env2, null, jawab);
  assert.equal(JSON.parse(env2.STORE.m.get(IG)).access_token, 'IGAAoauth');
});

test('Halaman Facebook: daftar dari token, dipilih per situs, foto bila ada gambar, teks dengan tautan bila tidak', async () => {
  const env = { STORE: toko(), FACEBOOK_PAGE_ACCESS_TOKEN: 'EAApengguna' };
  const f = palsu((u) => (u.includes('/me/accounts?') ? [200, { data: [{ id: '555', name: 'AXTO', access_token: 'EAAh1' }, { id: '777', name: 'Rubiy', access_token: 'EAAh2' }] }] : u.endsWith('/photos') ? [200, { id: 'ph1', post_id: '555_1' }] : [200, { id: '777_2' }]));
  assert.equal(await Facebook.rawatToken(env, null, f), 'ok');
  assert.equal(await Facebook.masalah(env, MUSEUM, {}), null); // Halaman yang namanya menyebut situsnya
  assert.match(await Facebook.masalah(env, bisnisDari('mediabahari'), {}), /Halaman Media Bahari belum/); // yang wajib tidak pernah diganti Halaman lain
  assert.equal((await Facebook.kirim(env, MUSEUM, {}, item, f)).url, 'https://www.facebook.com/555_1');
  assert.equal((await Facebook.kirim(env, RUBIY, {}, { teks: 'Halo', tautan: 'https://rubiy.de' }, f)).urn, '777_2');
  assert.ok(f.calls.find((c) => c.url.endsWith('/777/feed')).body.includes('link=https'));
  assert.ok(f.calls.find((c) => c.url.endsWith('/777/feed')).body.includes('EAAh2'));
  const k = await Facebook.keadaan(env, MUSEUM, { org: '555' });
  assert.deepEqual([k.tersambung, k.akun, k.pilihan], [true, 'AXTO', [{ id: '555', nama: 'AXTO' }, { id: '777', nama: 'Rubiy' }]]);
  assert.ok(!JSON.stringify(k).includes('EAA'));
  assert.equal(Facebook.halamanSitus(MUSEUM, {}, [{ id: '1515930731606160', nama: 'Media Bahari' }]), null); // promosi tidak masuk Halaman berita
  const panggilan = f.calls.length;
  assert.equal(await Facebook.rawatToken(env, null, f), 'ok'); // daftar tidak dibaca ulang sebelum 6 jam
  assert.equal(f.calls.length, panggilan);
  assert.match(await Facebook.masalah({ STORE: toko() }, MUSEUM, {}), /Sambungkan Facebook/);
});

test('Halaman Facebook: token milik satu Halaman juga dikenali; token Instagram tanpa izin Halaman tidak dianggap Halaman', async () => {
  const env = { STORE: toko(), FACEBOOK_PAGE_ACCESS_TOKEN: 'EAAhalaman', INSTAGRAM_ACCESS_TOKEN: 'EAAsistem' };
  const f = palsu((u) => (u.includes('/me/accounts?') ? [200, { data: [] }] : [200, u.includes('EAAhalaman') ? { id: '555', name: 'AXTO', category: 'Museum' } : { id: '1', name: 'aisign System User' }]));
  assert.equal(await Facebook.rawatToken(env, null, f), 'ok');
  assert.deepEqual(JSON.parse(env.STORE.m.get(FB)).halaman.map((x) => x.id), ['555']);
  assert.equal(await Facebook.rawatToken({ STORE: toko(), INSTAGRAM_ACCESS_TOKEN: 'EAAsistem' }, null, f), 'tidak_tersambung');
});

test('Ayrshare: satu permintaan untuk beberapa platform, batas teks per platform, kuota bulanan dihormati', async () => {
  const now = Date.parse('2026-12-28T10:00:00Z');
  const env = { STORE: toko(), AYRSHARE_API_KEY: 'kunci' };
  const f = palsu((u) => (u.endsWith('/user') ? [200, { activeSocialAccounts: ['bluesky', 'threads', 'pinterest', 'gmb'], displayNames: [{ platform: 'bluesky', username: 'axto-io' }, { platform: 'gmb', displayName: 'Vila' }], monthlyPostCount: 3, monthlyPostQuota: 20 }]
    : [200, { status: 'error', id: 'a1', postIds: [{ status: 'success', platform: 'bluesky', postUrl: 'https://bsky.app/p/1' }], errors: [{ platform: 'threads', message: 'sibuk' }] }]));
  assert.equal(await Ayrshare.rawatToken(env, null, f, now), 'ok');
  assert.equal(await Ayrshare.rawatToken(env, null, f, now + 3_600_000), 'ok');
  assert.equal(f.calls.filter((c) => c.url.endsWith('/user')).length, 1);
  const kc = { tujuan: ['bluesky', 'threads', 'pinterest', 'linkedin'] };
  assert.equal(await Ayrshare.masalah(env, MUSEUM, kc, now), null);
  assert.match(await Ayrshare.masalah(env, MUSEUM, { tujuan: [] }, now), /jalur sendiri/);
  const r = await Ayrshare.kirim(env, MUSEUM, kc, { ...item, teks: 'Panjang sekali. '.repeat(60) }, f, null, now);
  assert.equal(r.url, 'https://bsky.app/p/1');
  assert.deepEqual(r.rincian.map((x) => `${x.platform}:${x.status}`), ['bluesky:terbit', 'threads:gagal']);
  const b = JSON.parse(f.calls.find((c) => c.url.endsWith('/post')).body);
  assert.deepEqual(b.platforms, ['bluesky', 'threads', 'pinterest']); // LinkedIn tidak tersambung di Ayrshare; GMB tidak dipilih situs ini
  assert.ok([...b.post.bluesky].length <= 300 && [...b.post.threads].length <= 500 && b.post.bluesky.includes('https://axto.io'));
  assert.equal(b.pinterestOptions.link, 'https://axto.io');
  assert.deepEqual((await Ayrshare.keadaan(env, MUSEUM, kc, now)).kuota, { terpakai: 4, batas: 20 });
  const s = JSON.parse(env.STORE.m.get('private/ayrshare.json')); env.STORE.m.set('private/ayrshare.json', JSON.stringify({ ...s, terpakai: 20 }));
  assert.match(await Ayrshare.masalah(env, MUSEUM, kc, now), /habis/);
  assert.equal(await Ayrshare.masalah(env, MUSEUM, kc, Date.parse('2027-01-01T01:00:00Z')), null); // bulan baru
});

test('Meta: penghapusan data Instagram dan Facebook memeriksa signed_request', async () => {
  const STORE = toko({ [IG]: { access_token: 'IGAAx' } });
  const env = { STORE, INSTAGRAM_APP_ID: '1', INSTAGRAM_APP_SECRET: 'rahasia-ig', FACEBOOK_APP_ID: '2', FACEBOOK_APP_SECRET: 'rahasia-fb' };
  const muatan = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: '9' })).toString('base64url');
  const kirim = (jalan, rahasia) => worker.fetch(new Request(`https://aisign.my.id/oauth/${jalan}`, { method: 'POST', body: new URLSearchParams({ signed_request: `${createHmac('sha256', rahasia).update(muatan).digest('base64url')}.${muatan}` }) }), env);
  assert.equal((await kirim('instagram/delete', 'salah')).status, 400);
  assert.ok(STORE.m.has(IG));
  const r = await kirim('instagram/delete', 'rahasia-ig');
  const j = await r.json();
  assert.match(j.confirmation_code, /^[0-9a-f]{16}$/);
  assert.ok(!STORE.m.has(IG));
  assert.equal((await worker.fetch(new Request(j.url), env)).status, 200);
  assert.deepEqual(await (await kirim('facebook/uninstall', 'rahasia-fb')).json(), { ok: true });
});

test('tombol Sambungkan butuh sesi admin', async () => {
  const env = { STORE: toko(), FACEBOOK_APP_ID: '2', FACEBOOK_APP_SECRET: 's' };
  for (const p of ['instagram', 'facebook']) {
    const r = await worker.fetch(new Request(`https://aisign.my.id/oauth/${p}/mulai?bisnis=axto-io`), env);
    assert.equal(r.status, 302);
    assert.match(r.headers.get('location'), /\/masuk$/);
  }
});

test('gambar promosi: folder /media/ terbuka untuk media sosial, sisanya tertutup', async () => {
  const STORE = toko(); STORE.m.set('aisign/media/rubiy/a-1.jpg', 'JPEG'); STORE.m.set('private/x.jpg', 'RAHASIA');
  const g = (p) => worker.fetch(new Request(`https://aisign.my.id${p}`), { STORE });
  assert.equal((await g('/media/rubiy/a-1.jpg')).status, 200);
  assert.equal((await g('/media/rubiy/a-1.jpg')).headers.get('content-type'), 'image/jpeg');
  assert.equal((await g('/media/rubiy/tidak-ada.jpg')).status, 404);
  assert.equal((await g('/media/../../private/x.jpg')).status, 404);
  assert.match(await (await g('/robots.txt')).text(), /Allow: \/media\//);
});

test('Ayrshare: akun yang terputus dicatat dan tampil di portal; kanal yang semua akunnya terputus menunggu sehari', async () => {
  const now = Date.parse('2026-12-28T10:00:00Z'), env = { AYRSHARE_API_KEY: 'k', STORE: toko() }, kc = { tujuan: ['bluesky', 'threads'] };
  await env.STORE.put('private/ayrshare.json', JSON.stringify({ akun: [{ platform: 'bluesky', nama: '@a' }, { platform: 'threads', nama: '@b' }], batas: 20, terpakai: 0, bulan: '2026-12', cek: new Date(now).toISOString() }));
  const jawab = (errors, postIds) => async () => new Response(JSON.stringify({ id: 'x', errors, postIds }), { status: 200 });
  const r = await Ayrshare.kirim(env, MUSEUM, kc, item, jawab([{ platform: 'bluesky', message: 'There was an error logging into Bluesky. Please check your credentials' }], [{ status: 'success', platform: 'threads', postUrl: 'https://threads.com/1' }]), null, now);
  assert.deepEqual(r.rincian.map((x) => [x.platform, x.status, x.putus ?? false]), [['threads', 'terbit', false], ['bluesky', 'gagal', true]]);
  assert.deepEqual((await Ayrshare.keadaan(env, MUSEUM, kc, now)).tujuan.map((x) => [x.id, x.putus ?? false]), [['bluesky', true], ['threads', false]]);
  assert.equal(await Ayrshare.masalah(env, MUSEUM, kc, now), null);
  assert.match(await Ayrshare.masalah(env, MUSEUM, { tujuan: ['bluesky'] }, now), /terputus/);
  assert.equal(await Ayrshare.masalah(env, MUSEUM, { tujuan: ['bluesky'] }, now + 25 * 3_600_000), null);
  await Ayrshare.kirim(env, MUSEUM, kc, item, jawab([], [{ status: 'success', platform: 'bluesky', postUrl: 'https://bsky.app/1' }]), null, now + 60_000);
  assert.equal((await Ayrshare.keadaan(env, MUSEUM, kc, now)).tujuan[0].putus, undefined);
});

test('Ayrshare: platform yang ditolak tidak diikutkan sehari, dan tanpa tujuan tidak ada permintaan yang memakan kuota', async () => {
  const now = Date.parse('2026-12-29T10:00:00Z'), env = { AYRSHARE_API_KEY: 'k', STORE: toko() }, kc = { tujuan: ['bluesky', 'threads'] };
  await env.STORE.put('private/ayrshare.json', JSON.stringify({ akun: [{ platform: 'bluesky', nama: '@a' }, { platform: 'threads', nama: '@b' }], batas: 20, terpakai: 0, bulan: '2026-12', cek: new Date(now).toISOString() }));
  const dikirim = []; const jawab = (errors, postIds) => async (_u, o) => { dikirim.push(JSON.parse(o.body).platforms); return new Response(JSON.stringify({ id: 'x', errors, postIds }), { status: 200 }); };
  await Ayrshare.kirim(env, MUSEUM, kc, item, jawab([{ platform: 'threads', message: 'Error posting to Threads.' }], [{ status: 'success', platform: 'bluesky', postUrl: 'https://bsky.app/1' }]), null, now);
  await Ayrshare.kirim(env, MUSEUM, kc, item, jawab([], [{ status: 'success', platform: 'bluesky', postUrl: 'https://bsky.app/2' }]), null, now + 600_000);
  assert.deepEqual(dikirim[1], ['bluesky']);
  await Ayrshare.kirim(env, MUSEUM, kc, item, jawab([{ platform: 'bluesky', message: 'Max length of 300 characters exceeded for post.' }], []), null, now + 1_200_000).catch(() => {});
  const n = dikirim.length;
  await assert.rejects(Ayrshare.kirim(env, MUSEUM, kc, item, jawab([], []), null, now + 1_800_000), /dicoba lagi besok/);
  assert.equal(dikirim.length, n);
  await Ayrshare.kirim(env, MUSEUM, kc, item, jawab([], [{ status: 'success', platform: 'threads' }, { status: 'success', platform: 'bluesky' }]), null, now + 25 * 3_600_000);
  assert.deepEqual(dikirim.at(-1), ['bluesky', 'threads']);
  const c = JSON.parse(await (await env.STORE.get('private/ayrshare.json')).text());
  assert.deepEqual(c.jeda, {});
});
