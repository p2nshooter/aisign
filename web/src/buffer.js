/**
 * Adaptor Buffer untuk pusat autopost (pemilik, 28 Des 2026: „Itu otomatis aja … g usah pilih akun“ · „sambungin dr sisi Anda aja“).
 *
 * Satu secret, BUFFER_API_KEY, membuka semua akun yang tersambung di Buffer — tanpa alamat balik, tanpa aplikasi Meta/Pinterest
 * sendiri. aisign membaca daftar akunnya setiap enam jam dan memilih sendiri akun untuk setiap situs:
 *   situs berita   hanya akun miliknya (ID Halaman `fb`, akun `ig`, atau namanya menyebut situs itu); tidak pernah akun promosi
 *   situs lain     akun yang namanya menyebut situs itu, atau acak (tetap sama untuk situs yang sama) di antara akun yang bukan
 *                  milik situs berita
 * Kanal yang sudah tersambung langsung ke platformnya tidak lewat Buffer.
 *
 * Batas paket gratis: 3 akun, 150 permintaan per 15 menit, 600 per hari, 1.000 per akun per 30 hari. Jadi satu posting = satu
 * permintaan GraphQL (gambar lewat layanan unggah, di luar hitungan itu), dan alamat postingnya hanya dibaca saat uji manual.
 */
import { baca, tulis, isi, cocokNama, undi, Galat, susun, sha256 } from './kunci.js';
import { BISNIS } from './bisnis.js';

const API = 'https://api.buffer.com';
const UNGGAH = 'https://uploads.buffer.com/uploads/url';
const SIMPAN = 'private/buffer.json';
const CEK_MS = 6 * 3_600_000;
/** Nama layanan di Buffer untuk platform aisign, dengan batas teks dan jumlah tagarnya. */
export const LAYANAN = { facebook: ['facebook', 5000, 5], threads: ['threads', 500, 1], pinterest: ['pinterest', 500, 5], linkedin: ['linkedin', 3000, 5], instagram: ['instagram', 2200, 5] };

async function graphql(env, query, variables, f, tahap) {
  let r;
  try { r = await f(API, { method: 'POST', headers: { authorization: `Bearer ${isi(env.BUFFER_API_KEY)}`, 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }) }); } catch {
    throw new Galat(`Buffer tidak menjawab (${tahap}).`, tahap !== 'posting');
  }
  const j = await r.json().catch(() => ({}));
  const g = j.errors?.[0]?.message ?? (r.ok ? '' : `HTTP ${r.status}`);
  if (g) throw new Galat(`Buffer menolak (${tahap}): ${String(g).slice(0, 200)}`, r.status < 500);
  return j.data ?? {};
}

const milikBerita = (x) => BISNIS.some((b) => b.umpan && punya(b, x));
const punya = (b, x) => (b.fb && x.id_platform === b.fb) || (b.ig && b.umpan && x.layanan === 'instagram' && `@${x.nama}`.toLowerCase() === b.ig) || cocokNama(b, [x]) !== null;
/** Akun Buffer untuk satu platform di satu situs, atau null. */
export function akunUntuk(b, platform, akun = []) {
  const l = akun.filter((x) => x.layanan === LAYANAN[platform]?.[0]);
  if (b.umpan) return l.find((x) => punya(b, x)) ?? null;
  const bebas = l.filter((x) => !milikBerita(x));
  return cocokNama(b, bebas) ?? bebas[undi(b.id, bebas.length || 1)] ?? null;
}

export async function keadaan(env, b, kc) {
  const c = await baca(env.STORE, SIMPAN);
  const a = isi(env.BUFFER_API_KEY) ? akunUntuk(b, kc.platform, c?.akun) : null;
  return { aplikasi: Boolean(isi(env.BUFFER_API_KEY)), tersambung: Boolean(a), expires_at: null, perbarui: true, akun: a?.nama ?? '', lewat: 'Buffer', catatan: '' };
}
export async function masalah(env, b, kc) {
  if (!isi(env.BUFFER_API_KEY)) return 'Secret BUFFER_API_KEY belum ada.';
  return akunUntuk(b, kc.platform, (await baca(env.STORE, SIMPAN))?.akun) ? null : 'Akunnya belum tersambung di Buffer.';
}

/** Untuk portal: kunci sudah ada atau belum, dan nama akunnya. */
export async function daftar(env) {
  const c = await baca(env.STORE, SIMPAN);
  return { kunci: Boolean(isi(env.BUFFER_API_KEY)), akun: isi(env.BUFFER_API_KEY) ? (c?.akun ?? []).map(({ layanan, nama }) => ({ layanan, nama })) : [] };
}

