/**
 * LinkedIn otomatis — satu posting per merek per hari (axto.dev dan xaa.es), dipindah dari guardian-ai ke aisign pada
 * 28 Des 2026 (pemilik: „jika ada autopost pindahkan ke website aisign.my.id, seluruh promosi menggunakan repo aisign“).
 *
 *   pengaturan   aisign/cfg/linkedin.json — aktif (bawaan MATI sampai pemilik menyalakannya), jam WIB per merek,
 *                halaman (ID organisasi) per merek, posting pustaka yang dimatikan
 *   aplikasi     private/social-credentials.json → linkedin.apps.AXTO (Client ID & Secret; tidak pernah ke browser)
 *   sambungan    private/oauth/linkedin.json (token dari /oauth/linkedin/mulai; `sub` = profil anggota)
 *   setiap cron  merek yang jamnya sudah tiba hari ini mendapat posting: catatan aisign/linkedin/run/<merek>_<YYYYMMDD>.json
 *                dibuat sekali (cron yang bertumpuk tidak pernah memposting dua kali); kegagalan yang pasti ditolak LinkedIn
 *                dicoba lagi sampai 3 kali, 15 menit sekali; yang tidak pasti tidak pernah diulang
 *   token        diperbarui 7 hari sebelum habis bila LinkedIn memberi refresh token; bila tidak, portal menampilkan
 *                peringatan untuk menyambung ulang
 *
 * Penulis posting: halaman organisasi bila ID-nya diisi (perlu izin w_organization_social), selain itu profil anggota yang
 * menyambungkan LinkedIn (w_member_social). Posting hari itu = posting pustaka berikutnya (nomor hari modulo posting yang
 * aktif), jadi percobaan ulang selalu mengirim posting yang sama. Penyimpanan: R2 saja.
 */
import { BRAND_IDS, BRAND_NAMES, LIBRARY, getLibraryPost, imagePath, libraryFor, postUrl } from './linkedin-pustaka.js';

export const WIB_MS = 7 * 3_600_000;
export const MAKS_COBA = 3;
export const COBA_LAGI_MS = 15 * 60_000;
export const PERBARUI_SEBELUM_MS = 7 * 86_400_000;
export const VERSI = '202607';
const LI_REST = 'https://api.linkedin.com/rest';
const LI_TOKEN = 'https://www.linkedin.com/oauth/v2/accessToken';
const CFG = 'aisign/cfg/linkedin.json';
const TOKEN = 'private/oauth/linkedin.json';
const KRED = 'private/social-credentials.json';
const RUN = 'aisign/linkedin/run/';

export const BAWAAN = { aktif: false, versi: VERSI, merek: { axto: { aktif: true, jam: '09:00', org: '' }, xaa: { aktif: true, jam: '13:00', org: '' } }, nonaktif: [] };
const JAM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

async function baca(B, key) { const o = await B.get(key); if (!o) return null; try { return JSON.parse(await o.text()); } catch { return null; } }
const tulis = (B, key, v, opsi = {}) => B.put(key, JSON.stringify(v), { httpMetadata: { contentType: 'application/json' }, ...opsi });

/** Pengaturan tersimpan atau kiriman portal → pengaturan yang sah. */
export function rapikan(v, dasar = BAWAAN) {
  const b = structuredClone(dasar);
  if (!v || typeof v !== 'object') return b;
  if (typeof v.aktif === 'boolean') b.aktif = v.aktif;
  if (/^\d{6}$/.test(String(v.versi ?? ''))) b.versi = String(v.versi);
  for (const m of BRAND_IDS) {
    const x = v.merek?.[m] ?? {};
    if (typeof x.aktif === 'boolean') b.merek[m].aktif = x.aktif;
    if (JAM_RE.test(String(x.jam ?? ''))) b.merek[m].jam = String(x.jam);
    if (typeof x.org === 'string') b.merek[m].org = x.org.replace(/\D/g, '').slice(0, 20);
  }
  const dikenal = new Set(LIBRARY.map((p) => p.id));
  if (Array.isArray(v.nonaktif)) b.nonaktif = [...new Set(v.nonaktif.map(String).filter((id) => dikenal.has(id)))];
  return b;
}
export const bacaCfg = async (env) => rapikan(await baca(env.STORE, CFG));
export const simpanCfg = (env, cfg) => tulis(env.STORE, CFG, { ...rapikan(cfg), diubah: new Date().toISOString() });

/** Apakah ada merek yang memposting atas nama halaman (perlu izin organisasi saat menyambung). */
export const pakaiHalaman = (cfg) => BRAND_IDS.some((m) => cfg.merek[m].org);

