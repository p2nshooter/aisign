/**
 * Bagian bersama Meta (Threads, Instagram, Halaman Facebook) — pemilik, 28 Des 2026: aplikasi Meta „aisign“.
 * Kunci aplikasinya: kunci.js. Di sini hanya jawaban Graph API dan pemeriksaan permintaan yang ditandatangani Meta.
 */
import { Galat } from './kunci.js';

export const GRAPH_FB = 'https://graph.facebook.com/v26.0';

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** signed_request Meta = tanda tangan.muatan (HMAC-SHA256 muatan dengan secret aplikasi). Mengembalikan muatan yang sah atau null. */
export async function periksaSigned(secret, signed) {
  const [sig, muatan] = String(signed ?? '').split('.');
  if (!sig || !muatan || !secret) return null;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  if (b64url(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(muatan))) !== sig.replace(/=+$/, '')) return null;
  try { return JSON.parse(atob(muatan.replace(/-/g, '+').replace(/_/g, '/'))); } catch { return null; }
}

/** Jawaban Graph API sebagai JSON; galatnya menjadi kalimat yang bisa dibaca pemilik. */
export async function jawaban(nama, r, tahap, pasti = true) {
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Galat(`${nama} menolak (${tahap}): ${String(j.error?.error_user_msg || j.error?.message || `HTTP ${r.status}`).slice(0, 200)}`, pasti || r.status < 500);
  return j;
}

/** Tunggu wadah media siap (Threads dan Instagram memakai alur yang sama: buat wadah → tunggu → terbitkan). */
export async function tungguSiap(periksa, tunggu, kali = 10) {
  for (let i = 0; i < kali; i += 1) {
    await tunggu(i ? 5000 : 3000);
    if (await periksa()) return;
  }
}
