import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as Pusat from '../src/pusat.js';
import { BISNIS, PLATFORM, bisnisDari } from '../src/bisnis.js';
import * as LI from '../src/linkedin.js';
import { namaSecret, simpanAplikasi } from '../src/kunci.js';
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
  set(S, 'private/social-credentials.json', { x: { api_key: 'tetap' }, linkedin: { apps: { AXTO: { client_id: 'cid', client_secret: 'rahasia' } } } });
  for (const b of ['axto-dev', 'xaa']) set(S, `private/oauth/linkedin/${b}.json`, { access_token: `tok-${b}`, expires_at: Date.parse('2027-02-01T00:00:00Z'), sub: `abc-${b}` });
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
/** xaa.es punya aplikasi LinkedIn sendiri lewat secret GitHub. */
const XAA = { LINKEDIN_CLIENT_ID_XAA: 'cid2', LINKEDIN_SECRET_ID_XAA: 'rahasia2' };
const mati = (S, kecuali = []) => Promise.all(BISNIS.filter((b) => !kecuali.includes(b.id)).map((b) => Pusat.simpanCfg({ STORE: S }, b.id, { aktif: false })));
const hanya = (id, ...nyala) => Object.fromEntries(bisnisDari(id).kanal.map((k) => [k.id, { aktif: nyala.includes(k.id) }]));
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

test('bawaan: autopost menyala hanya untuk situs yang dipromosikan; tanpa sambungan atau konten tidak ada yang terkirim', async () => {
  const S = r2(); linkedinSiap(S);
  const nyala = [];
  for (const b of BISNIS) if ((await Pusat.bacaCfg({ STORE: S }, b)).aktif) nyala.push(b.id);
  assert.deepEqual(nyala, ['axto-io', 'rubiy', 'luaja', 'axto-dev', 'xaa']);
  const L = linkedin();
  const hasil = await Pusat.tick({ STORE: S, ...XAA }, L.f, JAM('15:00'));
  assert.ok(Object.values(hasil).every((v) => ['belum_siap', 'tanpa_konten'].includes(v)), JSON.stringify(hasil));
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
  const S = r2(); linkedinSiap(S); await mati(S);
  await Pusat.simpanCfg({ STORE: S }, 'axto-dev', { aktif: true, kanal: hanya('axto-dev', 'linkedin') });
  await Pusat.simpanCfg({ STORE: S }, 'axto-io', { aktif: true, kanal: Object.fromEntries(bisnisDari('axto-io').kanal.map((k) => [k.id, { aktif: k.id === 'x-axtodigital' }])) });
  const L = linkedin();
  assert.deepEqual(await Pusat.tick({ STORE: S }, L.f, JAM('15:00')), { 'axto-dev/linkedin': 'tanpa_konten', 'axto-io/x-axtodigital': 'adaptor_belum' });
  assert.equal(L.calls.length, 0);
});

test('slot: jatah dibagi rata di jam mulai–selesai; satu slot sekali terbit; konten tidak diulang; hanya untuk situsnya sendiri', async () => {
  const S = r2(); linkedinSiap(S); await mati(S);
  const env = { STORE: S, ...XAA };
  await Pusat.simpanCfg(env, 'xaa', { aktif: true, kanal: { ...hanya('xaa', 'linkedin'), linkedin: { aktif: true, jatah: 2, mulai: '08:00', selesai: '20:00' } } });
  set(S, 'aisign/bisnis/xaa/konten.json', [{ id: 'k1', teks: 'Halo dari xaa', tautan: 'https://xaa.es', tagar: ['Web'] }, { id: 'k2', teks: 'Dua' }]);
  set(S, 'aisign/bisnis/axto-dev/konten.json', [{ id: 'lain', teks: 'Bukan xaa' }]);
  const L = linkedin();
  assert.deepEqual(await Pusat.tick(env, L.f, JAM('07:00')), { 'xaa/linkedin': 'nanti' });
  assert.deepEqual(await Pusat.tick(env, L.f, JAM('08:05')), { 'xaa/linkedin': 'terbit' });
  assert.deepEqual(await Pusat.tick(env, L.f, JAM('08:15')), { 'xaa/linkedin': 'sudah' });
  // jejaknya hilang (cron bertumpuk): catatan slot yang sudah ada tetap mencegah posting ganda
  const jejak = baca(S, 'aisign/bisnis/xaa/jejak.json');
  set(S, 'aisign/bisnis/xaa/jejak.json', { ...jejak, slot: {} });
  assert.deepEqual(await Pusat.tick(env, L.f, JAM('08:25')), { 'xaa/linkedin': 'diambil' });
  assert.deepEqual(await Pusat.tick(env, L.f, JAM('14:05')), { 'xaa/linkedin': 'terbit' });
  const posts = L.calls.filter((c) => c.url.endsWith('/rest/posts')).map((c) => JSON.parse(c.init.body));
  assert.deepEqual(posts.map((p) => p.commentary.split('\n')[0]), ['Halo dari xaa', 'Dua']);
  assert.equal(posts[0].author, 'urn:li:person:abc-xaa');
  assert.equal(L.calls[0].init.headers.Authorization, 'Bearer tok-xaa');
  assert.equal(baca(S, 'aisign/bisnis/xaa/riwayat/20261229/linkedin_0.json').status, 'terbit');
});

