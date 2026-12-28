/**
 * Adaptor Threads untuk pusat autopost (pemilik, 28 Des 2026: „central kan semuanya skrg melalui aisign“).
 *
 *   aplikasi   secret THREADS_APP_ID + THREADS_APP_SECRET (satu aplikasi Meta untuk semua situs)
 *   sambungan  private/oauth/threads/<bisnis>.json (izin threads_basic + threads_content_publish); lihat sambungan() di kunci.js
 *   token      pendek (1 jam) langsung ditukar menjadi panjang (60 hari), lalu diperbarui otomatis 10 hari sebelum habis
 *   pencabutan Meta memanggil /oauth/threads/uninstall atau /oauth/threads/hapus: signed_request diperiksa, token akun itu dihapus
 */
import { aplikasi, bacaToken, tulisToken, sambungan, baca, tulis, jalurToken, Galat, susun, tidur } from './kunci.js';
import { jawaban as jwb, periksaSigned, tungguSiap } from './meta.js';

const GRAPH = 'https://graph.threads.com';
export const PERBARUI_SEBELUM_MS = 10 * 86_400_000;
const jawaban = (r, tahap, pasti) => jwb('Threads', r, tahap, pasti);

export async function keadaan(env, b) {
  const [tok, app] = [await sambungan(env, 'threads', b), await aplikasi(env, 'threads', b)];
  return { dari: tok?.dari ?? '', aplikasi: Boolean(app.id && app.secret), tersambung: Boolean(tok?.access_token), expires_at: tok?.expires_at ?? null, perbarui: tok?.jenis === 'panjang', akun: tok?.akun ?? '' };
}
export async function masalah(env, b, _kc, now = Date.now()) {
  const [tok, app] = [await sambungan(env, 'threads', b), await aplikasi(env, 'threads', b)];
  if (!app.id || !app.secret) return 'Secret THREADS_APP_ID dan THREADS_APP_SECRET belum ada.';
  if (!tok?.access_token) return 'Tekan Sambungkan Threads.';
  if (tok.expires_at && tok.expires_at <= now) return 'Sambungan Threads sudah habis — sambungkan lagi.';
  return null;
}

/** Token pendek dari OAuth → token panjang 60 hari, dengan nama akunnya. */
export async function lengkapi(env, b, tok, f = fetch, now = Date.now()) {
  const { secret } = await aplikasi(env, 'threads', b);
  const j = await jawaban(await f(`${GRAPH}/access_token?${new URLSearchParams({ grant_type: 'th_exchange_token', client_secret: secret, access_token: tok.access_token })}`), 'token panjang');
  const me = await f(`${GRAPH}/v1.0/me?${new URLSearchParams({ fields: 'username', access_token: j.access_token })}`).then((r) => r.json()).catch(() => ({}));
  return { ...tok, access_token: j.access_token, jenis: 'panjang', akun: me.username ? `@${me.username}` : (tok.akun ?? ''), expires_at: now + Number(j.expires_in || 5_184_000) * 1000, at: new Date(now).toISOString() };
}
/** Setiap cron: token pendek yang belum sempat ditukar ditukar lagi; token panjang diperbarui 10 hari sebelum habis. */
export async function rawatToken(env, b, f = fetch, now = Date.now()) {
  const tok = await bacaToken(env, 'threads', b);
  if (!tok?.access_token) return 'tidak_tersambung';
  if (tok.expires_at && tok.expires_at <= now) return 'perlu_sambung_ulang';
  try {
    if (tok.jenis !== 'panjang') { await tulisToken(env, 'threads', b, await lengkapi(env, b, tok, f, now)); return 'ditukar'; }
    if (tok.expires_at - now > PERBARUI_SEBELUM_MS || now - Date.parse(tok.at || 0) < 86_400_000) return 'ok';
    const j = await jawaban(await f(`${GRAPH}/refresh_access_token?${new URLSearchParams({ grant_type: 'th_refresh_token', access_token: tok.access_token })}`), 'perbarui token');
    await tulisToken(env, 'threads', b, { ...tok, access_token: j.access_token, expires_at: now + Number(j.expires_in || 5_184_000) * 1000, at: new Date(now).toISOString() });
    return 'diperbarui';
  } catch { return 'gagal_diperbarui'; }
}

/** Teks Threads: paling panjang 500 karakter dan satu tagar; tautan dan tagar selalu utuh. */
export const susunTeks = (item) => susun(item, 500, 1);

/** Kirim satu konten: buat wadah, tunggu sampai siap, terbitkan. */
export async function kirim(env, b, _kc, item, f = fetch, tunggu = tidur) {
  const { access_token } = await sambungan(env, 'threads', b);
  const gambar = /^https:\/\//.test(item.gambar || '');
  const isi = new URLSearchParams({ media_type: gambar ? 'IMAGE' : 'TEXT', text: susunTeks(item), access_token, ...(gambar ? { image_url: item.gambar, ...(item.alt ? { alt_text: String(item.alt).slice(0, 1000) } : {}) } : {}) });
  const wadah = await jawaban(await f(`${GRAPH}/v1.0/me/threads`, { method: 'POST', body: isi }), 'wadah');
  await tungguSiap(async () => {
    const s = await jawaban(await f(`${GRAPH}/v1.0/${wadah.id}?${new URLSearchParams({ fields: 'status,error_message', access_token })}`), 'status');
    if (s.status === 'ERROR' || s.status === 'EXPIRED') throw new Galat(`Threads menolak media: ${String(s.error_message || s.status).slice(0, 200)}`);
    return s.status === 'FINISHED';
  }, tunggu);
  let r;
  try { r = await f(`${GRAPH}/v1.0/me/threads_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: wadah.id, access_token }) }); } catch {
    throw new Galat('Threads tidak menjawab saat menerbitkan — periksa akunnya sebelum memposting lagi.', false);
  }
  const { id } = await jawaban(r, 'terbit', false);
  const l = await f(`${GRAPH}/v1.0/${id}?${new URLSearchParams({ fields: 'permalink', access_token })}`).then((x) => x.json()).catch(() => ({}));
  return { urn: String(id), url: l.permalink ?? '' };
}

/* ── pencabutan izin dan permintaan hapus data dari Meta ── */
export async function periksaPermintaan(env, signed) { return periksaSigned((await aplikasi(env, 'threads', { id: '', kode: '' })).secret, signed); }

/** Hapus sambungan milik akun yang meminta (akun tanpa ID tercatat ikut dihapus), di semua situs, untuk satu platform Meta. */
export async function cabutAkun(env, platform, userId) {
  const l = await env.STORE.list({ prefix: `private/oauth/${platform}/` });
  for (const { key } of l.objects) {
    const t = await baca(env.STORE, key);
    if (!t?.user_id || !userId || String(t.user_id) === String(userId)) await env.STORE.delete(key);
  }
}
/** Catat satu penghapusan data dan kembalikan kode konfirmasinya (dipakai juga oleh Instagram dan Facebook). */
export async function catatHapus(env, now = Date.now()) {
  const kode = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await tulis(env.STORE, `aisign/threads-hapus/${kode}.json`, { at: new Date(now).toISOString() });
  return kode;
}
export const catatanHapus = (env, kode) => (/^[0-9a-f]{16}$/.test(kode) ? baca(env.STORE, `aisign/threads-hapus/${kode}.json`) : null);
export { jalurToken };
