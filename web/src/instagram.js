/**
 * Adaptor Instagram untuk pusat autopost (pemilik, 28 Des 2026: aplikasi Meta „aisign“, akun @flagship_2026 sudah menerima
 * undangan penguji).
 *
 *   aplikasi   secret INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET (atau R2 social-credentials → instagram.app_id / app_secret)
 *   token      secret INSTAGRAM_ACCESS_TOKEN (token dari langkah 2 penyiapan API Instagram), atau sambungan lewat
 *              /oauth/instagram/callback; disalin ke R2 private/oauth/instagram.json supaya bisa diperbarui otomatis
 *   akun       INSTAGRAM_USER_ID bila diisi; bila kosong dicari dari tokennya
 *   posting    Instagram tidak menerima posting teks saja: setiap konten wajib punya gambar https.
 *              Batas Meta: 50 posting lewat API per akun per 24 jam (content_publishing_limit).
 *
 * Token Instagram Login (diawali „IG“) memakai graph.instagram.com dan diperbarui otomatis sebelum 60 harinya habis.
 * Token Facebook Login (akun Instagram yang terhubung ke Halaman) memakai graph.facebook.com.
 */
import { baca, tulis, isi, kredensial, sha256, jawaban as jwb, GalatMeta, tidur, susun, periksaSigned } from './meta.js';

const V = 'v21.0';
const TOKEN = 'private/oauth/instagram.json';
const HARI = 86_400_000;
const jawaban = (r, tahap, pasti) => jwb('Instagram', r, tahap, pasti);
const host = (tok) => (String(tok).startsWith('IG') ? 'https://graph.instagram.com' : 'https://graph.facebook.com');

export async function aplikasi(env) {
  const k = await kredensial(env);
  return { id: isi(env.INSTAGRAM_APP_ID) || isi(k.instagram?.app_id), secret: isi(env.INSTAGRAM_APP_SECRET) || isi(k.instagram?.app_secret) };
}

/** Token yang dipakai: token secret yang baru ditempel menang atas salinan lama; sambungan OAuth menang atas secret yang sama. */
async function token(env, simpan = false, now = Date.now()) {
  const tok = await baca(env.STORE, TOKEN);
  const e = isi(env.INSTAGRAM_ACCESS_TOKEN);
  if (!e) return tok;
  const asal = await sha256(e);
  if (tok?.access_token && (!tok.asal_secret || tok.asal_secret === asal)) return tok;
  const baru = { access_token: e, asal_secret: asal, expires_at: null, at: new Date(now).toISOString() };
  if (simpan) await tulis(env.STORE, TOKEN, baru);
  return baru;
}

export async function keadaan(env) {
  const [tok, app] = [await token(env), await aplikasi(env)];
  return { aplikasi: Boolean(app.id && app.secret) || Boolean(isi(env.INSTAGRAM_ACCESS_TOKEN)), oauth: Boolean(app.id && app.secret), tersambung: Boolean(tok?.access_token), expires_at: tok?.expires_at ?? null, perbarui: String(tok?.access_token ?? '').startsWith('IG'), sumber: tok?.asal_secret ? 'secret' : tok ? 'oauth' : null };
}
export async function masalah(env, _kanalCfg, now = Date.now()) {
  const tok = await token(env);
  if (!tok?.access_token) return 'Isi secret INSTAGRAM_ACCESS_TOKEN di repository aisign, atau sambungkan Instagram.';
  if (tok.expires_at && tok.expires_at <= now) return 'Token Instagram sudah habis — buat token baru atau sambungkan lagi.';
  return null;
}

/** Token pendek dari OAuth Instagram → token panjang 60 hari. */
export async function tukarPanjang(env, tok, f = fetch, now = Date.now()) {
  const { secret } = await aplikasi(env);
  const j = await jawaban(await f(`https://graph.instagram.com/access_token?${new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: secret, access_token: tok.access_token })}`), 'token panjang');
  if (!j.access_token) throw new GalatMeta('Instagram tidak memberi token panjang.');
  return { ...tok, access_token: j.access_token, expires_at: now + Number(j.expires_in || 5_184_000) * 1000, at: new Date(now).toISOString() };
}