test('konten berikutnya: yang belum dipakai dulu, lalu yang paling lama; Instagram dan Pinterest hanya yang bergambar', () => {
  const k = [{ id: 'a', teks: 'a' }, { id: 'b', teks: 'b', gambar: 'https://x/b.jpg' }, { id: 'c', teks: 'c', platform: ['linkedin'] }];
  assert.equal(Pusat.kontenUntuk(k, 'linkedin', {}).id, 'a');
  assert.equal(Pusat.kontenUntuk(k, 'linkedin', { a: '20261201' }).id, 'b');
  assert.equal(Pusat.kontenUntuk(k, 'linkedin', { a: '20261205', b: '20261201', c: '20261203' }).id, 'b');
  assert.equal(Pusat.kontenUntuk(k, 'instagram', {}).id, 'b');
  assert.equal(Pusat.kontenUntuk([{ id: 'a', teks: 'a' }], 'pinterest', {}), null);
});

test('situs berita: setiap berita di umpan diposting sekali ke Halamannya, terlama dulu, dengan hashtag dan kartu tautan', async () => {
  const S = r2(), MB = bisnisDari('mediabahari'); assert.equal((await Pusat.simpanCfg({ STORE: S }, 'mediabahari', { aktif: true })).aktif, false); // memposting sendiri: tidak bisa dinyalakan di sini
  MB.sendiri = false; await mati(S, ['mediabahari']);
  await Pusat.simpanCfg({ STORE: S }, 'mediabahari', { aktif: true, kanal: { instagram: { aktif: false }, threads: { aktif: false } } });
  set(S, 'private/oauth/facebook.json', { halaman: [{ id: '9', nama: 'Lain', token: 't9' }, { id: '1515930731606160', nama: 'Media Bahari', token: 'th' }] });
  const b = (n, jam, tags) => ({ id: `https://mediabahari.id/berita/kabar-${n}`, url: `https://mediabahari.id/berita/kabar-${n}`, title: `Kabar ${n}`, summary: `Ringkasan ${n}.`, image: `https://mediabahari.id/media/${n}.jpg`, date_published: jam, tags });
  let umpan = [b(2, '2026-12-28T09:00:00+07:00', ['Layanan Publik', 'harga bbm']), b(1, '2026-12-28T08:00:00+07:00', []), b(0, '2026-12-20T08:00:00+07:00', [])];
  const kirim = [];
  const f = async (url, init = {}) => {
    if (String(url) === 'https://mediabahari.id/feed.json') return Response.json({ items: umpan });
    kirim.push([String(url), init.body]);
    return Response.json({ id: `9_${kirim.length}` });
  };
  const env = { STORE: S };
  assert.deepEqual(await Pusat.tick(env, f, JAM('12:00')), { 'mediabahari/facebook': 'terbit' });
  assert.deepEqual(await Pusat.tick(env, f, JAM('12:10')), { 'mediabahari/facebook': 'sudah' });
  assert.deepEqual(await Pusat.tick(env, f, JAM('12:30')), { 'mediabahari/facebook': 'terbit' });
  assert.deepEqual(await Pusat.tick(env, f, JAM('13:00')), { 'mediabahari/facebook': 'menunggu_berita' }); // tidak pernah diulang; berita 8 hari lalu dilewati
  assert.match(kirim[0][0], /\/1515930731606160\/feed$/);
  assert.equal(kirim[0][1].get('link'), 'https://mediabahari.id/berita/kabar-1');
  assert.equal(kirim[0][1].get('message'), 'Kabar 1\n\nRingkasan 1.\n\n#Berita #Indonesia #MediaBahari');
  assert.equal(kirim[1][1].get('message'), 'Kabar 2\n\nRingkasan 2.\n\n#LayananPublik #HargaBbm #MediaBahari');
  umpan = [b(3, '2026-12-28T13:05:00+07:00', ['Bahari']), ...umpan];
  assert.deepEqual(await Pusat.tick(env, f, JAM('13:10')), { 'mediabahari/facebook': 'terbit' }); // berita baru langsung di putaran berikutnya
  MB.sendiri = true;
});

