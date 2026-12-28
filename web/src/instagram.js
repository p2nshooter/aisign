/**
 * Adaptor Instagram untuk pusat autopost (pemilik, 28 Des 2026: aplikasi Meta „aisign“).
 *
 *   token      secret INSTAGRAM_ACCESS_TOKEN. Token „System User“ (diawali EAA) tidak kedaluwarsa dan menjangkau setiap akun
 *              Instagram yang ditugaskan kepadanya di Meta Business; token Instagram Login (diawali IG) satu akun, 60 hari,
 *              diperbarui otomatis.
 *   akun       dipilih sendiri: pilihan di portal (`org`), `ig` di bisnis.js, akun yang namanya menyebut situs itu, atau acak
 *              (tetap sama untuk situs yang sama). Daftar akunnya diperbarui cron dan disimpan di R2 private/oauth/instagram.json.
 *   posting    Instagram tidak menerima posting teks saja: setiap konten wajib punya gambar JPEG https.
 *              Batas Meta: 100 posting lewat API per akun per 24 jam (content_publishing_limit).
 */
import { aplikasi, baca, tulis, isi, sha256, cocokNama, undi, Galat, susun, tidur } from './kunci.js';
import { jawaban as jwb, periksaSigned, tungguSiap, GRAPH_FB } from './meta.js';

const GRAPH_IG = 'https://graph.instagram.com/v26.0';
const SIMPAN = 'private/oauth/instagram.json';
const HARI = 86_400_000;
const CEK_AKUN_MS = 6 * 3_600_000;
const jawaban = (r, tahap, pasti) => jwb('Instagram', r, tahap, pasti);
const host = (tok) => (String(tok).startsWith('IG') ? GRAPH_IG : GRAPH_FB);

/** Token yang dipakai: token secret yang baru ditempel menang atas salinan lama; sambungan lewat tombol tidak ditimpa secret yang sama. */
async function token(env, simpan = false, now = Date.now()) {
  const tok = await baca(env.STORE, SIMPAN);
  const e = isi(env.INSTAGRAM_ACCESS_TOKEN);
  if (!e) return tok;
  const asal = await sha256(e);
  if (tok?.access_token && (!tok.asal_secret || tok.asal_secret === asal)) return tok;
  const baru = { access_token: e, asal_secret: asal, expires_at: null, at: new Date(now).toISOString() };
  if (simpan) await tulis(env.STORE, SIMPAN, baru);
  return baru;
}

/** Akun Instagram yang bisa dijangkau token itu: [{ id, nama }]. */
export async function daftarAkun(at, f = fetch) {
  if (at.startsWith('IG')) {
    const me = await jawaban(await f(`${GRAPH_IG}/me?${new URLSearchParams({ fields: 'user_id,username', access_token: at })}`), 'akun');
    return me.user_id ? [{ id: String(me.user_id), nama: `@${me.username ?? ''}` }] : [];
  }
  const ambil = (jalur, q) => f(`${GRAPH_FB}/${jalur}?${new URLSearchParams({ ...q, access_token: at })}`).then((r) => r.json()).catch(() => ({}));
  const [s, h] = await Promise.all([ambil('me', { fields: 'assigned_instagram_accounts{id,username}' }), ambil('me/accounts', { fields: 'instagram_business_account{id,username}', limit: '100' })]);
  const semua = [...(s.assigned_instagram_accounts?.data ?? []), ...(h.data ?? []).map((x) => x.instagram_business_account).filter(Boolean)];
  return [...new Map(semua.map((x) => [String(x.id), { id: String(x.id), nama: `@${x.username ?? ''}` }])).values()];
}
/** Akun situs ini di antara akun yang terjangkau. */
export function akunSitus(b, kc, daftar = []) {
  if (!daftar.length) return null;
  const ig = String(b.ig ?? '').toLowerCase();
  return daftar.find((x) => kc?.org && x.id === String(kc.org)) ?? daftar.find((x) => ig && x.nama.toLowerCase() === ig) ?? cocokNama(b, daftar) ?? daftar[undi(b.id, daftar.length)];
}

export async function keadaan(env, b, kc) {
  const tok = await token(env);
  const pilihan = tok?.akun ?? [];
  const a = akunSitus(b, kc, pilihan);
  return { aplikasi: Boolean(tok?.access_token), tersambung: Boolean(tok?.access_token && a), expires_at: tok?.expires_at ?? null, perbarui: true, akun: a?.nama ?? '', pilihan, catatan: tok?.access_token && !a ? 'Daftar akun sedang dibaca; muat ulang sebentar lagi.' : '' };
}
export async function masalah(env, b, kc, now = Date.now()) {
  const tok = await token(env);
  if (!tok?.access_token) return 'Secret INSTAGRAM_ACCESS_TOKEN belum ada.';
  if (tok.expires_at && tok.expires_at <= now) return 'Token Instagram sudah habis — buat token baru.';
  if (!akunSitus(b, kc, tok.akun)) return 'Daftar akun Instagram sedang dibaca.';
  return null;
}

