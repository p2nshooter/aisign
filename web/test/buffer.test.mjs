import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Buffer from '../src/buffer.js';
import * as Pusat from '../src/pusat.js';
import { BISNIS, bisnisDari } from '../src/bisnis.js';

function toko() {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? { text: async () => m.get(k) } : null), put: async (k, v, o = {}) => { if (o.onlyIf && m.has(k)) return null; m.set(k, String(v)); return { key: k }; }, delete: async (k) => { m.delete(k); }, list: async ({ prefix }) => ({ objects: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) };
}
const J = (v, s = 200) => new Response(JSON.stringify(v), { status: s });
const AKUN = [
  { id: 'c1', name: 'media.bahari', displayName: 'Media Bahari', service: 'facebook', serviceId: '1515930731606160', externalLink: 'https://www.facebook.com/1515930731606160' },
  { id: 'c2', name: 'flagship_2026', displayName: null, service: 'threads', serviceId: '9', externalLink: 'https://www.threads.com/@flagship_2026' },
  { id: 'c3', name: 'futuresage', displayName: 'Future Sage', service: 'pinterest', serviceId: '8', externalLink: 'https://www.pinterest.com/futuresage/', metadata: { boards: [{ serviceId: 'p1', name: 'Digital Art' }, { serviceId: 'p2', name: 'Rubiy · Art for your walls' }] } },
];
function buffer(akun = AKUN) {
  const posting = [], unggah = [];
  let baca = 0;
  const f = async (url, init = {}) => {
    const b = JSON.parse(init.body ?? '{}');
    if (String(url).startsWith('https://uploads.buffer.com/')) { unggah.push(b); return J({ id: 'aset1', status: 'ready' }); }
    if (String(url) !== 'https://api.buffer.com') return J({}, 404);
    assert.equal(init.headers.authorization, 'Bearer kunci-buffer');
    if (b.query.includes('organizations')) { baca += 1; return J({ data: { account: { organizations: [{ id: 'o1' }] } } }); }
    if (b.query.includes('channels(')) return J({ data: { channels: akun } });
    posting.push(b.variables.input);
    return J({ data: { createPost: { post: { id: `post${posting.length}`, status: 'sending', externalLink: null } } } });
  };
  return { f, posting, unggah, baca: () => baca };
}
const kunci = { BUFFER_API_KEY: 'kunci-buffer' };
const MB = bisnisDari('mediabahari'), MUSEUM = bisnisDari('axto-io'), RUBIY = bisnisDari('rubiy');

test('Buffer: akun dipilih sendiri; Halaman Media Bahari hanya untuk beritanya, promosi tidak pernah masuk ke sana', async () => {
  const env = { STORE: toko(), ...kunci }, B = buffer();
  assert.equal(await Buffer.rawatToken(env, null, B.f), 'ok');
  assert.equal(await Buffer.rawatToken(env, null, B.f), 'ok');
  assert.equal(B.baca(), 1); // daftar akun tidak dibaca ulang sebelum 6 jam
  assert.equal(await Buffer.masalah(env, MB, { platform: 'facebook' }), null);
  assert.match(await Buffer.masalah(env, MUSEUM, { platform: 'facebook' }), /belum tersambung/);
  assert.equal(await Buffer.masalah(env, MUSEUM, { platform: 'threads' }), null);
  assert.match(await Buffer.masalah(env, MB, { platform: 'threads' }), /belum tersambung/); // akun promosi tidak dipakai berita
  assert.ok(!JSON.stringify(await Buffer.keadaan(env, MB, { platform: 'facebook' })).includes('kunci-buffer'));
});