test('satu putaran cron memposting paling banyak dua kanal; sisanya di putaran berikutnya', async () => {
  const S = r2(); linkedinSiap(S);
  const env = { STORE: S, ...XAA, THREADS_APP_ID: '1', THREADS_APP_SECRET: 's' };
  await mati(S, ['axto-dev', 'xaa', 'luaja']);
  set(S, 'private/oauth/threads/luaja.json', { access_token: 't', jenis: 'panjang', expires_at: Date.parse('2027-02-01T00:00:00Z') });
  for (const b of ['axto-dev', 'xaa', 'luaja']) set(S, `aisign/bisnis/${b}/konten.json`, [{ id: 'k', teks: b }]);
  const L = linkedin();
  const a = await Pusat.tick(env, L.f, JAM('15:00'));
  assert.equal(Object.values(a).filter((v) => v === 'terbit' || v === 'gagal').length, 2);
  assert.equal(Object.values(a).filter((v) => v === 'putaran_berikutnya').length > 0, true);
});

test('ID halaman diisi → posting atas nama halaman; sambungan minta izin halaman', async () => {
  const S = r2(); linkedinSiap(S); await mati(S);
  await Pusat.simpanCfg({ STORE: S }, 'axto-dev', { aktif: true, kanal: { facebook: { aktif: false }, linkedin: { aktif: true, jatah: 1, org: 'urn:li:organization:42' } } });
  set(S, 'aisign/bisnis/axto-dev/konten.json', [{ id: 'k', teks: 'AXTO' }]);
  const L = linkedin();
  await Pusat.tick({ STORE: S }, L.f, JAM('15:00'));
  assert.equal(JSON.parse(L.calls.find((c) => c.url.endsWith('/rest/posts')).init.body).author, 'urn:li:organization:42');
  assert.equal(await Pusat.linkedinPakaiHalaman({ STORE: S }, bisnisDari('axto-dev')), true);
  assert.equal(await Pusat.linkedinPakaiHalaman({ STORE: S }, bisnisDari('xaa')), false);
});

test('ringkasan: semua situs, keadaan setiap kanalnya, tanpa token atau secret', async () => {
  const S = r2(); linkedinSiap(S);
  const r = await Pusat.ringkasan({ STORE: S, ...XAA, PINTEREST_APP_ID_RUBIY: '1234567', PINTEREST_APP_SECRET_RUBIY: 'rahasia-pin' }, JAM('12:00'));
  assert.equal(r.bisnis.length, BISNIS.length);
  assert.equal(r.platform.x.jatah, 17);
  const kanal = (b, k) => r.bisnis.find((x) => x.id === b).kanal.find((x) => x.id === k);
  assert.equal(kanal('xaa', 'linkedin').masalah, '');
  assert.equal(kanal('rubiy', 'pinterest').sambungan.aplikasi, true);
  assert.equal(kanal('luaja', 'pinterest').sambungan.aplikasi, false);
  assert.deepEqual(kanal('luaja', 'pinterest').secret, ['PINTEREST_APP_ID_LUAJA', 'PINTEREST_APP_SECRET_LUAJA']);
  const t = JSON.stringify(r);
  assert.doesNotMatch(t, /tok-|rahasia|abc-|cid|1234567/);
});

