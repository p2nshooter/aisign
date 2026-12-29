/**
 * Adaptor Ayrshare untuk pusat autopost (pemilik, 28 Des 2026: „ayrshare jg ada“).
 *
 *   kunci      secret AYRSHARE_API_KEY
 *   akun       satu profil Ayrshare dengan satu akun per platform; nama akun dan kuotanya dibaca cron (GET /api/user, paling sering
 *              6 jam sekali) dan disimpan di R2 private/ayrshare.json
 *   kuota      dihitung per permintaan, bukan per platform: satu konten ke lima platform = satu hitungan. Percobaan yang gagal ikut
 *              dihitung, jadi yang gagal tidak diulang otomatis. Kuota kembali penuh tanggal 1 setiap bulan (UTC).
 *   putus      platform yang ditolak karena sambungannya di Ayrshare kedaluwarsa dicatat; portal menampilkannya, dan kanal yang
 *              semua tujuannya terputus menunggu sehari supaya kuotanya tidak terbuang
 *   jeda       pemilik, 29 Des 2026: „klo mengganggu putuskan, takut habis kuota nya“. Platform yang ditolak karena alasan apa pun
 *              tidak diikutkan lagi selama sehari, karena percobaan yang gagal tetap memakan kuota; sesudah itu dicoba sekali lagi
 *   tujuan     platform yang dipakai situs itu (`tujuan` di pengaturan kanal); platform lain di profil yang sama tidak disentuh
 */
import { baca, tulis, isi, Galat, susun } from './kunci.js';

const API = 'https://api.ayrshare.com/api';
const SIMPAN = 'private/ayrshare.json';
const CEK_MS = 6 * 3_600_000;
export const NAMA = { bluesky: 'Bluesky', threads: 'Threads', pinterest: 'Pinterest', linkedin: 'LinkedIn', facebook: 'Facebook', instagram: 'Instagram', gmb: 'Google Business', tiktok: 'TikTok', reddit: 'Reddit', snapchat: 'Snapchat', telegram: 'Telegram', twitter: 'X', youtube: 'YouTube' };
/** Platform yang bisa menerima satu gambar + teks tanpa isian wajib lain. */
export const TUJUAN = ['bluesky', 'threads', 'pinterest', 'linkedin', 'facebook', 'instagram', 'gmb', 'telegram'];
const BATAS = { bluesky: [300, 3], threads: [500, 1], pinterest: [500, 5], linkedin: [3000, 5], facebook: [5000, 5], instagram: [2200, 25], gmb: [1500, 0], telegram: [1024, 3] };

const bulan = (ms) => new Date(ms).toISOString().slice(0, 7);
const kepala = (env) => ({ Authorization: `Bearer ${isi(env.AYRSHARE_API_KEY)}`, 'content-type': 'application/json' });
/** Kuota bulan ini; hitungan bulan lalu tidak berlaku lagi. */
const terpakai = (c, now) => (c?.bulan === bulan(now) ? Number(c.terpakai ?? 0) : 0);
/** Penolakan karena sambungan akunnya di Ayrshare sudah tidak berlaku (bukan karena isi postingnya). */
const TERPUTUS = /re-?link|unlink|not linked|authoriz|access token|session has been invalidated|logging in|log in to|credential|expired/i;
const HARI = 86_400_000;
const putusBaru = (c, p, now) => Boolean(c?.putus?.[p]) && now - Date.parse(c.putus[p]) < HARI;
const jedaBaru = (c, p, now) => putusBaru(c, p, now) || (Boolean(c?.jeda?.[p]) && now - Date.parse(c.jeda[p]) < HARI);

export async function keadaan(env, _b, kc, now = Date.now()) {
  const c = await baca(env.STORE, SIMPAN);
  const akun = c?.akun ?? [];
  const dipakai = akun.filter((a) => (kc?.tujuan ?? []).includes(a.platform));
  return {
    aplikasi: Boolean(isi(env.AYRSHARE_API_KEY)), tersambung: Boolean(isi(env.AYRSHARE_API_KEY) && dipakai.length), expires_at: null, perbarui: true,
    akun: dipakai.map((a) => `${NAMA[a.platform] ?? a.platform} ${a.nama}`).join(' · '),
    tujuan: akun.filter((a) => TUJUAN.includes(a.platform)).map((a) => ({ id: a.platform, nama: `${NAMA[a.platform]} ${a.nama}`, ...(c.putus?.[a.platform] ? { putus: true } : {}) })),
    kuota: c?.batas ? { terpakai: terpakai(c, now), batas: c.batas } : null,
    catatan: isi(env.AYRSHARE_API_KEY) && !dipakai.length ? (akun.length ? '' : 'Daftar akun sedang dibaca; muat ulang sebentar lagi.') : '',
  };
}
export async function masalah(env, _b, kc, now = Date.now()) {
  if (!isi(env.AYRSHARE_API_KEY)) return 'Secret AYRSHARE_API_KEY belum ada.';
  const c = await baca(env.STORE, SIMPAN);
  if (!c?.akun?.length) return 'Daftar akun Ayrshare sedang dibaca.';
  const dipakai = c.akun.filter((a) => (kc?.tujuan ?? []).includes(a.platform));
  if (!dipakai.length) return 'Semua akunnya sudah punya jalur sendiri.';
  if (dipakai.every((a) => putusBaru(c, a.platform, now))) return 'Akunnya terputus di Ayrshare; sambungkan ulang di app.ayrshare.com.';
  if (c?.batas && terpakai(c, now) >= c.batas) return `Kuota Ayrshare bulan ini habis (${c.batas} posting); penuh lagi tanggal 1.`;
  return null;
}

