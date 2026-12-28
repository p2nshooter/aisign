/**
 * Kunci media sosial per situs (pemilik, 28 Des 2026: „LinkedIn jg sudah ada di action github, Pinterest juga sudah ada setiap
 * situsnya yg mau d promosiin. Rapikan dulu di portal admin agar masing2 bisa terlihat“).
 *
 *   aplikasi   secret GitHub Actions repository aisign, dipasang workflow deploy sebagai secret Worker. Nama berakhir dengan kode
 *              situsnya (`kode` di bisnis.js): PINTEREST_APP_ID_RUBIY + PINTEREST_APP_SECRET_RUBIY,
 *              LINKEDIN_CLIENT_ID_AXTO + LINKEDIN_SECRET_ID_AXTO. Aplikasi Meta (Threads, Instagram, Facebook) dipakai bersama;
 *              akunnya tetap terpisah per situs.
 *   cadangan   R2 privat private/social-credentials.json → situs.<bisnis>.<platform> (diisi dari portal)
 *   sambungan  R2 privat private/oauth/<platform>/<bisnis>.json — satu berkas per situs, tidak pernah dipakai situs lain
 *
 * Nilai kunci tidak pernah dikirim ke browser, ditulis ke log, atau disimpan di repository.
 */
const KRED = 'private/social-credentials.json';

export const isi = (v) => String(v ?? '').trim();
export async function baca(B, key) { const o = await B.get(key); if (!o) return null; try { return JSON.parse(await o.text()); } catch { return null; } }
export const tulis = (B, key, v, opsi = {}) => B.put(key, JSON.stringify(v), { httpMetadata: { contentType: 'application/json' }, ...opsi });
export const tidur = (ms) => new Promise((r) => setTimeout(r, ms));

const NAMA = {
  pinterest: (k) => [[`PINTEREST_APP_ID_${k}`], [`PINTEREST_APP_SECRET_${k}`]],
  linkedin: (k) => [[`LINKEDIN_CLIENT_ID_${k}`], [`LINKEDIN_SECRET_ID_${k}`, `LINKEDIN_CLIENT_SECRET_${k}`]],
  threads: () => [['THREADS_APP_ID'], ['THREADS_APP_SECRET']],
  instagram: () => [['INSTAGRAM_APP_ID'], ['INSTAGRAM_APP_SECRET']],
  facebook: () => [['FACEBOOK_APP_ID'], ['FACEBOOK_APP_SECRET']],
};
/** Nama secret GitHub yang dicari untuk platform itu di situs itu (ditampilkan di portal). */
export const namaSecret = (p, b) => (NAMA[p] ? NAMA[p](b.kode).map((n) => n[0]) : []);

/** ID dan secret aplikasi untuk satu platform di satu situs; string kosong bila belum ada. */
export async function aplikasi(env, p, b) {
  const [i, s] = NAMA[p](b.kode).map((nama) => isi(nama.map((n) => env[n]).find((v) => isi(v))));
  if (i && s) return { id: i, secret: s };
  const k = env.KRED ?? (await baca(env.STORE, KRED)) ?? {};
  const r = k.situs?.[b.id]?.[p] ?? {};
  if (r.id && r.secret) return { id: r.id, secret: r.secret };
  const lama = p === 'linkedin' ? k.linkedin?.apps?.[b.kode] : null; // format lama dari guardian-ai
  return { id: isi(lama?.client_id), secret: isi(lama?.client_secret) };
}
/** Bacaan kredensial sekali untuk satu putaran (cron atau ringkasan portal). */
export const siapkan = async (env) => ({ ...env, KRED: (await baca(env.STORE, KRED)) ?? {} });

/** Simpan ID dan secret aplikasi dari portal untuk satu situs (digabung; kunci lain tidak disentuh). */
export async function simpanAplikasi(env, p, b, { id, rahasia } = {}) {
  const app = isi(id).replace(/\s/g, '');
  const secret = isi(rahasia);
  const angka = p !== 'linkedin';
  if ((angka ? !/^\d{6,30}$/.test(app) : !/^[\w-]{8,100}$/.test(app)) || !/^[^\s"']{12,300}$/.test(secret)) throw new Error('input');
  const k = (await baca(env.STORE, KRED)) ?? {};
  const situs = k.situs ?? {};
  await tulis(env.STORE, KRED, { ...k, situs: { ...situs, [b.id]: { ...(situs[b.id] ?? {}), [p]: { id: app, secret } } } });
}

export const jalurToken = (p, bisnisId) => `private/oauth/${p}/${bisnisId}.json`;
export const bacaToken = (env, p, b) => baca(env.STORE, jalurToken(p, b.id));
export const tulisToken = (env, p, b, v) => tulis(env.STORE, jalurToken(p, b.id), v);

/** Galat dari sebuah platform; `pasti` = posting pasti tidak terbit (aman dicoba lagi nanti). */
export class Galat extends Error { constructor(pesan, pasti = true) { super(pesan); this.pasti = pasti; } }

export async function sha256(teks) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(teks));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const bersihTagar = (tagar, maks) => (tagar ?? []).map((t) => String(t).replace(/^#/, '').split(/[^\p{L}\p{N}_]+/u).map((k, i, L) => (L.length > 1 ? k.charAt(0).toUpperCase() + k.slice(1) : k)).join('')).filter(Boolean).slice(0, maks).map((t) => `#${t}`);
/** Teks dengan batas karakter; tautan dan tagar selalu utuh, kalimatnya yang dipotong. */
export function susun({ teks = '', tautan = '', tagar = [] }, batas, maksTagar) {
  const ekor = [tautan, bersihTagar(tagar, maksTagar).join(' ')].filter(Boolean).join('\n\n');
  const ruang = batas - (ekor ? [...ekor].length + 2 : 0);
  const badan = [...String(teks).trim()];
  const potong = badan.length > ruang ? `${badan.slice(0, Math.max(0, ruang - 1)).join('').replace(/\s+\S*$/, '')}…` : badan.join('');
  return [potong, ekor].filter(Boolean).join('\n\n');
}