/** Setiap cron: salin token secret yang baru ke R2, lalu perbarui token Instagram Login yang umurnya lewat 30 hari. */
export async function rawatToken(env, f = fetch, now = Date.now()) {
  const tok = await token(env, true, now);
  if (!tok?.access_token) return 'tidak_tersambung';
  if (tok.expires_at && tok.expires_at <= now) return 'perlu_sambung_ulang';
  if (!tok.access_token.startsWith('IG') || now - Date.parse(tok.at || 0) < 30 * HARI) return 'ok';
  try {
    const j = await jawaban(await f(`https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: tok.access_token })}`), 'perbarui token');
    if (!j.access_token) return 'gagal_diperbarui';
    await tulis(env.STORE, TOKEN, { ...tok, access_token: j.access_token, expires_at: now + Number(j.expires_in || 5_184_000) * 1000, at: new Date(now).toISOString() });
    return 'diperbarui';
  } catch { return 'gagal_diperbarui'; }
}

/** ID akun Instagram profesional: dari secret, dari catatan, atau ditanyakan ke Meta lalu dicatat. */
async function akun(env, tok, f) {
  if (isi(env.INSTAGRAM_USER_ID)) return isi(env.INSTAGRAM_USER_ID);
  if (tok.ig_id) return tok.ig_id;
  const at = tok.access_token;
  let id = '';
  if (at.startsWith('IG')) {
    id = String((await jawaban(await f(`https://graph.instagram.com/${V}/me?${new URLSearchParams({ fields: 'user_id,username', access_token: at })}`), 'akun')).user_id ?? '');
  } else {
    const me = await f(`https://graph.facebook.com/${V}/me?${new URLSearchParams({ fields: 'instagram_business_account', access_token: at })}`).then((r) => r.json()).catch(() => ({}));
    id = me.instagram_business_account?.id ?? '';
    if (!id) {
      const hal = await jawaban(await f(`https://graph.facebook.com/${V}/me/accounts?${new URLSearchParams({ fields: 'instagram_business_account', access_token: at })}`), 'halaman');
      id = (hal.data ?? []).map((p) => p.instagram_business_account?.id).find(Boolean) ?? '';
    }
  }
  if (!id) throw new GalatMeta('Akun Instagram profesional tidak ditemukan dari token ini — isi secret INSTAGRAM_USER_ID.');
  await tulis(env.STORE, TOKEN, { ...tok, ig_id: id });
  return id;
}

/** Kirim satu konten: buat wadah gambar, tunggu siap, terbitkan. Keterangan paling panjang 2.200 karakter dan 30 tagar. */
export async function kirim(env, _kanalCfg, item, f = fetch, tunggu = tidur) {
  if (!/^https:\/\//.test(item.gambar || '')) throw new GalatMeta('Instagram butuh gambar (https) — konten teks saja tidak bisa diposting ke Instagram.');
  const tok = await token(env, true);
  const at = tok.access_token;
  const H = host(at);
  const id = await akun(env, tok, f);
  const body = new URLSearchParams({ image_url: item.gambar, caption: susun(item, 2200, 30), access_token: at, ...(item.alt ? { alt_text: String(item.alt).slice(0, 1000) } : {}) });
  const wadah = await jawaban(await f(`${H}/${V}/${id}/media`, { method: 'POST', body }), 'wadah');
  for (let i = 0; i < 8; i += 1) {
    await tunggu(5000);
    const s = await jawaban(await f(`${H}/${V}/${wadah.id}?${new URLSearchParams({ fields: 'status_code', access_token: at })}`), 'status');
    if (s.status_code === 'FINISHED') break;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new GalatMeta(`Instagram menolak gambar (${s.status_code}).`);
  }
  let r;
  try { r = await f(`${H}/${V}/${id}/media_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: wadah.id, access_token: at }) }); } catch {
    throw new GalatMeta('Instagram tidak menjawab saat menerbitkan — periksa akunnya sebelum memposting lagi.', false);
  }
  const { id: pid } = await jawaban(r, 'terbit', false);
  const l = await f(`${H}/${V}/${pid}?${new URLSearchParams({ fields: 'permalink', access_token: at })}`).then((x) => x.json()).catch(() => ({}));
  return { urn: String(pid), url: l.permalink ?? '' };
}

/** Pencabutan izin / permintaan hapus data dari Meta: signed_request diperiksa dengan secret aplikasi Instagram, lalu salinan token dihapus. */
export async function periksaPermintaan(env, signed) { return periksaSigned((await aplikasi(env)).secret, signed); }
export async function cabut(env) { await env.STORE.delete(TOKEN); }
