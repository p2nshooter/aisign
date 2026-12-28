/**
 * Adaptor Halaman Facebook untuk pusat autopost (pemilik, 28 Des 2026: aplikasi Meta „aisign“ dengan kasus penggunaan Halaman).
 *
 *   sambungan  tiga jalan, semuanya menghasilkan daftar Halaman yang sama di R2 private/oauth/facebook.json:
 *              1. tombol Sambungkan Facebook (FACEBOOK_APP_ID + FACEBOOK_APP_SECRET): pemilik memilih Halamannya sendiri;
 *              2. secret FACEBOOK_PAGE_ACCESS_TOKEN (token Halaman, atau token pengguna/System User yang punya Halaman);
 *              3. token System User yang sama dengan Instagram (INSTAGRAM_ACCESS_TOKEN) bila izin Halamannya ikut dicentang.
 *   Halaman    dipilih sendiri: pilihan di portal (`org`), `fb` di bisnis.js (wajib, mis. Media Bahari → media.bahari), Halaman yang
 *              namanya menyebut situs itu, atau acak di antara Halaman yang tidak dikhususkan untuk situs lain
 *   posting    dengan gambar → foto di Halaman; tanpa gambar, atau `bentuk: 'tautan'` (berita) → posting dengan kartu tautan
 */
import { aplikasi, baca, tulis, isi, sha256, cocokNama, undi, Galat, susun } from './kunci.js';
import { BISNIS } from './bisnis.js';
import { jawaban as jwb, periksaSigned, GRAPH_FB } from './meta.js';

const SIMPAN = 'private/oauth/facebook.json';
const CEK_MS = 6 * 3_600_000;
export const IZIN = 'pages_show_list,pages_read_engagement,pages_manage_posts';
const jawaban = (r, tahap, pasti) => jwb('Facebook', r, tahap, pasti);

/** Halaman yang bisa diposting dengan sebuah token: [{ id, nama, token }]. */
export async function daftarHalaman(at, f = fetch, ujung = '') {
  const j = await f(`${GRAPH_FB}/me/accounts?${new URLSearchParams({ fields: 'id,name,access_token', limit: '100', access_token: at })}`).then((r) => r.json()).catch(() => ({}));
  if (j.data?.length) return j.data.filter((x) => x.access_token).map((x) => ({ id: String(x.id), nama: String(x.name ?? ''), token: x.access_token }));
  if (!ujung) return [];
  // bukan token pengguna: token itu sendiri milik sebuah Halaman (punya kolom `category`)
  const me = await f(`${GRAPH_FB}/me?${new URLSearchParams({ fields: 'id,name,category', access_token: at })}`).then((r) => r.json()).catch(() => ({}));
  return me.id && me.category ? [{ id: String(me.id), nama: String(me.name ?? ''), token: at }] : [];
}

/** Halaman untuk situs ini. */
export function halamanSitus(b, kc, daftar = []) {
  const id = String(kc?.org || b?.fb || '');
  if (id) return daftar.find((x) => x.id === id) ?? null;
  const khusus = new Set(BISNIS.map((x) => x.fb).filter(Boolean));
  const bebas = daftar.filter((x) => !khusus.has(x.id));
  return cocokNama(b, bebas) ?? bebas[undi(b.id, bebas.length || 1)] ?? null;
}

export async function keadaan(env, b, kc) {
  const [c, app] = [await baca(env.STORE, SIMPAN), await aplikasi(env, 'facebook', b)];
  const daftar = c?.halaman ?? [];
  const h = halamanSitus(b, kc, daftar);
  return { aplikasi: Boolean(app.id && app.secret) || Boolean(daftar.length), oauth: Boolean(app.id && app.secret), tersambung: Boolean(h), expires_at: null, perbarui: true, akun: h?.nama ?? '', pilihan: daftar.map(({ id, nama }) => ({ id, nama })), catatan: '' };
}
export async function masalah(env, b, kc) {
  const c = await baca(env.STORE, SIMPAN);
  if (!c?.halaman?.length) return 'Tekan Sambungkan Facebook.';
  return halamanSitus(b, kc, c.halaman) ? null : `Halaman ${b.fb ? b.nama : 'untuk promosi'} belum ikut disambungkan.`;
}

