/**
 * Cek kunci media sosial — BACA SAJA, tidak memposting apa pun (pemilik, 28 Des 2026: „Apakah semua key nya sudah terkoneksi
 * Pinterest telegram dll di luar ayrshare?“). Repository ini publik dan log Actions bisa dibaca siapa pun, jadi yang dicetak
 * hanya: ada/tidak, kode jawaban, nama akun publik (@username, nama channel) dan angka jatah. Nilai kunci tidak pernah dicetak.
 *
 * Sumber kunci: secret repository aisign (lewat env workflow cek-kunci.yml) dan R2 privat aisign
 * (`private/social-credentials.json`, `private/oauth/<penyedia>.json`, `private/telegram.json`, `private/x-oauth/<akun>.json`).
 * Panggilan yang dipakai hanya membaca profil/token: Ayrshare GET /api/user, LinkedIn userinfo & token, Pinterest
 * user_account, Threads /me, Telegram getMe, X /2/users/me, YouTube channels?mine.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';

const E = process.env;
const baris = [];
const catat = (platform, sumber, status, ket = '') => { baris.push({ platform, sumber, status, ket }); };
const ada = (v) => typeof v === 'string' && v.trim().length > 0;
const dapat = async (url, init = {}) => { try { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) }); let j = null; const t = await r.text(); try { j = JSON.parse(t); } catch { j = null; } return { s: r.status, j }; } catch (e) { return { s: 0, j: null, galat: String(e?.message || e).slice(0, 80) }; } };

/* ── R2 privat aisign (nilai hanya dipakai di memori) ── */
async function r2(key) {
  if (!ada(E.CLOUDFLARE_ACCOUNT_ID)) return null;
  const r = await dapat(`https://api.cloudflare.com/client/v4/accounts/${E.CLOUDFLARE_ACCOUNT_ID}/r2/buckets/aisign-data/objects/${key}`, { headers: { 'X-Auth-Email': E.CLOUDFLARE_EMAIL, 'X-Auth-Key': E.CLOUDFLARE_API_KEY } });
  return r.s === 200 ? r.j : null;
}

/* ── Ayrshare ── */
async function ayrshare() {
  if (!ada(E.AYRSHARE_API_KEY)) return catat('Ayrshare', 'secret AYRSHARE_API_KEY', 'tidak ada');
  const r = await dapat('https://api.ayrshare.com/api/user', { headers: { Authorization: `Bearer ${E.AYRSHARE_API_KEY.trim()}` } });
  if (r.s !== 200) return catat('Ayrshare', 'secret AYRSHARE_API_KEY', `ditolak (${r.s})`, r.j?.message ? String(r.j.message).slice(0, 120) : '');
  const j = r.j ?? {};
  const akun = (j.displayNames ?? []).map((d) => `${d.platform}${d.username ? ` @${d.username}` : d.displayName ? ` (${d.displayName})` : ''}`);
  const kuota = ['monthlyPostCount', 'monthlyPostQuota', 'monthlyApiCalls'].filter((k) => j[k] != null).map((k) => `${k}=${j[k]}`).join(', ');
  catat('Ayrshare', 'secret AYRSHARE_API_KEY', 'tersambung', `akun aktif: ${(j.activeSocialAccounts ?? []).join(', ') || 'belum ada'}${akun.length ? ` · ${akun.join(', ')}` : ''}${kuota ? ` · ${kuota}` : ''}`);
}