/** Setiap cron: nama akun dan kuota dibaca ulang paling sering 6 jam sekali. */
export async function rawatToken(env, _b, f = fetch, now = Date.now()) {
  if (!isi(env.AYRSHARE_API_KEY)) return 'tidak_tersambung';
  const c = (await baca(env.STORE, SIMPAN)) ?? {};
  if (c.akun?.length && c.bulan === bulan(now) && now - Date.parse(c.cek || 0) < CEK_MS) return 'ok';
  const r = await f(`${API}/user`, { headers: kepala(env) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r?.ok) return 'ditolak';
  const nama = new Map((j.displayNames ?? []).map((d) => [d.platform, d.username ? `@${d.username}` : String(d.displayName ?? '')]));
  await tulis(env.STORE, SIMPAN, { akun: (j.activeSocialAccounts ?? []).map((p) => ({ platform: p, nama: nama.get(p) ?? '' })), terpakai: Number(j.monthlyPostCount ?? 0), batas: Number(j.monthlyPostQuota ?? 0) || null, ...(c.putus ? { putus: c.putus } : {}), ...(c.jeda ? { jeda: c.jeda } : {}), bulan: bulan(now), cek: new Date(now).toISOString() });
  return 'ok';
}

/** Kirim satu konten ke semua tujuan dalam satu permintaan. Hasil per platform dikembalikan di `rincian`. */
export async function kirim(env, _b, kc, item, f = fetch, _tunggu = null, now = Date.now()) {
  const c = (await baca(env.STORE, SIMPAN)) ?? {};
  const ada = new Set((c.akun ?? []).map((a) => a.platform));
  const cocok = (kc?.tujuan ?? []).filter((p) => TUJUAN.includes(p) && ada.has(p) && (item.gambar || !['pinterest', 'instagram'].includes(p)));
  const tujuan = cocok.filter((p) => !jedaBaru(c, p, now));
  if (!tujuan.length) throw new Galat(cocok.length ? 'Semua akun Ayrshare untuk konten ini baru saja ditolak; dicoba lagi besok supaya kuotanya tidak terbuang.' : 'Tidak ada akun Ayrshare yang cocok untuk konten ini.');
  const badan = {
    post: Object.fromEntries(tujuan.map((p) => [p, susun(p === 'pinterest' ? { ...item, tautan: '' } : item, ...BATAS[p])])),
    platforms: tujuan,
    ...(item.gambar ? { mediaUrls: [item.gambar] } : {}),
    ...(tujuan.includes('pinterest') ? { pinterestOptions: { title: String(item.judul || item.teks.split('\n')[0]).slice(0, 100), ...(item.tautan ? { link: item.tautan } : {}), ...(item.alt ? { altText: String(item.alt).slice(0, 500) } : {}) } } : {}),
  };
  badan.post.default = badan.post[tujuan[0]];
  let r;
  try { r = await f(`${API}/post`, { method: 'POST', headers: kepala(env), body: JSON.stringify(badan) }); } catch {
    throw new Galat('Ayrshare tidak menjawab saat memposting — periksa akunnya sebelum memposting lagi.', false);
  }
  const j = await r.json().catch(() => ({}));
  const jadi = (j.postIds ?? []).filter((x) => x.status === 'success');
  const rincian = [...jadi.map((x) => ({ platform: x.platform, status: 'terbit', url: x.postUrl ?? '' })), ...(j.errors ?? []).map((x) => ({ platform: x.platform ?? '', status: 'gagal', galat: String(x.message ?? '').slice(0, 160), ...(TERPUTUS.test(x.message ?? '') ? { putus: true } : {}) }))];
  const putus = { ...c.putus }, jeda = { ...c.jeda };
  for (const x of rincian) {
    if (x.putus) putus[x.platform] = new Date(now).toISOString(); else if (x.status === 'terbit') delete putus[x.platform];
    if (x.status === 'gagal') jeda[x.platform] = new Date(now).toISOString(); else delete jeda[x.platform];
  }
  await tulis(env.STORE, SIMPAN, { ...c, terpakai: terpakai(c, now) + 1, bulan: bulan(now), putus, jeda });
  if (!jadi.length) throw new Galat(`Ayrshare menolak: ${String(j.errors?.[0]?.message || j.message || `HTTP ${r.status}`).slice(0, 200)}`, r.status < 500);
  return { urn: String(j.id ?? jadi[0].id), url: jadi[0].postUrl ?? '', rincian };
}