/* ── jadwal ─────────────────────────────────────────────────────────────────────────────────────────────────────────── */
export const hariWib = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);
export const saatSlot = (hari, jam) => Date.parse(`${hari}T${jam}:00Z`) - WIB_MS;
const nomorHari = (hari) => Math.floor(Date.parse(`${hari}T00:00:00Z`) / 86_400_000);
export function postingHariIni(merek, hari, nonaktif) {
  const daftar = libraryFor(merek).filter((p) => !nonaktif.includes(p.id));
  return daftar.length ? daftar[((nomorHari(hari) % daftar.length) + daftar.length) % daftar.length] : null;
}
export const idRun = (merek, hari) => `${merek}_${hari.replace(/-/g, '')}`;

/* ── teks (format „little text“ LinkedIn) ───────────────────────────────────────────────────────────────────────────── */
export const lolosLittle = (s) => String(s ?? '').replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`);
export const tagar = (t) => { const x = String(t ?? '').replace(/^#/, '').replace(/[^\p{L}\p{N}]/gu, ''); return x ? `{hashtag|\\#|${x}}` : ''; };
export function komentar(teks, tautan, tags) {
  const hs = tags.map(tagar).filter(Boolean).join(' ');
  return `${lolosLittle(String(teks || '').trim())}${tautan ? `\n\n${lolosLittle(tautan)}` : ''}${hs ? `\n\n${hs}` : ''}`.slice(0, 2900);
}
/** Teks seperti yang akan dibaca orang (pratinjau portal). */
export function teksPolos(p) {
  const hs = p.hashtags.map((t) => `#${String(t).replace(/^#/, '').replace(/[^\p{L}\p{N}]/gu, '')}`).filter((t) => t.length > 1).join(' ');
  return `${p.text}\n\n${postUrl(p)}${hs ? `\n\n${hs}` : ''}`;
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

/** Mengapa merek belum bisa memposting (null = bisa). */
export function masalah(cfg, tok, app, merek, now = Date.now()) {
  if (!app.id || !app.secret) return 'Isi Client ID dan Client Secret aplikasi LinkedIn.';
  if (!tok?.access_token) return 'Sambungkan LinkedIn dulu.';
  if (tok.expires_at && tok.expires_at <= now) return 'Sambungan LinkedIn sudah habis — sambungkan lagi.';
  if (!cfg.merek[merek].org && !tok.sub) return 'Sambungkan LinkedIn lagi agar profil penulisnya tercatat.';
  return null;
}
const penulisDari = (cfg, tok, merek) => (cfg.merek[merek].org ? `urn:li:organization:${cfg.merek[merek].org}` : `urn:li:person:${tok.sub}`);

/** Unggah gambar posting (bila tersedia di aset Worker) lalu terbitkan. */
export async function terbitkan(env, cfg, tok, merek, post, f = fetch) {
  const penulis = penulisDari(cfg, tok, merek);
  let gambar = '';
  const img = env.ASSETS ? await env.ASSETS.fetch(new Request(`https://aisign.my.id${imagePath(post)}`)).catch(() => null) : null;
  if (img && img.ok && (img.headers.get('content-type') || '').startsWith('image/')) gambar = await unggahGambar(f, tok.access_token, cfg.versi, penulis, await img.arrayBuffer());
  const urn = await buatPosting(f, tok.access_token, cfg.versi, { penulis, teks: komentar(post.text, postUrl(post), post.hashtags), gambar, alt: post.image?.eyebrow ? `${BRAND_NAMES[merek]} — ${post.image.eyebrow}` : '' });
  return { urn, url: tautanPosting(urn) };
}
const kegagalan = (e) => ({ galat: String(e?.message || e).slice(0, 500), pasti: e instanceof GalatLinkedIn ? e.pasti : false });

/** Posting hari ini yang jamnya sudah tiba: paling banyak satu per merek per hari. */
export async function tick(env, f = fetch, now = Date.now()) {
  const cfg = await bacaCfg(env);
  if (!cfg.aktif) return { lewati: 'mati' };
  const [tok, app] = [await baca(env.STORE, TOKEN), await aplikasi(env)];
  const hari = hariWib(now);
  const at = new Date(now).toISOString();
  const out = {};
  for (const merek of BRAND_IDS) {
    const slot = cfg.merek[merek];
    if (!slot.aktif) { out[merek] = 'mati'; continue; }
    if (now < saatSlot(hari, slot.jam)) { out[merek] = 'nanti'; continue; }
    if (masalah(cfg, tok, app, merek, now)) { out[merek] = 'belum_siap'; continue; }
    const post = postingHariIni(merek, hari, cfg.nonaktif);
    if (!post) { out[merek] = 'tanpa_posting'; continue; }
    const key = `${RUN}${idRun(merek, hari)}.json`;
    const ada = await env.STORE.get(key);
    let jalan = false;
    let catatan;
    if (!ada) {
      catatan = { merek, hari, jenis: 'harian', post: post.id, status: 'memposting', coba: 1, urn: '', url: '', galat: '', at, diubah: at };
      jalan = Boolean(await tulis(env.STORE, key, catatan, { onlyIf: { etagDoesNotMatch: '*' } }));
    } else {
      const c = JSON.parse(await ada.text());
      if (c.status === 'gagal' && c.pasti && c.coba < MAKS_COBA && now - Date.parse(c.diubah) >= COBA_LAGI_MS) {
        catatan = { ...c, status: 'memposting', coba: c.coba + 1, galat: '', diubah: at };
        jalan = Boolean(await tulis(env.STORE, key, catatan, { onlyIf: { etagMatches: ada.etag } })); // hanya satu cron yang mengambil percobaan ulang
      } else { out[merek] = c.status; continue; }
    }
    if (!jalan) { out[merek] = 'diambil'; continue; }
    try {
      const r = await terbitkan(env, cfg, tok, merek, post, f);
      await tulis(env.STORE, key, { ...catatan, status: 'terbit', urn: r.urn, url: r.url, diubah: at });
      out[merek] = 'terbit';
    } catch (e) {
      await tulis(env.STORE, key, { ...catatan, status: 'gagal', ...kegagalan(e), diubah: at });
      out[merek] = 'gagal';
    }
  }
  return out;
}

/** Posting satu posting pustaka sekarang, dari portal (dicatat seperti posting harian). */
export async function kirimSekarang(env, merek, postId, f = fetch, now = Date.now()) {
  const post = getLibraryPost(postId);
  if (!BRAND_IDS.includes(merek) || !post || post.brand !== merek) throw new Error('posting');
  const [cfg, tok, app] = [await bacaCfg(env), await baca(env.STORE, TOKEN), await aplikasi(env)];
  const m = masalah(cfg, tok, app, merek, now);
  if (m) throw new Error(m);
  const at = new Date(now).toISOString();
  const key = `${RUN}${merek}_${hariWib(now).replace(/-/g, '')}_m${now}.json`;
  const catatan = { merek, hari: hariWib(now), jenis: 'manual', post: post.id, status: 'memposting', coba: 1, urn: '', url: '', galat: '', at, diubah: at };
  await tulis(env.STORE, key, catatan);
  try {
    const r = await terbitkan(env, cfg, tok, merek, post, f);
    const akhir = { ...catatan, status: 'terbit', urn: r.urn, url: r.url };
    await tulis(env.STORE, key, akhir);
    return akhir;
  } catch (e) {
    const akhir = { ...catatan, status: 'gagal', ...kegagalan(e) };
    await tulis(env.STORE, key, akhir);
    return akhir;
  }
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

/** Ringkasan untuk portal: pengaturan, sambungan (tanpa token), posting hari ini dengan pratinjau, riwayat 14 hari. */
export async function ringkasan(env, now = Date.now()) {
  const [cfg, tok, app] = [await bacaCfg(env), await baca(env.STORE, TOKEN), await aplikasi(env)];
  const hari = hariWib(now);
  const riwayat = [];
  let cursor;
  do {
    const l = await env.STORE.list({ prefix: RUN, cursor, limit: 1000 });
    for (const o of l.objects) riwayat.push(o.key);
    cursor = l.truncated ? l.cursor : undefined;
  } while (cursor);
  const batas = hariWib(now - 14 * 86_400_000).replace(/-/g, '');
  const baru = riwayat.filter((k) => (/_(\d{8})/.exec(k)?.[1] ?? '') >= batas).sort().reverse().slice(0, 60);
  const isi = (await Promise.all(baru.map((k) => baca(env.STORE, k)))).filter(Boolean).map(({ merek, hari: h, jenis, post, status, coba, url, galat, at }) => ({ merek, hari: h, jenis, post, status, coba, url, galat, at }));
  return {
    cfg,
    aplikasi: { ada: Boolean(app.id && app.secret) },
    sambungan: tok?.access_token ? { tersambung: true, at: tok.at ?? null, expires_at: tok.expires_at ?? null, profil: Boolean(tok.sub), perbarui: Boolean(tok.refresh_token) } : { tersambung: false },
    hariIni: BRAND_IDS.map((merek) => {
      const p = postingHariIni(merek, hari, cfg.nonaktif);
      return { merek, nama: BRAND_NAMES[merek], jam: cfg.merek[merek].jam, aktif: cfg.merek[merek].aktif, masalah: masalah(cfg, tok, app, merek, now), post: p ? { id: p.id, teks: teksPolos(p), gambar: imagePath(p) } : null };
    }),
    pustaka: LIBRARY.map((p) => ({ id: p.id, merek: p.brand, judul: p.text.split('\n')[0].slice(0, 90), aktif: !cfg.nonaktif.includes(p.id) })),
    riwayat: isi,
  };
}
