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

/* ── Token Meta: jenis, izin, Halaman dan akun Instagram yang bisa dijangkau; kecocokan secret aplikasi ── */
async function meta() {
  const G = 'https://graph.facebook.com/v21.0';
  const pasang = async (nama, host, id, secret) => {
    if (!ada(id) || !ada(secret)) return;
    const r = await dapat(`${host}?${new URLSearchParams({ client_id: id.trim(), client_secret: secret.trim(), grant_type: 'client_credentials' })}`);
    catat('Meta (pasangan ID + secret)', nama, r.j?.access_token ? 'cocok' : `tidak cocok (${r.s})`, String(r.j?.error?.message ?? r.j?.error_message ?? '').slice(0, 120));
  };
  await pasang('THREADS_APP_ID + THREADS_APP_SECRET', 'https://graph.threads.net/oauth/access_token', E.THREADS_APP_ID, E.THREADS_APP_SECRET);
  await pasang('FACEBOOK_APP_ID + THREADS_APP_SECRET', `${G}/oauth/access_token`, E.FACEBOOK_APP_ID, E.THREADS_APP_SECRET);
  await pasang('FACEBOOK_APP_ID + FACEBOOK_APP_SECRET', `${G}/oauth/access_token`, E.FACEBOOK_APP_ID, E.FACEBOOK_APP_SECRET);
  const t = String(E.INSTAGRAM_ACCESS_TOKEN ?? '').trim();
  if (!t || t.startsWith('IG')) return;
  const d = (await dapat(`${G}/debug_token?${new URLSearchParams({ input_token: t, access_token: ada(E.FACEBOOK_APP_SECRET) ? `${E.FACEBOOK_APP_ID.trim()}|${E.FACEBOOK_APP_SECRET.trim()}` : t })}`)).j?.data ?? {};
  catat('Meta (token)', 'secret INSTAGRAM_ACCESS_TOKEN', d.is_valid ? `sah · ${d.type ?? ''}` : 'tidak sah', `aplikasi: ${d.application ?? '-'} · berlaku: ${d.expires_at ? new Date(d.expires_at * 1000).toISOString().slice(0, 10) : 'tanpa batas'} · izin: ${(d.scopes ?? []).join(', ') || '-'}`);
  const z = await dapat(`${G}/me/permissions?access_token=${encodeURIComponent(t)}`);
  catat('Meta (izin token)', 'me/permissions', z.s === 200 ? `${(z.j?.data ?? []).filter((x) => x.status === 'granted').length} izin` : `ditolak (${z.s})`, z.s === 200 ? (z.j?.data ?? []).map((x) => `${x.permission}${x.status === 'granted' ? '' : ` (${x.status})`}`).join(', ') : String(z.j?.error?.message ?? '').slice(0, 160));
  for (const kolom of ['instagram_business_accounts{username}', 'assigned_pages{name}', 'businesses{name}', 'accounts{name}', 'assigned_instagram_accounts{username}']) {
    const r = await dapat(`${G}/me?${new URLSearchParams({ fields: kolom, access_token: t })}`);
    const n = kolom.replace(/\{.*/, '');
    catat('Meta (aset)', n, r.s === 200 ? `${r.j?.[n]?.data?.length ?? 0}` : `ditolak (${r.s})`, r.s === 200 ? (r.j?.[n]?.data ?? []).map((x) => x.username ? `@${x.username}` : x.name).join(' · ') : String(r.j?.error?.message ?? '').slice(0, 120));
  }
  const daftar = (await dapat(`${G}/me?${new URLSearchParams({ fields: 'assigned_instagram_accounts{id,username}', access_token: t })}`)).j?.assigned_instagram_accounts?.data ?? [];
  for (const x of daftar) {
    const p = await dapat(`${G}/${x.id}?${new URLSearchParams({ fields: 'username,name,biography,website,media_count,followers_count', access_token: t })}`);
    const l = await dapat(`${G}/${x.id}/content_publishing_limit?${new URLSearchParams({ fields: 'quota_usage,config', access_token: t })}`);
    catat('Instagram (siap posting?)', `@${x.username}`, l.s === 200 ? 'bisa memposting' : `ditolak (${l.s})`, `profil ${p.s}${p.s === 200 ? ` (${p.j.name ?? ''} · ${String(p.j.biography ?? '').replace(/\s+/g, ' ').slice(0, 150)} · ${p.j.website ?? '-'} · ${p.j.media_count} posting, ${p.j.followers_count} pengikut)` : ` ${String(p.j?.error?.message ?? '').slice(0, 100)}`} · ${l.s === 200 ? `terpakai ${l.j?.data?.[0]?.quota_usage ?? '?'} dari ${l.j?.data?.[0]?.config?.quota_total ?? '?'}` : String(l.j?.error?.message ?? '').slice(0, 140)}`);
  }
  for (const jalur of ['me/accounts', 'me/assigned_pages']) {
    const r = await dapat(`${G}/${jalur}?${new URLSearchParams({ fields: 'name,tasks,instagram_business_account{username}', limit: '50', access_token: t })}`);
    catat('Meta (Halaman)', jalur, r.s === 200 ? `${r.j?.data?.length ?? 0} Halaman` : `ditolak (${r.s})`, r.s === 200 ? (r.j?.data ?? []).map((h) => `${h.name} [${(h.tasks ?? []).join('/')}]${h.instagram_business_account ? ` → Instagram @${h.instagram_business_account.username ?? '?'}` : ''}`).join(' · ') : String(r.j?.error?.message ?? '').slice(0, 160));
  }
  const ig = await dapat(`${G}/me/assigned_business_asset_groups?limit=5&access_token=${encodeURIComponent(t)}`);
  if (ig.s === 200 && ig.j?.data?.length) catat('Meta (grup aset)', 'me/assigned_business_asset_groups', `${ig.j.data.length}`);
}

/* ── Kunci per situs: PINTEREST_APP_ID_<SITUS> + PINTEREST_APP_SECRET_<SITUS>, LINKEDIN_CLIENT_ID_<SITUS> + LINKEDIN_SECRET_ID_<SITUS> ── */
async function perSitus() {
  for (const [n, id] of Object.entries(E)) {
    let m = /^PINTEREST_APP_ID_(\w+)$/.exec(n);
    if (m && ada(id)) {
      const secret = E[`PINTEREST_APP_SECRET_${m[1]}`];
      if (!ada(secret)) { catat('Pinterest per situs', m[1], 'secret belum ada'); continue; }
      const r = await dapat('https://api.pinterest.com/v5/oauth/token', { method: 'POST', headers: { authorization: `Basic ${btoa(`${id.trim()}:${secret.trim()}`)}`, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'boards:read,boards:write,pins:read,pins:write,user_accounts:read' }) });
      if (!r.j?.access_token) { catat('Pinterest per situs', m[1], `ditolak (${r.s})`, String(r.j?.message ?? r.j?.error ?? '').slice(0, 160)); continue; }
      const h = { headers: { authorization: `Bearer ${r.j.access_token}` } };
      const [u, b] = [await dapat('https://api.pinterest.com/v5/user_account', h), await dapat('https://api.pinterest.com/v5/boards?page_size=25', h)];
      catat('Pinterest per situs', m[1], 'tersambung', `akun ${u.s === 200 ? `@${u.j?.username} (${u.j?.business_name ?? u.j?.account_type ?? ''})` : u.s} · papan ${b.s === 200 ? (b.j?.items ?? []).map((x) => x.name).join(', ') || 'belum ada' : `${b.s} ${String(b.j?.message ?? '').slice(0, 80)}`} · izin ${r.j.scope}`);
    }
    m = /^LINKEDIN_CLIENT_ID_(\w+)$/.exec(n);
    if (m && ada(id)) {
      const secret = E[`LINKEDIN_SECRET_ID_${m[1]}`] || E[`LINKEDIN_CLIENT_SECRET_${m[1]}`];
      if (!ada(secret)) { catat('LinkedIn per situs', m[1], 'secret belum ada'); continue; }
      const r = await dapat('https://www.linkedin.com/oauth/v2/accessToken', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id.trim(), client_secret: secret.trim() }) });
      catat('LinkedIn per situs', m[1], r.s === 200 || (r.j?.error && r.j.error !== 'invalid_client') ? 'pasangan dikenali' : `ditolak (${r.s})`, String(r.j?.error_description ?? r.j?.error ?? '').slice(0, 120));
    }
  }
}

