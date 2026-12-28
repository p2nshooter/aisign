/**
 * Kunci Meta (Threads, Instagram, Halaman Facebook) — pemilik, 28 Des 2026: aplikasi Meta „aisign“.
 *
 * Kunci dibaca lebih dulu dari secret Worker yang dipasang workflow deploy dari secret GitHub Actions repository aisign
 * (nama persisnya di bawah), lalu dari R2 privat (`private/social-credentials.json`) bila secret itu kosong. Nilainya tidak pernah
 * dikirim ke browser, ditulis ke log, atau disimpan di repo.
 */
export const SECRET_META = {
  threads: ['THREADS_APP_ID', 'THREADS_APP_SECRET'],
  instagram: ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET', 'INSTAGRAM_ACCESS_TOKEN', 'INSTAGRAM_USER_ID'],
  facebook: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET', 'FACEBOOK_PAGE_ID', 'FACEBOOK_PAGE_ACCESS_TOKEN'],
};

export const isi = (v) => String(v ?? '').trim();
export async function baca(B, key) { const o = await B.get(key); if (!o) return null; try { return JSON.parse(await o.text()); } catch { return null; } }
export const tulis = (B, key, v) => B.put(key, JSON.stringify(v), { httpMetadata: { contentType: 'application/json' } });
export async function kredensial(env) { return (await baca(env.STORE, 'private/social-credentials.json')) ?? {}; }

export async function sha256(teks) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(teks));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** signed_request Meta = tanda tangan.muatan (HMAC-SHA256 muatan dengan secret aplikasi). Mengembalikan muatan yang sah atau null. */
export async function periksaSigned(secret, signed) {
  const [sig, muatan] = String(signed ?? '').split('.');
  if (!sig || !muatan || !secret) return null;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  if (b64url(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(muatan))) !== sig.replace(/=+$/, '')) return null;
  try { return JSON.parse(atob(muatan.replace(/-/g, '+').replace(/_/g, '/'))); } catch { return null; }
}

/** Galat dari Graph API Meta; `pasti` = posting pasti tidak terbit (aman dicoba lagi nanti). */
export class GalatMeta extends Error { constructor(pesan, pasti = true) { super(pesan); this.pasti = pasti; } }
export async function jawaban(nama, r, tahap, pasti = true) {
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new GalatMeta(`${nama} menolak (${tahap}): ${String(j.error?.error_user_msg || j.error?.message || `HTTP ${r.status}`).slice(0, 200)}`, pasti || r.status < 500);
  return j;
}
export const tidur = (ms) => new Promise((r) => setTimeout(r, ms));

/** Teks dengan batas karakter; tautan dan tagar selalu utuh, kalimatnya yang dipotong. */
export function susun({ teks = '', tautan = '', tagar = [] }, batas, maksTagar) {
  const tags = (tagar ?? []).map((t) => String(t).replace(/^#/, '').replace(/[^\p{L}\p{N}_]/gu, '')).filter(Boolean).slice(0, maksTagar).map((t) => `#${t}`);
  const ekor = [tautan, tags.join(' ')].filter(Boolean).join('\n\n');
  const ruang = batas - (ekor ? [...ekor].length + 2 : 0);
  const badan = [...String(teks).trim()];
  const potong = badan.length > ruang ? `${badan.slice(0, Math.max(0, ruang - 1)).join('').replace(/\s+\S*$/, '')}…` : badan.join('');
  return [potong, ekor].filter(Boolean).join('\n\n');
}
