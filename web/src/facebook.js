/**
 * Adaptor Halaman Facebook untuk pusat autopost (pemilik, 28 Des 2026: aplikasi Meta „aisign“ dengan kasus penggunaan Halaman).
 *
 *   token      secret FACEBOOK_PAGE_ACCESS_TOKEN (token Halaman; token Halaman dari token pengguna jangka panjang tidak kedaluwarsa),
 *              atau R2 social-credentials → facebook.page_token
 *   halaman    secret FACEBOOK_PAGE_ID; bila kosong dibaca dari token Halaman itu sendiri (/me) lalu dicatat di R2
 *   aplikasi   FACEBOOK_APP_ID / FACEBOOK_APP_SECRET hanya untuk memeriksa permintaan pencabutan/penghapusan data dari Meta
 *   posting    dengan gambar → foto di Halaman; tanpa gambar → posting teks (dengan tautan bila ada)
 */
import { baca, tulis, isi, kredensial, jawaban as jwb, GalatMeta, susun, periksaSigned } from './meta.js';

const GRAPH = 'https://graph.facebook.com/v21.0';
const CATAT = 'private/oauth/facebook.json';
const jawaban = (r, tahap, pasti) => jwb('Facebook', r, tahap, pasti);

async function kunci(env) {
  const k = await kredensial(env);
  return {
    token: isi(env.FACEBOOK_PAGE_ACCESS_TOKEN) || isi(k.facebook?.page_token),
    halaman: isi(env.FACEBOOK_PAGE_ID) || isi(k.facebook?.page_id),
    secret: isi(env.FACEBOOK_APP_SECRET) || isi(k.facebook?.app_secret),
  };
}

export async function keadaan(env) {
  const c = await kunci(env);
  const catat = await baca(env.STORE, CATAT);
  return { aplikasi: Boolean(c.token), tersambung: Boolean(c.token), expires_at: null, perbarui: false, halaman: catat?.nama ?? '' };
}
export async function masalah(env) {
  return (await kunci(env)).token ? null : 'Isi secret FACEBOOK_PAGE_ACCESS_TOKEN di repository aisign.';
}
/** Token Halaman tidak perlu diperbarui; nama dan ID Halaman dicatat supaya tampil di portal. */
export async function rawatToken(env, f = fetch) {
  const c = await kunci(env);
  if (!c.token) return 'tidak_tersambung';
  await halaman(env, c, f).catch(() => null);
  return 'ok';
}

async function halaman(env, c, f) {
  const catat = await baca(env.STORE, CATAT);
  if (catat?.id && (!c.halaman || catat.id === c.halaman) && catat.token_ujung === c.token.slice(-6)) return catat.id;
  const me = await jawaban(await f(`${GRAPH}/${c.halaman || 'me'}?${new URLSearchParams({ fields: 'id,name', access_token: c.token })}`), 'halaman');
  await tulis(env.STORE, CATAT, { id: String(me.id), nama: String(me.name ?? ''), token_ujung: c.token.slice(-6), at: new Date().toISOString() });
  return String(me.id);
}

/** Kirim satu konten ke Halaman. Teks paling panjang 5.000 karakter (aisign membatasi), tagar paling banyak 5. */
export async function kirim(env, _kanalCfg, item, f = fetch) {
  const c = await kunci(env);
  const id = await halaman(env, c, f);
  const gambar = /^https:\/\//.test(item.gambar || '');
  const body = gambar
    ? new URLSearchParams({ url: item.gambar, caption: susun(item, 5000, 5), access_token: c.token })
    : new URLSearchParams({ message: susun({ ...item, tautan: '' }, 5000, 5), ...(item.tautan ? { link: item.tautan } : {}), access_token: c.token });
  let r;
  try { r = await f(`${GRAPH}/${id}/${gambar ? 'photos' : 'feed'}`, { method: 'POST', body }); } catch {
    throw new GalatMeta('Facebook tidak menjawab saat memposting — periksa Halamannya sebelum memposting lagi.', false);
  }
  const j = await jawaban(r, 'terbit', false);
  const pid = String(j.post_id || j.id);
  return { urn: pid, url: `https://www.facebook.com/${pid}` };
}

export async function periksaPermintaan(env, signed) { return periksaSigned((await kunci(env)).secret, signed); }
export async function cabut(env) { await env.STORE.delete(CATAT); }