/* ── LinkedIn ── */
async function linkedin(cred) {
  const id = E.LINKEDIN_CLIENT_ID || cred?.linkedin?.apps?.AXTO?.client_id;
  const secret = E.LINKEDIN_CLIENT_SECRET || cred?.linkedin?.apps?.AXTO?.client_secret;
  const sumber = ada(E.LINKEDIN_CLIENT_ID) ? 'secret LINKEDIN_CLIENT_ID/SECRET' : 'R2 social-credentials';
  if (!ada(id) || !ada(secret)) catat('LinkedIn (aplikasi)', sumber, 'tidak ada');
  else {
    // client_credentials hanya untuk memeriksa pasangan ID/secret: „invalid_client“ = salah; jawaban lain = pasangan dikenali
    const r = await dapat('https://www.linkedin.com/oauth/v2/accessToken', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id.trim(), client_secret: secret.trim() }) });
    const err = r.j?.error ?? '';
    catat('LinkedIn (aplikasi)', sumber, r.s === 200 || (err && err !== 'invalid_client') ? 'kunci dikenali' : `ditolak (${r.s} ${err})`.trim());
  }
  const tok = await r2('private/oauth/linkedin.json');
  if (!tok?.access_token) return catat('LinkedIn (akun)', 'R2 oauth/linkedin', 'belum disambungkan', 'tekan Sambungkan LinkedIn di portal aisign');
  const r = await dapat('https://api.linkedin.com/v2/userinfo', { headers: { Authorization: `Bearer ${tok.access_token}` } });
  catat('LinkedIn (akun)', 'R2 oauth/linkedin', r.s === 200 ? 'tersambung' : `ditolak (${r.s})`, r.s === 200 && tok.expires_at ? `berlaku sampai ${new Date(tok.expires_at).toISOString().slice(0, 10)}` : '');
}

/* ── Pinterest ── */
async function pinterest(cred) {
  const tok = (await r2('private/oauth/pinterest.json'))?.access_token || E.PINTEREST_ACCESS_TOKEN;
  if (!ada(cred?.pinterest?.app_id) && !ada(E.PINTEREST_APP_ID)) catat('Pinterest (aplikasi)', 'R2/secret', 'tidak ada');
  else catat('Pinterest (aplikasi)', ada(E.PINTEREST_APP_ID) ? 'secret PINTEREST_APP_ID' : 'R2 social-credentials', 'ada');
  if (!ada(tok)) return catat('Pinterest (akun)', 'R2 oauth/pinterest', 'belum disambungkan', 'tekan Sambungkan Pinterest di portal aisign');
  const r = await dapat('https://api.pinterest.com/v5/user_account', { headers: { Authorization: `Bearer ${tok}` } });
  catat('Pinterest (akun)', 'R2 oauth/pinterest', r.s === 200 ? 'tersambung' : `ditolak (${r.s})`, r.s === 200 ? `@${r.j?.username ?? ''}` : '');
}

/* ── Threads ── */
async function threads(cred) {
  const tok = (await r2('private/oauth/threads.json'))?.access_token || E.THREADS_ACCESS_TOKEN;
  if (!ada(cred?.threads?.app_id) && !ada(E.THREADS_APP_ID)) catat('Threads (aplikasi)', 'R2/secret', 'tidak ada');
  else if (ada(E.THREADS_APP_ID) && !ada(E.THREADS_APP_SECRET)) catat('Threads (aplikasi)', 'secret THREADS_APP_ID', 'secret THREADS_APP_SECRET belum ada');
  else catat('Threads (aplikasi)', ada(E.THREADS_APP_ID) ? 'secret THREADS_APP_ID' : 'R2 social-credentials', 'ada');
  if (!ada(tok)) return catat('Threads (akun)', 'R2 oauth/threads', 'belum disambungkan', 'tekan Sambungkan Threads di portal aisign');
  const r = await dapat(`https://graph.threads.net/v1.0/me?fields=username&access_token=${encodeURIComponent(tok)}`);
  catat('Threads (akun)', 'R2 oauth/threads', r.s === 200 ? 'tersambung' : `ditolak (${r.s})`, r.s === 200 ? `@${r.j?.username ?? ''}` : '');
}

/* ── Telegram ── */
async function telegram() {
  const tg = await r2('private/telegram.json');
  const calon = [
    ['secret TELEGRAM_BOT_TOKEN', E.TELEGRAM_BOT_TOKEN], ['secret TELEGRAM_TOKEN', E.TELEGRAM_TOKEN],
    ['secret TELEGRAM_NFT_BOT_TOKEN', E.TELEGRAM_NFT_BOT_TOKEN], ['secret TELEGRAM_KOIN_BOT_TOKEN', E.TELEGRAM_KOIN_BOT_TOKEN],
    ['R2 telegram.json (nft)', tg?.nft?.token], ['R2 telegram.json (koin)', tg?.koin?.token],
  ].filter(([, v]) => ada(v));
  if (!calon.length) return catat('Telegram', 'secret/R2', 'tidak ada', 'token bot belum ada di aisign');
  for (const [sumber, tok] of calon) {
    const r = await dapat(`https://api.telegram.org/bot${tok.trim()}/getMe`);
    catat('Telegram', sumber, r.j?.ok ? 'tersambung' : `ditolak (${r.s})`, r.j?.ok ? `@${r.j.result.username}` : '');
  }
}