test('Buffer: berita → kartu tautan dengan hashtag; promosi → gambar; pin → papan situsnya', async () => {
  const env = { STORE: toko(), ...kunci }, B = buffer();
  await Buffer.rawatToken(env, null, B.f);
  const r = await Buffer.kirim(env, MB, { platform: 'facebook' }, { judul: 'Panen garam', teks: 'Panen garam\n\nRingkasan.', tautan: 'https://mediabahari.id/berita/panen', gambar: 'https://mediabahari.id/a.jpg', tagar: ['Bahari', 'Media Bahari'], bentuk: 'tautan' }, B.f);
  assert.equal(r.url, 'https://www.facebook.com/1515930731606160');
  assert.deepEqual(B.posting[0].metadata.facebook, { type: 'post', linkAttachment: { url: 'https://mediabahari.id/berita/panen', title: 'Panen garam' } });
  assert.equal(B.posting[0].assets, undefined); // kartu tautan dan gambar tidak boleh bersamaan
  assert.ok(B.posting[0].text.endsWith('#Bahari #MediaBahari') && B.posting[0].mode === 'shareNow' && B.posting[0].channelId === 'c1');
  const seni = { judul: 'Senja', teks: 'Senja di pematang', tautan: 'https://rubiy.de/en/werk/1', gambar: 'https://aisign.my.id/media/rubiy/1.jpg', alt: 'Sawah', tagar: ['WallArt', 'Canvas'] };
  await Buffer.kirim(env, RUBIY, { platform: 'threads' }, seni, B.f);
  assert.deepEqual(B.posting[1].assets, [{ image: { id: 'aset1', metadata: { altText: 'Sawah' } } }]);
  assert.ok(B.posting[1].text.length <= 500 && B.posting[1].text.includes('https://rubiy.de/en/werk/1'));
  await Buffer.kirim(env, RUBIY, { platform: 'pinterest' }, seni, B.f);
  assert.deepEqual(B.posting[2].metadata.pinterest, { boardServiceId: 'p2', title: 'Senja', url: 'https://rubiy.de/en/werk/1' });
  assert.deepEqual(B.unggah[0], { url: seni.gambar, metadata: { filename: '1.jpg', organizationId: 'o1' } });
  await assert.rejects(Buffer.kirim(env, RUBIY, { platform: 'pinterest' }, { ...seni, gambar: '' }, B.f), /gambar/);
  await assert.rejects(Buffer.kirim(env, RUBIY, { platform: 'threads' }, seni, async (u, i) => (String(u).includes('uploads') ? J({ id: 'x', status: 'ready' }) : J({ data: { createPost: { message: 'Batas harian tercapai' } } }))), /Batas harian/);
});

test('pusat: kanal yang belum tersambung langsung berjalan lewat Buffer; Ayrshare melewati platform yang sudah punya jalur', async () => {
  const STORE = toko(), B = buffer(), env = { STORE, ...kunci, AYRSHARE_API_KEY: 'a' }, now = Date.parse('2026-12-29T15:00:00+07:00');
  await Pusat.rawat(env, async (u, i) => (String(u).includes('ayrshare') ? J({ activeSocialAccounts: ['bluesky', 'threads', 'pinterest'], monthlyPostCount: 0, monthlyPostQuota: 20 }) : B.f(u, i)), now);
  for (const b of BISNIS) if (b.id !== 'rubiy') await Pusat.simpanCfg(env, b.id, { aktif: false });
  await STORE.put('aisign/bisnis/rubiy/konten.json', JSON.stringify([{ id: 'k1', judul: 'Senja', teks: 'Senja', tautan: 'https://rubiy.de/en/werk/1', gambar: 'https://aisign.my.id/media/rubiy/1.jpg', tagar: [] }]));
  const kirimAyr = [];
  const f = async (u, i) => { if (String(u).endsWith('/api/post')) { kirimAyr.push(JSON.parse(i.body)); return J({ postIds: [{ status: 'success', platform: 'bluesky', postUrl: 'https://bsky.app/x' }] }); } return B.f(u, i); };
  const jejak = {};
  for (let n = 0; n < 4; n += 1) for (const [k, v] of Object.entries(await Pusat.tick(env, f, now + n * 600_000))) if (v === 'terbit') jejak[k] = v;
  assert.deepEqual(Object.keys(jejak).sort(), ['rubiy/ayrshare', 'rubiy/pinterest', 'rubiy/threads']);
  assert.deepEqual(kirimAyr[0].platforms, ['bluesky']);
  const r = (await Pusat.ringkasan(env, now, f));
  const k = r.bisnis.find((b) => b.id === 'rubiy').kanal.find((x) => x.id === 'threads');
  assert.deepEqual([k.masalah, k.sambungan.lewat, k.sambungan.akun], ['', 'Buffer', 'flagship_2026']);
  assert.deepEqual(r.buffer.akun.map((a) => a.layanan), ['facebook', 'threads', 'pinterest']);
  assert.ok(!JSON.stringify(r).includes('kunci-buffer'));
});