/* ── Alamat balik yang terdaftar di setiap aplikasi, dan masuk lewat kode perangkat (tanpa alamat balik) ── */
async function alamatBalik() {
  const buka = async (url) => { try { const r = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36', accept: 'text/html,application/json' }, signal: AbortSignal.timeout(20000) }); return { s: r.status, u: r.url.split('?')[0], t: await r.text() }; } catch (e) { return { s: 0, u: '', t: String(e?.message || e) }; } };
  const bersih = (t) => t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const cari = (t) => (/[^.{}]{0,80}(redirect[ _]ur[il]|whitelisted|URL Blocked)[^.{}]{0,80}/i.exec(bersih(t))?.[0] ?? '').trim();
  const uji = async (media, nama, dasar, id, alamat, scope) => {
    for (const a of alamat) {
      const r = await buka(`${dasar}?${new URLSearchParams({ client_id: id.trim(), redirect_uri: a, response_type: 'code', scope, state: 'cek' })}`);
      const g = cari(r.t);
      catat(`Alamat balik ${media}`, nama, g ? 'belum terdaftar' : `diterima (${r.s})`, `${a} · ${g || r.u}`.slice(0, 220));
    }
  };
  const asal = 'https://aisign.my.id';
  if (ada(E.THREADS_APP_ID)) await uji('Threads', 'THREADS_APP_ID', 'https://threads.com/oauth/authorize', E.THREADS_APP_ID, [`${asal}/oauth/threads/callback`, `${asal}/oauth/threads/callback/`, `${asal}/`], 'threads_basic');
  if (ada(E.FACEBOOK_APP_ID)) await uji('Facebook', 'FACEBOOK_APP_ID', 'https://www.facebook.com/v26.0/dialog/oauth', E.FACEBOOK_APP_ID, [`${asal}/oauth/facebook/callback`], 'pages_show_list');
  for (const [n, id] of Object.entries(E)) {
    if (!ada(id)) continue;
    let m = /^PINTEREST_APP_ID_(\w+)$/.exec(n);
    if (m) await uji('Pinterest', m[1], 'https://www.pinterest.com/oauth/', id, ['https://xaa.es/pinterest/callback', `${asal}/oauth/pinterest/callback`], 'boards:read');
    m = /^LINKEDIN_CLIENT_ID_(\w+)$/.exec(n);
    if (m) await uji('LinkedIn', m[1], 'https://www.linkedin.com/oauth/v2/authorization', id, [`${asal}/oauth/linkedin/callback`, 'https://axto.dev/api/social/linkedin/callback'], 'openid profile w_member_social');
  }
  if (ada(E.FACEBOOK_APP_ID) && ada(E.FACEBOOK_APP_SECRET)) {
    const G = 'https://graph.facebook.com/v26.0', at = `${E.FACEBOOK_APP_ID.trim()}|${E.FACEBOOK_APP_SECRET.trim()}`;
    for (const kolom of ['name,link', 'website_url', 'app_domains', 'privacy_policy_url', 'terms_of_service_url', 'deauth_callback_url', 'supported_platforms', 'restrictions']) {
      const r = await dapat(`${G}/${E.FACEBOOK_APP_ID.trim()}?${new URLSearchParams({ fields: kolom, access_token: at })}`);
      const { id: _id, ...isi } = r.j ?? {};
      catat('Aplikasi Meta (pengaturan)', kolom, r.s === 200 ? 'terbaca' : `ditolak (${r.s})`, r.s === 200 ? JSON.stringify(isi).slice(0, 200) : String(r.j?.error?.message ?? '').slice(0, 140));
    }
    const d = await dapat(`${G}/device/login`, { method: 'POST', body: new URLSearchParams({ access_token: at, scope: 'pages_show_list,pages_read_engagement,pages_manage_posts' }) });
    catat('Facebook (kode perangkat)', 'device/login', d.j?.user_code ? 'menyala' : `tidak bisa (${d.s})`, String(d.j?.error?.error_user_msg ?? d.j?.error?.message ?? '').slice(0, 160));
  }
}

/* ── Secret lain yang sering dipakai (hanya ada/tidak) ── */
function lain() {
  const nama = ['FACEBOOK_PAGE_ACCESS_TOKEN', 'INSTAGRAM_ACCESS_TOKEN', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'BLUESKY_HANDLE', 'BLUESKY_APP_PASSWORD', 'PINTEREST_ACCESS_TOKEN', 'THREADS_ACCESS_TOKEN', 'X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_TOKEN_SECRET', 'LINKEDIN_ACCESS_TOKEN'];
  const ya = nama.filter((n) => ada(E[n]));
  catat('Secret lain', 'secret repository', ya.length ? 'ada' : '-', ya.length ? ya.join(', ') : 'tidak ada satu pun dari nama yang umum dipakai');
}

const cred = (await r2('private/social-credentials.json')) ?? {};
catat('R2 privat aisign', 'social-credentials.json', Object.keys(cred).length ? 'ada' : 'tidak ada', Object.keys(cred).length ? `bagian: ${Object.keys(cred).join(', ')}` : '');
for (const f of [ayrshare, () => linkedin(cred), () => pinterest(cred), () => threads(cred), telegram, () => x(cred), youtube, instagram, facebook, meta, perSitus, alamatBalik, lain]) {
  try { await f(); } catch (e) { catat('pemeriksa', '-', 'galat', String(e?.message || e).slice(0, 100)); }
}
const teks = ['| Media | Sumber kunci | Hasil | Keterangan |', '|---|---|---|---|', ...baris.map((b) => `| ${b.platform} | ${b.sumber} | ${b.status} | ${b.ket.replace(/\|/g, '/')} |`)].join('\n');
console.log(teks);
if (E.GITHUB_STEP_SUMMARY) appendFileSync(E.GITHUB_STEP_SUMMARY, `## Cek kunci media sosial (baca saja, tanpa memposting)\n\n${teks}\n`);