const AKUN = `query($o: OrganizationId!) { channels(input: { organizationId: $o }) { id name displayName service serviceId externalLink isDisconnected isLocked isQueuePaused metadata { ... on PinterestMetadata { boards { serviceId name } } } } }`;
/** Setiap cron: daftar akun dibaca ulang paling sering 6 jam sekali, atau segera bila kuncinya berganti. */
export async function rawatToken(env, _b, f = fetch, now = Date.now()) {
  if (!isi(env.BUFFER_API_KEY)) return 'tidak_tersambung';
  const c = (await baca(env.STORE, SIMPAN)) ?? {};
  const asal = await sha256(isi(env.BUFFER_API_KEY));
  if (c.asal === asal && now - Date.parse(c.cek || 0) < (c.akun?.length ? CEK_MS : 30 * 60_000)) return c.akun?.length ? 'ok' : 'belum_ada_akun';
  try {
    const org = (await graphql(env, 'query { account { organizations { id } } }', {}, f, 'akun')).account?.organizations?.[0]?.id;
    const l = org ? (await graphql(env, AKUN, { o: org }, f, 'daftar akun')).channels ?? [] : [];
    const akun = l.filter((x) => !x.isDisconnected && !x.isLocked).map((x) => ({ id: x.id, id_platform: String(x.serviceId ?? ''), layanan: x.service, nama: String(x.displayName || x.name || ''), url: x.externalLink ?? '', ...(x.metadata?.boards ? { papan: x.metadata.boards.map((p) => ({ id: p.serviceId, nama: p.name })) } : {}) }));
    await tulis(env.STORE, SIMPAN, { asal, org, akun, cek: new Date(now).toISOString() });
    return akun.length ? 'ok' : 'belum_ada_akun';
  } catch (e) { return String(e.message).slice(0, 120); }
}

/** Gambar dari alamat https → aset Buffer (diunduh oleh Buffer sendiri). */
async function unggah(env, org, url, f) {
  const nama = new URL(url).pathname.split('/').pop() || 'gambar.jpg';
  const r = await f(UNGGAH, { method: 'POST', headers: { authorization: `Bearer ${isi(env.BUFFER_API_KEY)}`, 'content-type': 'application/json', prefer: 'wait=25' }, body: JSON.stringify({ url, metadata: { filename: /\.(jpe?g|png|webp)$/i.test(nama) ? nama : `${nama}.jpg`, organizationId: org } }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r?.ok || !j.id || j.status === 'processing') throw new Galat(`Buffer belum bisa mengambil gambarnya (${r?.status ?? 'tanpa jawaban'}).`);
  return j.id;
}

const POSTING = `mutation($input: CreatePostInput!) { createPost(input: $input) { ... on PostActionSuccess { post { id status externalLink } } ... on MutationError { message } } }`;
/** Kirim satu konten sekarang. `kc.platform` = platform aisign kanal itu. */
export async function kirim(env, b, kc, item, f = fetch) {
  const c = (await baca(env.STORE, SIMPAN)) ?? {};
  const a = akunUntuk(b, kc.platform, c.akun);
  if (!a) throw new Galat('Akunnya belum tersambung di Buffer.');
  const [layanan, batas, maksTagar] = LAYANAN[kc.platform];
  const gambar = /^https:\/\//.test(item.gambar || '') ? item.gambar : '';
  const kartu = item.bentuk === 'tautan' && item.tautan && ['facebook', 'threads', 'linkedin'].includes(layanan);
  if (!gambar && ['instagram', 'pinterest'].includes(layanan)) throw new Galat('Kanal ini membutuhkan gambar.');
  const metadata = {
    facebook: { type: 'post' }, instagram: { type: 'post', shouldShareToFeed: true },
    pinterest: { boardServiceId: papan(b, a.papan), title: String(item.judul || item.teks.split('\n')[0]).slice(0, 100), ...(item.tautan ? { url: item.tautan } : {}) },
  }[layanan] ?? {};
  if (layanan === 'pinterest' && !metadata.boardServiceId) throw new Galat('Akun Pinterest itu belum punya papan.');
  if (kartu) metadata.linkAttachment = { url: item.tautan, title: String(item.judul || '').slice(0, 200) };
  const input = {
    channelId: a.id, schedulingType: 'automatic', mode: 'shareNow',
    text: susun(layanan === 'pinterest' ? { ...item, tautan: '' } : item, batas, maksTagar),
    ...(gambar && !kartu ? { assets: [{ image: { id: await unggah(env, c.org, gambar, f), ...(item.alt ? { metadata: { altText: String(item.alt).slice(0, 500) } } : {}) } }] } : {}),
    ...(Object.keys(metadata).length ? { metadata: { [layanan]: metadata } } : {}),
  };
  const h = (await graphql(env, POSTING, { input }, f, 'posting')).createPost ?? {};
  if (!h.post?.id) throw new Galat(`Buffer menolak posting: ${String(h.message ?? 'tanpa alasan').slice(0, 200)}`);
  return { urn: String(h.post.id), url: h.post.externalLink ?? a.url ?? '' };
}
/** Papan Pinterest situs ini: yang bernama `papan` di bisnis.js, yang namanya cocok, atau acak tetap. */
const papan = (b, daftar = []) => (daftar.find((x) => x.nama.trim().toLowerCase() === String(b.papan ?? '').toLowerCase()) ?? cocokNama(b, daftar) ?? daftar[undi(b.id, daftar.length || 1)])?.id ?? '';
