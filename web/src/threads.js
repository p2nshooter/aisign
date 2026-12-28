/**
 * Adaptor Threads untuk pusat autopost (pemilik, 28 Des 2026: „central kan semuanya skrg melalui aisign“; mesin lamanya di repo axto).
 *
 *   aplikasi   private/social-credentials.json → threads.app_id / threads.app_secret (diisi dari portal, tidak pernah kembali ke browser)
 *   sambungan  private/oauth/threads.json (izin threads_basic + threads_content_publish untuk akun Threads pemilik sendiri)
 *   token      pendek (1 jam) langsung ditukar menjadi panjang (60 hari), lalu diperbarui otomatis 10 hari sebelum habis
 *   pencabutan Meta memanggil /oauth/threads/uninstall atau /oauth/threads/hapus: signed_request diperiksa, token dihapus
 */
const GRAPH = 'https://graph.threads.com';
const TOKEN = 'private/oauth/threads.json';
const KRED = 'private/social-credentials.json';
export const PERBARUI_SEBELUM_MS = 10 * 86_400_000;

async function baca(B, key) { const o = await B.get(key); if (!o) return null; try { return JSON.parse(await o.text()); } catch { return null; } }
const tulis = (B, key, v) => B.put(key, JSON.stringify(v), { httpMetadata: { contentType: 'application/json' } });
const tidur = (ms) => new Promise((r) => setTimeout(r, ms));

export class GalatThreads extends Error { constructor(pesan, pasti = true) { super(pesan); this.pasti = pasti; } }
async function jawaban(r, tahap, pasti = true) {
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new GalatThreads(`Threads menolak (${tahap}): ${String(j.error?.error_user_msg || j.error?.message || `HTTP ${r.status}`).slice(0, 200)}`, pasti || r.status < 500);
  return j;
}

async function aplikasi(env) { const k = await baca(env.STORE, KRED); return { id: String(env.THREADS_APP_ID ?? '').trim() || (k?.threads?.app_id ?? ''), secret: String(env.THREADS_APP_SECRET ?? '').trim() || (k?.threads?.app_secret ?? '') }; }
/** Simpan ID dan secret aplikasi Threads (digabung; kunci platform lain tidak disentuh). */
export async function simpanAplikasi(env, { id, rahasia }) {
  const app_id = String(id ?? '').replace(/\D/g, '').slice(0, 30);
  const app_secret = String(rahasia ?? '').trim().slice(0, 300);
  if (app_id.length < 6 || !/^[\w-]{16,}$/.test(app_secret)) throw new Error('input');
  const k = (await baca(env.STORE, KRED)) ?? {};
  await tulis(env.STORE, KRED, { ...k, threads: { ...(k.threads ?? {}), app_id, app_secret } });
}

export async function keadaan(env) {
  const [tok, app] = [await baca(env.STORE, TOKEN), await aplikasi(env)];
  return { aplikasi: Boolean(app.id && app.secret), tersambung: Boolean(tok?.access_token), expires_at: tok?.expires_at ?? null, perbarui: tok?.jenis === 'panjang' };
}
export async function masalah(env, _kanalCfg, now = Date.now()) {
  const [tok, app] = [await baca(env.STORE, TOKEN), await aplikasi(env)];
  if (!app.id || !app.secret) return 'Isi ID dan secret aplikasi Threads.';
  if (!tok?.access_token) return 'Sambungkan Threads dulu.';
  if (tok.expires_at && tok.expires_at <= now) return 'Sambungan Threads sudah habis — sambungkan lagi.';
  return null;
}

/** Token pendek dari OAuth → token panjang 60 hari. */
export async function tukarPanjang(env, tok, f = fetch, now = Date.now()) {
  const { secret } = await aplikasi(env);
  const j = await jawaban(await f(`${GRAPH}/access_token?${new URLSearchParams({ grant_type: 'th_exchange_token', client_secret: secret, access_token: tok.access_token })}`), 'token panjang');
  return { ...tok, access_token: j.access_token, jenis: 'panjang', expires_at: now + Number(j.expires_in || 5_184_000) * 1000, at: new Date(now).toISOString() };
}
/** Setiap cron: token pendek yang belum sempat ditukar ditukar lagi; token panjang diperbarui 10 hari sebelum habis. */
export async function rawatToken(env, f = fetch, now = Date.now()) {
  const tok = await baca(env.STORE, TOKEN);
  if (!tok?.access_token) return 'tidak_tersambung';
  if (tok.expires_at && tok.expires_at <= now) return 'perlu_sambung_ulang';
  try {
    if (tok.jenis !== 'panjang') { await tulis(env.STORE, TOKEN, await tukarPanjang(env, tok, f, now)); return 'ditukar'; }
    if (tok.expires_at - now > PERBARUI_SEBELUM_MS || now - Date.parse(tok.at || 0) < 86_400_000) return 'ok';
    const j = await jawaban(await f(`${GRAPH}/refresh_access_token?${new URLSearchParams({ grant_type: 'th_refresh_token', access_token: tok.access_token })}`), 'perbarui token');
    await tulis(env.STORE, TOKEN, { ...tok, access_token: j.access_token, expires_at: now + Number(j.expires_in || 5_184_000) * 1000, at: new Date(now).toISOString() });
    return 'diperbarui';
  } catch { return 'gagal_diperbarui'; }
}