/* ── X ── */
const enc = (s) => encodeURIComponent(String(s)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
function oauth1(method, url, c) {
  const o = { oauth_consumer_key: c.consumer_key, oauth_nonce: randomBytes(16).toString('hex'), oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_token: c.access_token, oauth_version: '1.0' };
  const p = Object.entries(o).map(([k, v]) => [enc(k), enc(v)]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  o.oauth_signature = createHmac('sha1', `${enc(c.consumer_secret)}&${enc(c.access_token_secret)}`).update([method, enc(url), enc(p)].join('&')).digest('base64');
  return `OAuth ${Object.entries(o).map(([k, v]) => `${enc(k)}="${enc(v)}"`).join(', ')}`;
}
async function x(cred) {
  const akun = ['axtodigital', 'KPinisi', 'Flagship_2026'];
  let ketemu = false;
  for (const a of akun) {
    const o2 = await r2(`private/x-oauth/${a}.json`);
    if (o2?.access_token) {
      ketemu = true;
      const r = await dapat('https://api.x.com/2/users/me', { headers: { Authorization: `Bearer ${o2.access_token}` } });
      catat('X', `R2 x-oauth/${a} (OAuth 2.0)`, r.s === 200 ? 'tersambung' : `ditolak (${r.s})`, r.s === 200 ? `@${r.j?.data?.username}` : String(r.j?.title ?? r.j?.detail ?? '').slice(0, 100));
    }
    const c = cred?.x?.[a];
    if (c?.consumer_key && c?.access_token) {
      ketemu = true;
      const url = 'https://api.x.com/2/users/me';
      const r = await dapat(url, { headers: { Authorization: oauth1('GET', url, c) } });
      catat('X', `R2 social-credentials x.${a} (OAuth 1.0a)`, r.s === 200 ? 'tersambung' : `ditolak (${r.s})`, r.s === 200 ? `@${r.j?.data?.username}` : String(r.j?.title ?? r.j?.reason ?? r.j?.detail ?? '').slice(0, 100));
    }
  }
  if (ada(E.X_BEARER_TOKEN)) {
    ketemu = true;
    const r = await dapat('https://api.x.com/2/users/by/username/X', { headers: { Authorization: `Bearer ${E.X_BEARER_TOKEN.trim()}` } });
    catat('X', 'secret X_BEARER_TOKEN (aplikasi, baca)', r.s === 200 ? 'kunci dikenali' : `ditolak (${r.s})`, String(r.j?.title ?? '').slice(0, 100));
  }
  if (!ketemu) catat('X', 'R2/secret', 'tidak ada', 'kunci akun X belum ada di aisign');
}

/* ── YouTube ── */
async function youtube() {
  const set = [['YOUTUBE_', E.YOUTUBE_CLIENT_ID, E.YOUTUBE_CLIENT_SECRET, E.YOUTUBE_REFRESH_TOKEN], ['YT_', E.YT_CLIENT_ID, E.YT_CLIENT_SECRET, E.YT_REFRESH_TOKEN], ['GOOGLE_', E.GOOGLE_CLIENT_ID, E.GOOGLE_CLIENT_SECRET, E.GOOGLE_REFRESH_TOKEN]];
  let ketemu = false;
  for (const [nama, id, secret, refresh] of set) {
    if (!ada(id) || !ada(secret) || !ada(refresh)) continue;
    ketemu = true;
    const t = await dapat('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', client_id: id.trim(), client_secret: secret.trim(), refresh_token: refresh.trim() }) });
    if (!t.j?.access_token) { catat('YouTube', `secret ${nama}*`, `ditolak (${t.s} ${t.j?.error ?? ''})`.trim()); continue; }
    const c = await dapat('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { Authorization: `Bearer ${t.j.access_token}` } });
    catat('YouTube', `secret ${nama}*`, c.s === 200 ? 'tersambung' : `ditolak (${c.s})`, c.s === 200 ? (c.j?.items ?? []).map((i) => i.snippet?.title).join(', ') : '');
  }
  if (!ketemu) catat('YouTube', 'secret', 'tidak ada');
}

