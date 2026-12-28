/**
 * Adaptor LinkedIn untuk pusat autopost (dipindah dari guardian-ai, 28 Des 2026).
 *
 *   aplikasi   private/social-credentials.json → linkedin.apps.AXTO (Client ID & Secret; tidak pernah ke browser)
 *   sambungan  private/oauth/linkedin.json (token dari /oauth/linkedin/mulai; `sub` = profil anggota yang menyambungkan)
 *   penulis    halaman organisasi bila kanal bisnis itu punya ID halaman (izin w_organization_social), selain itu profil
 *              anggota (w_member_social)
 *   token      diperbarui 7 hari sebelum habis bila LinkedIn memberi refresh token; bila tidak, portal memperingatkan
 */
export const PERBARUI_SEBELUM_MS = 7 * 86_400_000;
export const VERSI = '202607';
const LI_REST = 'https://api.linkedin.com/rest';
const LI_TOKEN = 'https://www.linkedin.com/oauth/v2/accessToken';
const TOKEN = 'private/oauth/linkedin.json';
const KRED = 'private/social-credentials.json';

async function baca(B, key) { const o = await B.get(key); if (!o) return null; try { return JSON.parse(await o.text()); } catch { return null; } }
const tulis = (B, key, v) => B.put(key, JSON.stringify(v), { httpMetadata: { contentType: 'application/json' } });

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

/** Profil anggota yang menyambungkan LinkedIn (OpenID `sub`). */
export async function ambilSub(f, token) {
  const r = await f('https://api.linkedin.com/v2/userinfo', { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  const j = r && r.ok ? await r.json().catch(() => ({})) : {};
  return typeof j.sub === 'string' ? j.sub : null;
}

async function aplikasi(env) { const k = await baca(env.STORE, KRED); const a = k?.linkedin?.apps?.AXTO; return { id: a?.client_id ?? '', secret: a?.client_secret ?? '' }; }

/** Simpan Client ID & Secret aplikasi LinkedIn (digabung ke kredensial yang sudah ada; nilai lain tidak disentuh). */
export async function simpanAplikasi(env, { client_id, client_secret }) {
  const id = String(client_id ?? '').trim().replace(/[^\w-]/g, '').slice(0, 100);
  const secret = String(client_secret ?? '').trim().slice(0, 300);
  if (!id || !secret) throw new Error('input');
  const k = (await baca(env.STORE, KRED)) ?? {};
  k.linkedin = { ...(k.linkedin ?? {}), apps: { ...(k.linkedin?.apps ?? {}), AXTO: { ...(k.linkedin?.apps?.AXTO ?? {}), client_id: id, client_secret: secret } } };
  await tulis(env.STORE, KRED, k);
}

/** Keadaan sambungan untuk portal (tanpa token atau secret). */
export async function keadaan(env) {
  const [tok, app] = [await baca(env.STORE, TOKEN), await aplikasi(env)];
  return { aplikasi: Boolean(app.id && app.secret), tersambung: Boolean(tok?.access_token), expires_at: tok?.expires_at ?? null, profil: Boolean(tok?.sub), perbarui: Boolean(tok?.refresh_token) };
}

/** Mengapa kanal LinkedIn belum bisa memposting (null = bisa). */
export async function masalah(env, kanalCfg, now = Date.now()) {
  const [tok, app] = [await baca(env.STORE, TOKEN), await aplikasi(env)];
  if (!app.id || !app.secret) return 'Isi Client ID dan Client Secret aplikasi LinkedIn.';
  if (!tok?.access_token) return 'Sambungkan LinkedIn dulu.';
  if (tok.expires_at && tok.expires_at <= now) return 'Sambungan LinkedIn sudah habis — sambungkan lagi.';
  if (!kanalCfg?.org && !tok.sub) return 'Sambungkan LinkedIn lagi agar profil penulisnya tercatat.';
  return null;
}

/** Kirim satu konten bisnis ke LinkedIn. `item` = { teks, tautan, tagar[], gambar (https), alt }. */
export async function kirim(env, kanalCfg, item, f = fetch) {
  const tok = await baca(env.STORE, TOKEN);
  const penulis = kanalCfg?.org ? `urn:li:organization:${String(kanalCfg.org).replace(/\D/g, '')}` : `urn:li:person:${tok.sub}`;
  let gambar = '';
  if (item.gambar && /^https:\/\//.test(item.gambar)) {
    const img = await f(item.gambar).catch(() => null);
    if (img && img.ok && (img.headers.get('content-type') || '').startsWith('image/')) gambar = await unggahGambar(f, tok.access_token, VERSI, penulis, await img.arrayBuffer());
  }
  const urn = await buatPosting(f, tok.access_token, VERSI, { penulis, teks: komentar(item.teks, item.tautan, item.tagar ?? []), gambar, alt: item.alt ?? '' });
  return { urn, url: tautanPosting(urn) };
}

/** Setiap cron: perbarui token 7 hari sebelum habis bila ada refresh token. */
export async function rawatToken(env, f = fetch, now = Date.now()) {
  const tok = await baca(env.STORE, TOKEN);
  if (!tok?.access_token || !tok.expires_at) return 'tidak_tersambung';
  if (tok.expires_at - now > PERBARUI_SEBELUM_MS) return 'ok';
  if (!tok.refresh_token) return 'perlu_sambung_ulang';
  const app = await aplikasi(env);
  const r = await f(LI_TOKEN, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: app.id, client_secret: app.secret }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r?.ok || !j.access_token) return 'gagal_diperbarui';
  await tulis(env.STORE, TOKEN, { ...tok, access_token: j.access_token, refresh_token: j.refresh_token || tok.refresh_token, expires_at: j.expires_in ? now + j.expires_in * 1000 : tok.expires_at, at: new Date(now).toISOString() });
  return 'diperbarui';
}