/** Setiap cron: daftar Halaman dibaca ulang paling sering 6 jam sekali, atau segera bila secret-nya berganti. */
export async function rawatToken(env, _b, f = fetch, now = Date.now()) {
  const c = (await baca(env.STORE, SIMPAN)) ?? {};
  const secret = [isi(env.FACEBOOK_PAGE_ACCESS_TOKEN), isi(env.INSTAGRAM_ACCESS_TOKEN)].filter((t) => t && !t.startsWith('IG'));
  if (!secret.length && !c.token_pengguna) return 'tidak_tersambung';
  const asal = await sha256(secret.join('|'));
  if (c.asal === asal && now - Date.parse(c.cek || 0) < CEK_MS) return c.halaman?.length ? 'ok' : 'tidak_tersambung';
  const semua = new Map((c.halaman ?? []).filter((x) => x.lewat === 'tombol').map((x) => [x.id, x]));
  if (c.token_pengguna) for (const x of await daftarHalaman(c.token_pengguna, f)) semua.set(x.id, { ...x, lewat: 'tombol' });
  for (const [i, t] of secret.entries()) for (const x of await daftarHalaman(t, f, i === 0 && t === isi(env.FACEBOOK_PAGE_ACCESS_TOKEN) ? 'halaman' : '')) if (!semua.has(x.id)) semua.set(x.id, { ...x, lewat: 'secret' });
  await tulis(env.STORE, SIMPAN, { ...c, halaman: [...semua.values()], asal, cek: new Date(now).toISOString() });
  return semua.size ? 'ok' : 'tidak_tersambung';
}

/** Kode dari tombol Sambungkan Facebook → token pengguna 60 hari → token Halaman yang dipilih pemilik. */
export async function simpanSambungan(env, b, tok, f = fetch, now = Date.now()) {
  const app = await aplikasi(env, 'facebook', b);
  const j = await jawaban(await f(`${GRAPH_FB}/oauth/access_token?${new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: app.id, client_secret: app.secret, fb_exchange_token: tok.access_token })}`), 'token panjang');
  const halaman = (await daftarHalaman(j.access_token, f)).map((x) => ({ ...x, lewat: 'tombol' }));
  if (!halaman.length) throw new Galat('Tidak ada Halaman yang dipilih. Ulangi dan centang Halamannya.');
  const c = (await baca(env.STORE, SIMPAN)) ?? {};
  const semua = new Map([...(c.halaman ?? []), ...halaman].map((x) => [x.id, x]));
  await tulis(env.STORE, SIMPAN, { ...c, token_pengguna: j.access_token, halaman: [...semua.values()], cek: new Date(now).toISOString() });
  return halaman.map(({ id, nama }) => ({ id, nama }));
}

/** Kirim satu konten ke Halaman. Teks paling panjang 5.000 karakter (aisign membatasi), tagar paling banyak 5. */
export async function kirim(env, b, kc, item, f = fetch) {
  const h = halamanSitus(b, kc, (await baca(env.STORE, SIMPAN))?.halaman);
  if (!h) throw new Galat('Halaman Facebook untuk situs ini belum disambungkan.');
  const gambar = item.bentuk !== 'tautan' && /^https:\/\//.test(item.gambar || '');
  const body = gambar
    ? new URLSearchParams({ url: item.gambar, caption: susun(item, 5000, 5), access_token: h.token })
    : new URLSearchParams({ message: susun({ ...item, tautan: '' }, 5000, 5), ...(item.tautan ? { link: item.tautan } : {}), access_token: h.token });
  let r;
  try { r = await f(`${GRAPH_FB}/${h.id}/${gambar ? 'photos' : 'feed'}`, { method: 'POST', body }); } catch {
    throw new Galat('Facebook tidak menjawab saat memposting — periksa Halamannya sebelum memposting lagi.', false);
  }
  const j = await jawaban(r, 'terbit', false);
  const pid = String(j.post_id || j.id);
  return { urn: pid, url: `https://www.facebook.com/${pid}` };
}

export async function periksaPermintaan(env, signed) { return periksaSigned((await aplikasi(env, 'facebook', { id: '', kode: '' })).secret, signed); }
export async function cabut(env) { await env.STORE.delete(SIMPAN); }
