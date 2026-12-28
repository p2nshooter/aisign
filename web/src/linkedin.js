/**
 * Adaptor LinkedIn untuk pusat autopost (dipindah dari guardian-ai, 28 Des 2026).
 *
 *   aplikasi   satu aplikasi LinkedIn per situs: secret LINKEDIN_CLIENT_ID_<KODE> + LINKEDIN_SECRET_ID_<KODE> (kunci.js)
 *   sambungan  private/oauth/linkedin/<bisnis>.json (token dari /oauth/linkedin/mulai; `sub` = profil anggota yang menyambungkan)
 *   penulis    halaman organisasi bila kanal situs itu punya ID halaman (izin w_organization_social), selain itu profil
 *              anggota (w_member_social)
 *   token      diperbarui 7 hari sebelum habis bila LinkedIn memberi refresh token; bila tidak, portal memperingatkan
 */
import { aplikasi, bacaToken, tulisToken, sambungan } from './kunci.js';

export const PERBARUI_SEBELUM_MS = 7 * 86_400_000;
export const VERSI = '202607';
const LI_REST = 'https://api.linkedin.com/rest';
const LI_TOKEN = 'https://www.linkedin.com/oauth/v2/accessToken';

/* ── teks (format „little text“ LinkedIn) ───────────────────────────────────────────────────────────────────────────── */
export const lolosLittle = (s) => String(s ?? '').replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`);
export const tagar = (t) => { const x = String(t ?? '').replace(/^#/, '').replace(/[^\p{L}\p{N}]/gu, ''); return x ? `{hashtag|\\#|${x}}` : ''; };
export function komentar(teks, tautan, tags = []) {
  const hs = tags.map(tagar).filter(Boolean).join(' ');
  return `${lolosLittle(String(teks || '').trim())}${tautan ? `\n\n${lolosLittle(tautan)}` : ''}${hs ? `\n\n${hs}` : ''}`.slice(0, 2900);
}

/* ── panggilan LinkedIn ─────────────────────────────────────────────────────────────────────────────────────────────── */
export class GalatLinkedIn extends Error {
  constructor(pesan, tahap, status = 0, pasti = true) { super(pesan); this.tahap = tahap; this.status = status; this.pasti = pasti; }
}
const kepala = (token, versi, json = true) => ({ Authorization: `Bearer ${token}`, 'LinkedIn-Version': versi, 'X-Restli-Protocol-Version': '2.0.0', ...(json ? { 'Content-Type': 'application/json' } : {}) });
const alasan = async (r) => { const j = await r.json().catch(() => null); return j?.message || j?.error_description || j?.code || `HTTP ${r.status}`; };
export const tautanPosting = (urn) => (urn ? `https://www.linkedin.com/feed/update/${urn}/` : '');

export async function unggahGambar(f, token, versi, pemilik, bytes) {
  const init = await f(`${LI_REST}/images?action=initializeUpload`, { method: 'POST', headers: kepala(token, versi), body: JSON.stringify({ initializeUploadRequest: { owner: pemilik } }) });
  if (!init.ok) throw new GalatLinkedIn(`LinkedIn menolak unggahan gambar: ${await alasan(init)}`, 'gambar', init.status);
  const v = (await init.json())?.value ?? {};
  if (!v.uploadUrl || !v.image) throw new GalatLinkedIn('LinkedIn tidak memberi alamat unggahan gambar.', 'gambar');
  const put = await f(String(v.uploadUrl), { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' }, body: bytes });
  if (!put.ok) throw new GalatLinkedIn(`Unggahan gambar gagal: HTTP ${put.status}`, 'gambar', put.status);
  return String(v.image);
}

/** Terbitkan posting. Jawaban penolakan dari LinkedIn = tidak ada yang terbit; jaringan putus setelah permintaan pergi = tidak pasti. */
export async function buatPosting(f, token, versi, { penulis, teks, gambar, alt }) {
  const body = {
    author: penulis, commentary: teks, visibility: 'PUBLIC',
    distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
    ...(gambar ? { content: { media: { id: gambar, ...(alt ? { altText: alt.slice(0, 300) } : {}) } } } : {}),
    lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false,
  };
  let r;
  try { r = await f(`${LI_REST}/posts`, { method: 'POST', headers: kepala(token, versi), body: JSON.stringify(body) }); } catch (e) {
    throw new GalatLinkedIn(`LinkedIn tidak menjawab saat memposting (${String(e?.message || e).slice(0, 120)}) — periksa halamannya sebelum memposting lagi.`, 'posting', 0, false);
  }
  if (r.status !== 201 && !r.ok) throw new GalatLinkedIn(`LinkedIn menolak posting: ${await alasan(r)}`, 'posting', r.status, r.status < 500);
  return r.headers.get('x-restli-id') || r.headers.get('x-linkedin-id') || '';
}

/** Profil anggota yang menyambungkan LinkedIn (OpenID `sub` dan namanya untuk portal). */
export async function lengkapi(_env, _b, tok, f = fetch) {
  const r = await f('https://api.linkedin.com/v2/userinfo', { headers: { Authorization: `Bearer ${tok.access_token}` } }).catch(() => null);
  const j = r && r.ok ? await r.json().catch(() => ({})) : {};
  return { ...tok, sub: typeof j.sub === 'string' ? j.sub : null, akun: typeof j.name === 'string' ? j.name.slice(0, 80) : '' };
}

/** Keadaan sambungan untuk portal (tanpa token atau secret). */
export async function keadaan(env, b) {
  const [tok, app] = [await sambungan(env, 'linkedin', b), await aplikasi(env, 'linkedin', b)];
  return { dari: tok?.dari ?? '', aplikasi: Boolean(app.id && app.secret), tersambung: Boolean(tok?.access_token), expires_at: tok?.expires_at ?? null, perbarui: Boolean(tok?.refresh_token), akun: tok?.akun ?? '' };
}

/** Mengapa kanal LinkedIn belum bisa memposting (null = bisa). */
export async function masalah(env, b, kc, now = Date.now()) {
  const [tok, app] = [await sambungan(env, 'linkedin', b), await aplikasi(env, 'linkedin', b)];
  if (!tok?.access_token && !(app.id && app.secret)) return 'ID dan secret aplikasi LinkedIn belum ada.';
  if (!tok?.access_token) return 'Tekan Sambungkan LinkedIn.';
  if (tok.expires_at && tok.expires_at <= now) return 'Sambungan LinkedIn sudah habis — sambungkan lagi.';
  if (!kc?.org && !tok.sub) return 'Sambungkan LinkedIn lagi agar profil penulisnya tercatat.';
  return null;
}

/** Kirim satu konten ke LinkedIn. `item` = { teks, tautan, tagar[], gambar (https), alt }. */
export async function kirim(env, b, kc, item, f = fetch) {
  const tok = await sambungan(env, 'linkedin', b);
  const penulis = kc?.org ? `urn:li:organization:${String(kc.org).replace(/\D/g, '')}` : `urn:li:person:${tok.sub}`;
  let gambar = '';
  if (item.gambar && /^https:\/\//.test(item.gambar)) {
    const img = await f(item.gambar).catch(() => null);
    if (img && img.ok && (img.headers.get('content-type') || '').startsWith('image/')) gambar = await unggahGambar(f, tok.access_token, VERSI, penulis, await img.arrayBuffer());
  }
  const urn = await buatPosting(f, tok.access_token, VERSI, { penulis, teks: komentar(item.teks, item.tautan, item.tagar ?? []), gambar, alt: item.alt ?? '' });
  return { urn, url: tautanPosting(urn) };
}

/** Setiap cron: perbarui token 7 hari sebelum habis bila ada refresh token. */
export async function rawatToken(env, b, f = fetch, now = Date.now()) {
  const tok = await bacaToken(env, 'linkedin', b);
  if (!tok?.access_token || !tok.expires_at) return 'tidak_tersambung';
  if (tok.expires_at - now > PERBARUI_SEBELUM_MS) return 'ok';
  if (!tok.refresh_token) return 'perlu_sambung_ulang';
  const app = await aplikasi(env, 'linkedin', b);
  const r = await f(LI_TOKEN, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: app.id, client_secret: app.secret }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r?.ok || !j.access_token) return 'gagal_diperbarui';
  await tulisToken(env, 'linkedin', b, { ...tok, access_token: j.access_token, refresh_token: j.refresh_token || tok.refresh_token, expires_at: j.expires_in ? now + j.expires_in * 1000 : tok.expires_at, at: new Date(now).toISOString() });
  return 'diperbarui';
}