/** Setiap cron: salin token secret yang baru, baca daftar akunnya, dan perbarui token Instagram Login yang umurnya lewat 30 hari. */
export async function rawatToken(env, _b, f = fetch, now = Date.now()) {
  let tok = await token(env, true, now);
  if (!tok?.access_token) return 'tidak_tersambung';
  if (tok.expires_at && tok.expires_at <= now) return 'perlu_sambung_ulang';
  let hasil = 'ok';
  try {
    if (tok.access_token.startsWith('IG') && now - Date.parse(tok.at || 0) >= 30 * HARI) {
      const j = await jawaban(await f(`https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: tok.access_token })}`), 'perbarui token');
      tok = { ...tok, access_token: j.access_token, expires_at: now + Number(j.expires_in || 5_184_000) * 1000, at: new Date(now).toISOString() };
      await tulis(env.STORE, SIMPAN, tok);
      hasil = 'diperbarui';
    }
    if (!tok.akun?.length || now - Date.parse(tok.cek_akun || 0) >= CEK_AKUN_MS) {
      const akun = await daftarAkun(tok.access_token, f);
      if (akun.length) await tulis(env.STORE, SIMPAN, { ...tok, akun, cek_akun: new Date(now).toISOString() });
    }
  } catch { return 'gagal_diperbarui'; }
  return hasil;
}

/** Token pendek dari tombol Sambungkan Instagram → token panjang 60 hari. */
export async function tukarPanjang(env, b, tok, f = fetch, now = Date.now()) {
  const { secret } = await aplikasi(env, 'instagram', b);
  const j = await jawaban(await f(`https://graph.instagram.com/access_token?${new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: secret, access_token: tok.access_token })}`), 'token panjang');
  const baru = { access_token: j.access_token, user_id: tok.user_id ?? null, expires_at: now + Number(j.expires_in || 5_184_000) * 1000, at: new Date(now).toISOString() };
  return { ...baru, akun: await daftarAkun(baru.access_token, f).catch(() => []), cek_akun: baru.at };
}
export const simpanSambungan = (env, tok) => tulis(env.STORE, SIMPAN, tok);

/** Tautan di keterangan Instagram tidak bisa ditekan: cukup nama situsnya, yang mudah diketik. */
const situs = (u) => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };

/** Kirim satu konten: buat wadah gambar, tunggu siap, terbitkan. Keterangan paling panjang 2.200 karakter dan 30 tagar. */
export async function kirim(env, b, kc, item, f = fetch, tunggu = tidur) {
  if (!/^https:\/\//.test(item.gambar || '')) throw new Galat('Instagram butuh gambar (https) — konten teks saja tidak bisa diposting ke Instagram.');
  const tok = await token(env, true);
  const at = tok.access_token;
  const H = host(at);
  const a = akunSitus(b, kc, tok.akun?.length ? tok.akun : await daftarAkun(at, f));
  if (!a) throw new Galat('Belum ada akun Instagram yang terjangkau token ini.');
  const body = new URLSearchParams({ image_url: item.gambar, caption: susun({ ...item, tautan: situs(item.tautan) }, 2200, 5), access_token: at, ...(item.alt ? { alt_text: String(item.alt).slice(0, 1000) } : {}) });
  const wadah = await jawaban(await f(`${H}/${a.id}/media`, { method: 'POST', body }), 'wadah');
  await tungguSiap(async () => {
    const s = await jawaban(await f(`${H}/${wadah.id}?${new URLSearchParams({ fields: 'status_code,status', access_token: at })}`), 'status');
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Galat(`Instagram menolak gambar: ${String(s.status || s.status_code).slice(0, 200)}`);
    return s.status_code === 'FINISHED';
  }, tunggu);
  let r;
  try { r = await f(`${H}/${a.id}/media_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: wadah.id, access_token: at }) }); } catch {
    throw new Galat('Instagram tidak menjawab saat menerbitkan — periksa akunnya sebelum memposting lagi.', false);
  }
  const { id: pid } = await jawaban(r, 'terbit', false);
  const l = await f(`${H}/${pid}?${new URLSearchParams({ fields: 'permalink', access_token: at })}`).then((x) => x.json()).catch(() => ({}));
  return { urn: String(pid), url: l.permalink ?? '' };
}

/** Pencabutan izin / permintaan hapus data dari Meta: signed_request diperiksa dengan secret aplikasi Instagram, lalu salinan token dihapus. */
export async function periksaPermintaan(env, signed) { return periksaSigned((await aplikasi(env, 'instagram', { id: '', kode: '' })).secret, signed); }
export async function cabut(env) { await env.STORE.delete(SIMPAN); }
