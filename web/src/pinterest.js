/**
 * Adaptor Pinterest untuk pusat autopost (pemilik, 28 Des 2026: „Pinterest juga sudah ada setiap situsnya yg mau d promosiin“).
 *
 *   aplikasi   satu aplikasi Pinterest per situs: secret PINTEREST_APP_ID_<KODE> + PINTEREST_APP_SECRET_<KODE> (kunci.js)
 *   sambungan  private/oauth/pinterest/<bisnis>.json, dengan dua jalan:
 *              1. otomatis dari ID + secret (client credentials: atas nama pemilik aplikasi; Pinterest mewajibkan akunnya memakai
 *                 verifikasi dua langkah) — dicoba cron paling sering 30 menit sekali sampai berhasil;
 *              2. tombol Sambungkan (alamat kembali terdaftar: https://xaa.es/pinterest/callback → diteruskan ke sini).
 *   token      30 hari; diperbarui otomatis 10 hari sebelum habis
 *   papan      ID papan dari pengaturan kanal; bila kosong papan bernama `papan` di bisnis.js, dan bila belum ada papan itu dibuat
 *
 * Selama aplikasi Pinterest masih „Trial access“, pin yang dibuat lewat API hanya terlihat oleh pemiliknya sendiri (aturan Pinterest).
 */
import { aplikasi, bacaToken, tulisToken, sambungan, baca, tulis, Galat } from './kunci.js';

const API = 'https://api.pinterest.com/v5';
export const IZIN = 'boards:read,boards:write,pins:read,pins:write,user_accounts:read';
export const PERBARUI_SEBELUM_MS = 10 * 86_400_000;
const COBA_LAGI_MS = 30 * 60_000;
const jalurCoba = (b) => `private/oauth/pinterest-coba/${b.id}.json`;