/* ── Instagram dan Halaman Facebook (aplikasi Meta aisign) ── */
async function instagram() {
  const tok = (await r2('private/oauth/instagram.json'))?.access_token || E.INSTAGRAM_ACCESS_TOKEN;
  catat('Instagram (aplikasi)', 'secret INSTAGRAM_APP_ID/SECRET', ada(E.INSTAGRAM_APP_ID) && ada(E.INSTAGRAM_APP_SECRET) ? 'ada' : 'tidak ada');
  if (!ada(tok)) return catat('Instagram (akun)', 'secret INSTAGRAM_ACCESS_TOKEN / R2 oauth/instagram', 'tidak ada');
  const t = tok.trim();
  const r = t.startsWith('IG')
    ? await dapat(`https://graph.instagram.com/v21.0/me?fields=username&access_token=${encodeURIComponent(t)}`)
    : await dapat(`https://graph.facebook.com/v21.0/me?fields=name&access_token=${encodeURIComponent(t)}`);
  catat('Instagram (akun)', 'secret INSTAGRAM_ACCESS_TOKEN / R2 oauth/instagram', r.s === 200 ? 'tersambung' : `ditolak (${r.s})`, r.s === 200 ? (r.j?.username ? `@${r.j.username}` : String(r.j?.name ?? '')) : String(r.j?.error?.message ?? '').slice(0, 100));
}
async function facebook() {
  catat('Facebook (aplikasi)', 'secret FACEBOOK_APP_ID/SECRET', ada(E.FACEBOOK_APP_ID) && ada(E.FACEBOOK_APP_SECRET) ? 'ada' : 'tidak ada');
  if (!ada(E.FACEBOOK_PAGE_ACCESS_TOKEN)) return catat('Halaman Facebook', 'secret FACEBOOK_PAGE_ACCESS_TOKEN', 'tidak ada');
  const id = ada(E.FACEBOOK_PAGE_ID) ? E.FACEBOOK_PAGE_ID.trim() : 'me';
  const r = await dapat(`https://graph.facebook.com/v21.0/${id}?fields=name&access_token=${encodeURIComponent(E.FACEBOOK_PAGE_ACCESS_TOKEN.trim())}`);
  catat('Halaman Facebook', 'secret FACEBOOK_PAGE_ACCESS_TOKEN', r.s === 200 ? 'tersambung' : `ditolak (${r.s})`, r.s === 200 ? String(r.j?.name ?? '') : String(r.j?.error?.message ?? '').slice(0, 100));
}

/* ── Secret lain yang sering dipakai (hanya ada/tidak) ── */
function lain() {
  const nama = ['FACEBOOK_PAGE_ACCESS_TOKEN', 'INSTAGRAM_ACCESS_TOKEN', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'BLUESKY_HANDLE', 'BLUESKY_APP_PASSWORD', 'PINTEREST_ACCESS_TOKEN', 'THREADS_ACCESS_TOKEN', 'X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_TOKEN_SECRET', 'LINKEDIN_ACCESS_TOKEN'];
  const ya = nama.filter((n) => ada(E[n]));
  catat('Secret lain', 'secret repository', ya.length ? 'ada' : '-', ya.length ? ya.join(', ') : 'tidak ada satu pun dari nama yang umum dipakai');
}

const cred = (await r2('private/social-credentials.json')) ?? {};
catat('R2 privat aisign', 'social-credentials.json', Object.keys(cred).length ? 'ada' : 'tidak ada', Object.keys(cred).length ? `bagian: ${Object.keys(cred).join(', ')}` : '');
for (const f of [ayrshare, () => linkedin(cred), () => pinterest(cred), () => threads(cred), telegram, () => x(cred), youtube, instagram, facebook, lain]) {
  try { await f(); } catch (e) { catat('pemeriksa', '-', 'galat', String(e?.message || e).slice(0, 100)); }
}
const teks = ['| Media | Sumber kunci | Hasil | Keterangan |', '|---|---|---|---|', ...baris.map((b) => `| ${b.platform} | ${b.sumber} | ${b.status} | ${b.ket.replace(/\|/g, '/')} |`)].join('\n');
console.log(teks);
if (E.GITHUB_STEP_SUMMARY) appendFileSync(E.GITHUB_STEP_SUMMARY, `## Cek kunci media sosial (baca saja, tanpa memposting)\n\n${teks}\n`);