/** Teks Threads: paling panjang 500 karakter dan satu tagar; tautan dan tagar selalu utuh, kalimatnya yang dipotong. */
export function susunTeks({ teks = '', tautan = '', tagar = [] }) {
  const tag = String(tagar[0] ?? '').replace(/^#/, '').replace(/[^\p{L}\p{N}_]/gu, '');
  const ekor = [tautan, tag && `#${tag}`].filter(Boolean).join('\n\n');
  const ruang = 500 - (ekor ? [...ekor].length + 2 : 0);
  const isi = [...String(teks).trim()];
  const badan = isi.length > ruang ? `${isi.slice(0, Math.max(0, ruang - 1)).join('').replace(/\s+\S*$/, '')}…` : isi.join('');
  return [badan, ekor].filter(Boolean).join('\n\n');
}

/** Kirim satu konten: buat wadah, tunggu sampai siap, terbitkan. */
export async function kirim(env, _kanalCfg, item, f = fetch, tunggu = tidur) {
  const { access_token } = await baca(env.STORE, TOKEN);
  const gambar = /^https:\/\//.test(item.gambar || '');
  const isi = new URLSearchParams({ media_type: gambar ? 'IMAGE' : 'TEXT', text: susunTeks(item), access_token, ...(gambar ? { image_url: item.gambar, ...(item.alt ? { alt_text: String(item.alt).slice(0, 1000) } : {}) } : {}) });
  const wadah = await jawaban(await f(`${GRAPH}/v1.0/me/threads`, { method: 'POST', body: isi }), 'wadah');
  for (let i = 0; i < 8; i += 1) {
    await tunggu(5000);
    const s = await jawaban(await f(`${GRAPH}/v1.0/${wadah.id}?${new URLSearchParams({ fields: 'status,error_message', access_token })}`), 'status');
    if (s.status === 'FINISHED') break;
    if (s.status === 'ERROR' || s.status === 'EXPIRED') throw new GalatThreads(`Threads menolak media: ${String(s.error_message || s.status).slice(0, 200)}`);
  }
  let r;
  try { r = await f(`${GRAPH}/v1.0/me/threads_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: wadah.id, access_token }) }); } catch {
    throw new GalatThreads('Threads tidak menjawab saat menerbitkan — periksa akunnya sebelum memposting lagi.', false);
  }
  const { id } = await jawaban(r, 'terbit', false);
  const l = await f(`${GRAPH}/v1.0/${id}?${new URLSearchParams({ fields: 'permalink', access_token })}`).then((x) => x.json()).catch(() => ({}));
  return { urn: String(id), url: l.permalink ?? '' };
}

/* ── pencabutan izin dan permintaan hapus data dari Meta ── */
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** signed_request = tanda tangan.muatan (HMAC-SHA256 muatan dengan secret aplikasi). Mengembalikan muatan yang sah atau null. */
export async function periksaPermintaan(env, signed) {
  const [sig, muatan] = String(signed ?? '').split('.');
  const { secret } = await aplikasi(env);
  if (!sig || !muatan || !secret) return null;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  if (b64url(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(muatan))) !== sig.replace(/=+$/, '')) return null;
  try { return JSON.parse(atob(muatan.replace(/-/g, '+').replace(/_/g, '/'))); } catch { return null; }
}
/** Hapus sambungan Threads (satu-satunya data akun yang disimpan) dan catat kode konfirmasinya. */
export async function cabut(env, now = Date.now()) {
  await env.STORE.delete(TOKEN);
  return catatHapus(env, now);
}
/** Catat satu penghapusan data dan kembalikan kode konfirmasinya (dipakai juga oleh Instagram dan Facebook). */
export async function catatHapus(env, now = Date.now()) {
  const kode = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await tulis(env.STORE, `aisign/threads-hapus/${kode}.json`, { at: new Date(now).toISOString() });
  return kode;
}
export const catatanHapus = (env, kode) => (/^[0-9a-f]{16}$/.test(kode) ? baca(env.STORE, `aisign/threads-hapus/${kode}.json`) : null);