async function jawaban(r, tahap) {
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Galat(`Pinterest menolak (${tahap}): ${String(j.message || `HTTP ${r.status}`).slice(0, 200)}`, r.status < 500);
  return j;
}
const mintaToken = async (app, body, f) => jawaban(await f(`${API}/oauth/token`, { method: 'POST', headers: { authorization: `Basic ${btoa(`${app.id}:${app.secret}`)}`, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }), 'token');

/** Nama akun dan daftar papan, untuk portal dan pemilihan papan. */
export async function lengkapi(_env, _b, tok, f = fetch) {
  const h = { headers: { authorization: `Bearer ${tok.access_token}` } };
  const [u, p] = await Promise.all([f(`${API}/user_account`, h).then((r) => r.json()).catch(() => ({})), f(`${API}/boards?page_size=50`, h).then((r) => r.json()).catch(() => ({}))]);
  return { ...tok, akun: u.username ? `@${u.username}` : (tok.akun ?? ''), pilihan: Array.isArray(p.items) ? p.items.map((x) => ({ id: String(x.id), nama: String(x.name ?? '').slice(0, 80) })) : (tok.pilihan ?? []) };
}

export async function keadaan(env, b) {
  const [tok, app, coba] = [await sambungan(env, 'pinterest', b), await aplikasi(env, 'pinterest', b), await baca(env.STORE, jalurCoba(b))];
  const tersambung = Boolean(tok?.access_token);
  return { aplikasi: Boolean(app.id && app.secret), tersambung, expires_at: tok?.expires_at ?? null, perbarui: tersambung && (tok.jenis === 'client' || Boolean(tok.refresh_token)), akun: tok?.akun ?? '', pilihan: tok?.pilihan ?? [], dari: tok?.dari ?? '', catatan: tersambung ? '' : (coba?.pesan ?? '') };
}
export async function masalah(env, b, _kc, now = Date.now()) {
  const [tok, app] = [await sambungan(env, 'pinterest', b), await aplikasi(env, 'pinterest', b)];
  if (!tok?.access_token && !(app.id && app.secret)) return 'ID dan secret aplikasi Pinterest belum ada.';
  if (!tok?.access_token) return (await baca(env.STORE, jalurCoba(b)))?.pesan || 'Belum tersambung.';
  if (tok.expires_at && tok.expires_at <= now) return 'Sambungan Pinterest sudah habis — sambungkan lagi.';
  return null;
}

/** Sambungkan sendiri dari ID + secret (client credentials). Gagal → alasannya dicatat untuk portal, dicoba lagi nanti. */
async function sambungSendiri(env, b, app, f, now) {
  const coba = await baca(env.STORE, jalurCoba(b));
  if (coba && now - Date.parse(coba.at) < COBA_LAGI_MS) return 'menunggu';
  try {
    const j = await mintaToken(app, { grant_type: 'client_credentials', scope: IZIN }, f);
    await tulisToken(env, 'pinterest', b, await lengkapi(env, b, { access_token: j.access_token, jenis: 'client', expires_at: now + Number(j.expires_in || 2_592_000) * 1000, at: new Date(now).toISOString() }, f));
    await env.STORE.delete(jalurCoba(b));
    return 'tersambung';
  } catch (e) {
    const pesan = /two-factor/i.test(e.message) ? 'Nyalakan verifikasi dua langkah (2FA) di akun Pinterest ini; sesudah itu aisign tersambung sendiri.' : String(e.message).slice(0, 200);
    await tulis(env.STORE, jalurCoba(b), { at: new Date(now).toISOString(), pesan });
    return 'belum_tersambung';
  }
}
/** Setiap cron: sambungkan sendiri bila kuncinya ada; perbarui token 10 hari sebelum habis. */
export async function rawatToken(env, b, f = fetch, now = Date.now()) {
  const [tok, app] = [await bacaToken(env, 'pinterest', b), await aplikasi(env, 'pinterest', b)];
  if (!app.id || !app.secret) return tok?.access_token ? 'ok' : 'tidak_tersambung';
  if (!tok?.access_token) return sambungSendiri(env, b, app, f, now);
  if (!tok.expires_at || tok.expires_at - now > PERBARUI_SEBELUM_MS) return 'ok';
  if (tok.jenis !== 'client' && !tok.refresh_token) return 'perlu_sambung_ulang';
  try {
    const j = await mintaToken(app, tok.jenis === 'client' ? { grant_type: 'client_credentials', scope: IZIN } : { grant_type: 'refresh_token', refresh_token: tok.refresh_token }, f);
    await tulisToken(env, 'pinterest', b, { ...tok, access_token: j.access_token, refresh_token: j.refresh_token || tok.refresh_token || null, expires_at: now + Number(j.expires_in || 2_592_000) * 1000, at: new Date(now).toISOString() });
    return 'diperbarui';
  } catch { return 'gagal_diperbarui'; }
}

/** Judul (100), keterangan dengan tagar (800), teks alternatif (500) sesuai batas Pinterest. */
export function susunPin({ teks = '', tagar = [], alt = '', judul = '' }) {
  const tag = tagar.map((t) => String(t).replace(/^#/, '').replace(/[^\p{L}\p{N}_]/gu, '')).filter(Boolean).map((t) => `#${t}`).join(' ');
  const isi = String(teks).trim();
  const ruang = 800 - (tag ? tag.length + 2 : 0);
  return {
    title: String(judul || isi.split('\n')[0]).trim().slice(0, 100),
    description: [isi.length > ruang ? `${isi.slice(0, ruang - 1).replace(/\s+\S*$/, '')}…` : isi, tag].filter(Boolean).join('\n\n'),
    alt_text: String(alt || isi.split('\n')[0]).trim().slice(0, 500),
  };
}

/** Kirim satu konten sebagai pin gambar. */
export async function kirim(env, b, kc, item, f = fetch) {
  if (!/^https:\/\//.test(item.gambar || '')) throw new Galat('Pin membutuhkan gambar.');
  const { access_token } = await sambungan(env, 'pinterest', b);
  const headers = { authorization: `Bearer ${access_token}`, 'content-type': 'application/json' };
  let papan = String(kc?.org || '');
  if (!papan) {
    const nama = String(b.papan || b.nama).slice(0, 50);
    const l = await jawaban(await f(`${API}/boards?page_size=100`, { headers }), 'papan');
    papan = l.items?.find((x) => String(x.name).trim().toLowerCase() === nama.toLowerCase())?.id
      ?? (await jawaban(await f(`${API}/boards`, { method: 'POST', headers, body: JSON.stringify({ name: nama }) }), 'papan baru')).id;
  }
  let r;
  try {
    r = await f(`${API}/pins`, { method: 'POST', headers, body: JSON.stringify({ board_id: papan, ...susunPin(item), ...(item.tautan ? { link: String(item.tautan).slice(0, 2048) } : {}), media_source: { source_type: 'image_url', url: item.gambar } }) });
  } catch { throw new Galat('Pinterest tidak menjawab saat membuat pin — periksa akunnya sebelum memposting lagi.', false); }
  const pin = await jawaban(r, 'pin');
  return { urn: String(pin.id), url: `https://www.pinterest.com/pin/${pin.id}/` };
}