test('LinkedIn: kunci dari portal disimpan per situs tanpa menyentuh kredensial lain; token diperbarui 7 hari sebelum habis', async () => {
  const S = r2(); linkedinSiap(S);
  const b = bisnisDari('axto-dev');
  await simpanAplikasi({ STORE: S }, 'linkedin', b, { id: 'baru12345', rahasia: 'rahasia-baru-1' });
  const k = baca(S, 'private/social-credentials.json');
  assert.equal(k.x.api_key, 'tetap');
  assert.equal(k.linkedin.apps.AXTO.client_id, 'cid');
  assert.deepEqual(k.situs, { 'axto-dev': { linkedin: { id: 'baru12345', secret: 'rahasia-baru-1' } } });
  const jalur = 'private/oauth/linkedin/axto-dev.json';
  set(S, jalur, { ...baca(S, jalur), expires_at: JAM('12:00') + 3 * 86_400_000, refresh_token: 'r1' });
  const f = async (_u, init) => { assert.equal(init.body.get('client_id'), 'baru12345'); return new Response(JSON.stringify({ access_token: 'tok2', expires_in: 5_184_000 }), { status: 200 }); };
  assert.equal(await LI.rawatToken({ STORE: S }, b, f, JAM('12:00')), 'diperbarui');
  assert.equal(baca(S, jalur).access_token, 'tok2');
  assert.equal(baca(S, 'private/oauth/linkedin/xaa.json').access_token, 'tok-xaa');
});

test('Posting sekarang dari portal: konten sendiri, hanya tautan https, dicatat di riwayat', async () => {
  const S = r2(); linkedinSiap(S);
  const env = { STORE: S, ...XAA };
  const L = linkedin();
  const r = await Pusat.kirimSekarang(env, 'xaa', 'linkedin', { teks: 'Halo', tautan: 'http://tidak-aman.example', tagar: 'web, #app' }, L.f, JAM('10:00'));
  assert.equal(r.status, 'terbit');
  assert.match(r.url, /linkedin\.com\/feed\/update/);
  assert.ok(!JSON.parse(L.calls[0].init.body).commentary.includes('http://'));
  assert.equal([...S.m.keys()].filter((k) => k.startsWith('aisign/bisnis/xaa/riwayat/20261229/linkedin_uji')).length, 1);
  assert.equal((await Pusat.kirimSekarang(env, 'luaja', 'threads', { teks: 'x' }, L.f)).status, 'belum_siap');
  await assert.rejects(Pusat.kirimSekarang(env, 'xaa', 'linkedin', { teks: ' ' }, L.f), /teks/);
  await assert.rejects(Pusat.kirimSekarang(env, 'axto-io', 'telegram-nft', { teks: 'x' }, L.f), /adaptor/);
});

test('router: API pusat butuh sesi', async () => {
  const env = { STORE: r2() };
  assert.equal((await app.fetch(new Request('https://aisign.my.id/api/pusat'), env)).status, 401);
  assert.equal((await app.fetch(new Request('https://aisign.my.id/api/konten?bisnis=xaa'), env)).status, 401);
  assert.equal((await app.fetch(new Request('https://aisign.my.id/api/kirim', { method: 'POST', headers: { origin: 'https://aisign.my.id' }, body: '{}' }), env)).status, 401);
  assert.equal((await app.fetch(new Request('https://aisign.my.id/api/bisnis', { method: 'POST', headers: { origin: 'https://aisign.my.id' }, body: '{}' }), env)).status, 401);
});

test('deploy.yml memasang setiap secret yang namanya ditampilkan portal', () => {
  const yml = readFileSync(new URL('../../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  const nama = new Set(BISNIS.flatMap((b) => b.kanal.flatMap((k) => namaSecret(k.platform, b))));
  for (const n of [...nama, 'AYRSHARE_API_KEY', 'INSTAGRAM_ACCESS_TOKEN', 'BUFFER_API_KEY']) {
    assert.ok(yml.includes(`${n}: \${{ secrets.${n} }}`), `${n} belum ada di env`);
    assert.match(yml, new RegExp(`NAMA="[^"]*\\b${n}\\b[^"]*"`), `${n} belum ada di NAMA`);
  }
});
