/**
 * Adaptor Pinterest untuk pusat autopost (pemilik, 28 Des 2026: „central kan semuanya skrg melalui aisign“; mesin lamanya di repo axto).
 *
 *   aplikasi   private/social-credentials.json → pinterest.app_id / pinterest.app_secret (diisi dari portal, tidak pernah kembali ke browser)
 *   sambungan  private/oauth/pinterest.json (alamat kembali terdaftar: https://xaa.es/pinterest/callback → diteruskan ke sini)
 *   token      30 hari, refresh token 60 hari yang ikut diperpanjang; diperbarui otomatis 10 hari sebelum habis
 *   papan      ID papan dari pengaturan kanal; bila kosong papan pertama akun, bila belum ada papan dibuat satu
 *
 * Selama aplikasi Pinterest masih „Trial access“, pin yang dibuat lewat API hanya terlihat oleh pemiliknya sendiri (aturan Pinterest).
 */
const API = 'https://api.pinterest.com/v5';
const TOKEN = 'private/oauth/pinterest.json';
const KRED = 'private/social-credentials.json';
export const PERBARUI_SEBELUM_MS = 10 * 86_400_000;

async function baca(B, key) { const o = await B.get(key); if (!o) return null; try { return JSON.parse(await o.text()); } catch { return null; } }
const tulis = (B, key, v) => B.put(key, JSON.stringify(v), { httpMetadata: { contentType: 'application/json' } });

export class GalatPinterest extends Error { constructor(pesan, pasti = true) { super(pesan); this.pasti = pasti; } }
async function jawaban(r, tahap) {
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new GalatPinterest(`Pinterest menolak (${tahap}): ${String(j.message || `HTTP ${r.status}`).slice(0, 200)}`, r.status < 500);
  return j;
}

async function aplikasi(env) { const k = await baca(env.STORE, KRED); return { id: k?.pinterest?.app_id ?? '', secret: k?.pinterest?.app_secret ?? '' }; }
/** Simpan ID dan secret aplikasi Pinterest (digabung; kunci platform lain tidak disentuh). */
export async function simpanAplikasi(env, { id, rahasia }) {
  const app_id = String(id ?? '').replace(/\D/g, '').slice(0, 30);
  const app_secret = String(rahasia ?? '').trim().slice(0, 300);
  if (app_id.length < 5 || !/^[\w-]{16,}$/.test(app_secret)) throw new Error('input');
  const k = (await baca(env.STORE, KRED)) ?? {};
  await tulis(env.STORE, KRED, { ...k, pinterest: { ...(k.pinterest ?? {}), app_id, app_secret } });
}

export async function keadaan(env) {
  const [tok, app] = [await baca(env.STORE, TOKEN), await aplikasi(env)];
  return { aplikasi: Boolean(app.id && app.secret), tersambung: Boolean(tok?.access_token), expires_at: tok?.expires_at ?? null, perbarui: Boolean(tok?.refresh_token) };
}
export async function masalah(env, _kanalCfg, now = Date.now()) {
  const [tok, app] = [await baca(env.STORE, TOKEN), await aplikasi(env)];
  if (!app.id || !app.secret) return 'Isi ID dan secret aplikasi Pinterest.';
  if (!tok?.access_token) return 'Sambungkan Pinterest dulu.';
  if (tok.expires_at && tok.expires_at <= now) return 'Sambungan Pinterest sudah habis — sambungkan lagi.';
  return null;
}
/** Setiap cron: perbarui token 10 hari sebelum habis. */
export async function rawatToken(env, f = fetch, now = Date.now()) {
  const tok = await baca(env.STORE, TOKEN);
  if (!tok?.access_token || !tok.expires_at) return 'tidak_tersambung';
  if (tok.expires_at - now > PERBARUI_SEBELUM_MS) return 'ok';
  if (!tok.refresh_token) return 'perlu_sambung_ulang';
  const app = await aplikasi(env);
  const r = await f(`${API}/oauth/token`, { method: 'POST', headers: { authorization: `Basic ${btoa(`${app.id}:${app.secret}`)}`, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tok.refresh_token }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r?.ok || !j.access_token) return 'gagal_diperbarui';
  await tulis(env.STORE, TOKEN, { ...tok, access_token: j.access_token, refresh_token: j.refresh_token || tok.refresh_token, expires_at: now + Number(j.expires_in || 2_592_000) * 1000, at: new Date(now).toISOString() });
  return 'diperbarui';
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
export async function kirim(env, kanalCfg, item, f = fetch) {
  if (!/^https:\/\//.test(item.gambar || '')) throw new GalatPinterest('Pin membutuhkan gambar.');
  const { access_token } = await baca(env.STORE, TOKEN);
  const headers = { authorization: `Bearer ${access_token}`, 'content-type': 'application/json' };
  let papan = String(kanalCfg?.org || '');
  if (!papan) {
    const b = await jawaban(await f(`${API}/boards?page_size=25`, { headers }), 'papan');
    papan = b.items?.[0]?.id ?? (await jawaban(await f(`${API}/boards`, { method: 'POST', headers, body: JSON.stringify({ name: 'AXTO' }) }), 'papan baru')).id;
  }
  let r;
  try {
    r = await f(`${API}/pins`, { method: 'POST', headers, body: JSON.stringify({ board_id: papan, ...susunPin(item), ...(item.tautan ? { link: String(item.tautan).slice(0, 2048) } : {}), media_source: { source_type: 'image_url', url: item.gambar } }) });
  } catch { throw new GalatPinterest('Pinterest tidak menjawab saat membuat pin — periksa akunnya sebelum memposting lagi.', false); }
  const pin = await jawaban(r, 'pin');
  return { urn: String(pin.id), url: `https://www.pinterest.com/pin/${pin.id}/` };
}
