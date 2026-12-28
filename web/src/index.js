/**
 * aisign.my.id — hub autopost terpusat (pemilik 29–30 Nov 2026).
 *
 * - Beranda: HANYA login admin + 2FA („Untuk sementara homepage cukup login admin + 2Fa di awal“), dengan animasi
 *   interaktif. Username & sandi sama dengan ulyah.com (diperiksa API admin ulyah.com), kode 2FA diperiksa dengan kunci
 *   2FA KHUSUS aisign di R2 privat (`private/aisign-2fa.json`) — terpisah dari Portal admin axto.io.
 * - Portal: status & riwayat posting setiap akun (rapi per akun per hari), jeda per akun, sambungan Pinterest/Threads/
 *   LinkedIn.
 * - OAuth universal: /oauth/<penyedia>/mulai?kembali=<url situs mana pun> → izin → token disimpan di R2 privat → kembali.
 *   Callback Pinterest terdaftar di xaa.es/pinterest/callback; xaa.es hanya meneruskan ke /oauth/pinterest/callback di sini.
 * Penyimpanan: R2 saja. Kunci tidak pernah dikirim ke browser.
 */
const COOKIE = 'aisign_s';
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function sha256hex(s) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join(''); }
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
async function readJSON(B, key) { const o = await B.get(key); if (!o) return null; try { return JSON.parse(await o.text()); } catch { return null; } }
const putJSON = (B, key, v) => B.put(key, JSON.stringify(v), { httpMetadata: { contentType: 'application/json' } });

/** TOTP RFC 6238 (SHA-1, 6 angka, 30 detik, jendela ±1). */
export async function totpOk(secretB32, code, now = Date.now()) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of String(secretB32).toUpperCase().replace(/[^A-Z2-7]/g, '')) bits += A.indexOf(ch).toString(2).padStart(5, '0');
  const key = new Uint8Array(Math.floor(bits.length / 8)).map((_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2));
  if (!key.length || !/^\d{6}$/.test(String(code))) return false;
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const step = Math.floor(now / 30_000);
  for (const d of [0, -1, 1]) {
    const msg = new Uint8Array(8);
    let c = step + d;
    for (let i = 7; i >= 0; i -= 1) { msg[i] = c & 0xff; c = Math.floor(c / 256); }
    const h = new Uint8Array(await crypto.subtle.sign('HMAC', k, msg));
    const o = h[19] & 0xf;
    const v = (((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000;
    if (String(v).padStart(6, '0') === String(code)) return true;
  }
  return false;
}

/** First sign-in in this account: no 2FA key yet. Only reached after the ulyah.com admin password was accepted. A new key
 *  waits 15 minutes as pending; it becomes the key once a code from it is entered. The key is shown only in that answer. */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
async function daftar2fa(env, code) {
  const PENDING = 'private/aisign-2fa-baru.json';
  const pend = await readJSON(env.STORE, PENDING);
  if (pend?.totp && pend.exp > Date.now() && (await totpOk(pend.totp, code))) {
    const own = { totp: pend.totp, at: new Date().toISOString() };
    await putJSON(env.STORE, 'private/aisign-2fa.json', own);
    await env.STORE.delete(PENDING);
    return own;
  }
  const baru = pend?.totp && pend.exp > Date.now() ? pend : { totp: Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => B32[b & 31]).join(''), exp: Date.now() + 15 * 60_000 };
  if (baru !== pend) await putJSON(env.STORE, PENDING, baru);
  const e = new Error('2fa_daftar');
  e.daftar = { secret: baru.totp, uri: `otpauth://totp/AISIGN:admin?secret=${baru.totp}&issuer=AISIGN&digits=6&period=30` };
  throw e;
}

/** Login: sandi diperiksa dengan secret admin aisign sendiri (atau, tanpa secret itu, API admin ulyah.com), kode 2FA dengan kunci 2FA pemilik (R2 privat). */
export async function masuk(env, { email, password, code }, fetchImpl = fetch) {
  code = String(code ?? '').trim();
  if (code && !/^\d{6}$/.test(code)) throw new Error('kode_2fa'); // empty is allowed only for the first sign-in (no 2FA key yet)
  if (!email || !password || String(email).length > 200 || String(password).length > 200) throw new Error('input');
  if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
    // aisign's own admin sign-in (Worker secrets from this repository's AISIGN_ADMIN_EMAIL / AISIGN_ADMIN_PASSWORD):
    // aisign no longer depends on api.ulyah.com being up. Compared through HMAC so the time taken says nothing.
    const kunci = crypto.getRandomValues(new Uint8Array(16)).join('.');
    const sama = async (a, b) => (await hmac(kunci, a)) === (await hmac(kunci, b));
    const emailOk = await sama(String(email).trim().toLowerCase(), String(env.ADMIN_EMAIL).trim().toLowerCase());
    const sandiOk = await sama(String(password), String(env.ADMIN_PASSWORD));
    if (!emailOk) throw new Error('email');
    if (!sandiOk) throw new Error('sandi');
  } else {
    const r = await fetchImpl(`${env.ULYAH_API ?? 'https://api.ulyah.com'}/admin/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://ulyah.com' }, body: JSON.stringify({ email: String(email).trim(), password: String(password) }) });
    let j = {};
    try { j = await r.json(); } catch { j = {}; }
    if (r.status === 429) throw new Error('rate_limited');
    if (r.status === 401) throw new Error(j?.code === 'unknown_email' ? 'email' : j?.code === 'wrong_password' ? 'sandi' : 'kredensial');
    if (r.status !== 200) throw new Error(`server_${r.status}`);
  }
  // kunci 2FA KHUSUS aisign (pemilik, 30 Nov & 1 Des 2026: „2FA nya aisign blm pernah register / blm punya kunci rahasi. bikin
  // dulu biar ga nyampur situs lain“) — tidak memakai kunci Portal admin axto.io
  let own = await readJSON(env.STORE, 'private/aisign-2fa.json');
  if (!own?.totp) own = await daftar2fa(env, code);
  if (!code) throw new Error('kode_2fa'); // first sign-in after the move: set up the 2FA key (password already checked)
  if (!(await totpOk(own.totp, String(code)))) throw new Error('kode_2fa');
  const tok = b64u(crypto.getRandomValues(new Uint8Array(32)));
  await putJSON(env.STORE, `aisign/sesi/${await sha256hex(tok)}.json`, { email: String(email).trim().toLowerCase(), exp: Date.now() + 12 * 3600_000 });
  return `${COOKIE}=${tok}; Path=/; Max-Age=${12 * 3600}; HttpOnly; Secure; SameSite=Strict`;
}

async function sesi(env, request) {
  const tok = /(?:^|;\s*)aisign_s=([\w-]{20,})/.exec(request.headers.get('cookie') ?? '')?.[1];
  if (!tok) return null;
  const s = await readJSON(env.STORE, `aisign/sesi/${await sha256hex(tok)}.json`);
  return s && s.exp > Date.now() ? { ...s, tok } : null;
}

const json = (v, status = 200, extra = {}) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store', ...extra } });
const KEAMANAN = {
  'content-security-policy': "default-src 'self'; img-src 'self' https://axto.io data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY',
};
const html = (body) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow', ...KEAMANAN } });

/* ───────────────────────────── OAuth universal (Pinterest, Threads, LinkedIn) ───────────────────────────── */
export const PENYEDIA = {
  pinterest: {
    authorize: 'https://www.pinterest.com/oauth/',
    token: 'https://api.pinterest.com/v5/oauth/token',
    scope: 'boards:read,boards:write,pins:read,pins:write,user_accounts:read',
    redirect: () => 'https://xaa.es/pinterest/callback', // terdaftar di aplikasi Pinterest pemilik (xaa.es meneruskan ke sini)
    client: (k) => ({ id: k.pinterest?.app_id, secret: k.pinterest?.app_secret }),
    basicAuth: true,
  },
  threads: {
    authorize: 'https://threads.com/oauth/authorize',
    token: 'https://graph.threads.com/oauth/access_token',
    scope: 'threads_basic,threads_content_publish',
    redirect: (origin) => `${origin}/oauth/threads/callback`,
    client: (k, e = {}) => ({ id: String(e.THREADS_APP_ID ?? '').trim() || k.threads?.app_id, secret: String(e.THREADS_APP_SECRET ?? '').trim() || k.threads?.app_secret }),
  },
  instagram: {
    authorize: 'https://www.instagram.com/oauth/authorize',
    token: 'https://api.instagram.com/oauth/access_token',
    scope: 'instagram_business_basic,instagram_business_content_publish',
    redirect: (origin) => `${origin}/oauth/instagram/callback`,
    client: (k, e = {}) => ({ id: String(e.INSTAGRAM_APP_ID ?? '').trim() || k.instagram?.app_id, secret: String(e.INSTAGRAM_APP_SECRET ?? '').trim() || k.instagram?.app_secret }),
  },
  linkedin: {
    authorize: 'https://www.linkedin.com/oauth/v2/authorization',
    token: 'https://www.linkedin.com/oauth/v2/accessToken',
    scope: 'openid profile w_member_social',
    redirect: (origin) => `${origin}/oauth/linkedin/callback`,
    client: (k) => ({ id: k.linkedin?.apps?.AXTO?.client_id, secret: k.linkedin?.apps?.AXTO?.client_secret }),
  },
};
/** Alamat kembali hanya ke situs milik pemilik (https) — bukan pengalihan terbuka. */
export const kembaliSah = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)(axto\.io|xaa\.es|aisign\.my\.id|luaja\.com|ulyah\.com|yapida\.sch\.id|xscan\.es|axto\.us|axto\.dev)$/.test(x.hostname); } catch { return false; } };

async function kunciState(env) { const k = await readJSON(env.STORE, 'private/social-credentials.json'); return { k, rahasia: await sha256hex(`aisign-state|${k?.pinterest?.app_secret ?? ''}|${k?.threads?.app_secret ?? ''}|${env.THREADS_APP_SECRET ?? ''}|${env.INSTAGRAM_APP_SECRET ?? ''}|${env.ADMIN_PASSWORD ?? ''}`) }; }

async function oauthMulai(env, p, url) {
  const P = PENYEDIA[p];
  const { k, rahasia } = await kunciState(env);
  const c = P?.client(k ?? {}, env);
  if (!c?.id) return json({ error: 'kunci_belum_ada' }, 400);
  const kembali = url.searchParams.get('kembali');
  const isi = b64u(enc.encode(JSON.stringify({ p, kembali: kembali && kembaliSah(kembali) ? kembali : null, ts: Date.now() })));
  const state = `${isi}.${await hmac(rahasia, isi)}`;
  // LinkedIn: izin halaman organisasi hanya diminta bila ada merek yang memposting atas nama halaman (LinkedIn menolak izin yang belum disetujui untuk aplikasinya)
  const scope = p === 'linkedin' && (await Pusat.linkedinPakaiHalaman(env)) ? `${P.scope} w_organization_social` : P.scope;
  const q = new URLSearchParams({ client_id: c.id, redirect_uri: P.redirect(url.origin), response_type: 'code', scope, state });
  return Response.redirect(`${P.authorize}?${q}`, 302);
}

async function oauthCallback(env, p, url, fetchImpl = fetch) {
  const P = PENYEDIA[p];
  const { k, rahasia } = await kunciState(env);
  const [isi, sig] = String(url.searchParams.get('state') ?? '').split('.');
  if (!isi || sig !== (await hmac(rahasia, isi))) return html(halamanPesan('Tautan izin tidak sah atau kedaluwarsa.'));
  const st = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(isi.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0))));
  if (st.p !== p || Date.now() - st.ts > 15 * 60_000) return html(halamanPesan('Tautan izin kedaluwarsa — ulangi dari portal.'));
  const code = url.searchParams.get('code');
  if (!code) return html(halamanPesan(`Izin dibatalkan: ${url.searchParams.get('error_description') ?? url.searchParams.get('error') ?? '-'}`));
  const c = P.client(k ?? {}, env);
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: P.redirect(url.origin) });
  const headers = { 'content-type': 'application/x-www-form-urlencoded' };
  if (P.basicAuth) headers.authorization = `Basic ${btoa(`${c.id}:${c.secret}`)}`;
  else { body.set('client_id', c.id); body.set('client_secret', c.secret); }
  const r = await fetchImpl(P.token, { method: 'POST', headers, body });
  const j0 = await r.json().catch(() => ({}));
  const t = Array.isArray(j0.data) ? (j0.data[0] ?? {}) : j0; // Instagram Login dapat menjawab { data: [ { access_token, user_id } ] }
  if (!r.ok || !t.access_token) return html(halamanPesan(`Penukaran kode gagal (${r.status}).`));
  const simpan = { access_token: t.access_token, refresh_token: t.refresh_token ?? null, scope: t.scope ?? P.scope, expires_at: t.expires_in ? Date.now() + t.expires_in * 1000 : null, user_id: t.user_id ?? null, ...(p === 'linkedin' ? { sub: await LI.ambilSub(fetchImpl, t.access_token) } : {}), at: new Date().toISOString() };
  // Threads: token pendek (1 jam) langsung ditukar menjadi 60 hari; bila gagal, cron menukarnya lagi (threads.js rawatToken)
  if (p === 'threads') simpan.expires_at ??= Date.now() + 3600_000;
  // Instagram: token pendek (1 jam) juga langsung ditukar menjadi 60 hari
  if (p === 'instagram') { simpan.expires_at ??= Date.now() + 3600_000; simpan.user_id = simpan.user_id == null ? null : String(simpan.user_id); }
  const panjang = { threads: Threads.tukarPanjang, instagram: Instagram.tukarPanjang }[p];
  await putJSON(env.STORE, `private/oauth/${p}.json`, panjang ? await panjang(env, simpan, fetchImpl).catch(() => simpan) : simpan);
  if (st.kembali) return Response.redirect(st.kembali, 302);
  return Response.redirect(`${url.origin}/portal?tersambung=${p}`, 302);
}

import { impor } from './impor.js';
import * as LI from './linkedin.js';
import * as Pinterest from './pinterest.js';
import * as Threads from './threads.js';
import * as Instagram from './instagram.js';
import * as Facebook from './facebook.js';
import * as Pusat from './pusat.js';

/* ─────────────────────────────────────────── Router ─────────────────────────────────────────── */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;
    const method = request.method;
    // autopost hub only (owner, 22 Dec 2026): the homepage is the admin sign-in with 2FA; nothing else is public
    if (p === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } });
    let m = /^\/oauth\/(pinterest|threads|linkedin|instagram)\/(mulai|callback)$/.exec(p);
    if (m) {
      if (m[2] === 'mulai') { if (!(await sesi(env, request))) return Response.redirect(`${url.origin}/masuk`, 302); return oauthMulai(env, m[1], url); }
      return oauthCallback(env, m[1], url);
    }
    // Dipanggil server Meta bila izin Threads dicabut atau pemilik akun meminta datanya dihapus (signed_request diperiksa)
    // /oauth/threads/delete = nama lain /oauth/threads/hapus (alamat yang sempat diberikan ke pemilik, 28 Des 2026)
    if (method === 'POST' && (p === '/oauth/threads/uninstall' || p === '/oauth/threads/hapus' || p === '/oauth/threads/delete')) {
      const form = await request.formData().catch(() => null);
      if (!(await Threads.periksaPermintaan(env, form?.get('signed_request')))) return json({ error: 'signed_request' }, 400);
      const kode = await Threads.cabut(env);
      return json(p !== '/oauth/threads/uninstall' ? { url: `${url.origin}/oauth/threads/hapus?kode=${kode}`, confirmation_code: kode } : { ok: true });
    }
    // Instagram dan Facebook: pencabutan izin / penghapusan data dari Meta, signed_request diperiksa dengan secret aplikasinya
    const mc = /^\/oauth\/(instagram|facebook)\/(uninstall|hapus|delete)$/.exec(p);
    if (mc && method === 'POST') {
      const A = { instagram: Instagram, facebook: Facebook }[mc[1]];
      const form = await request.formData().catch(() => null);
      if (!(await A.periksaPermintaan(env, form?.get('signed_request')))) return json({ error: 'signed_request' }, 400);
      await A.cabut(env);
      const kode = await Threads.catatHapus(env);
      return json(mc[2] !== 'uninstall' ? { url: `${url.origin}/oauth/${mc[1]}/hapus?kode=${kode}`, confirmation_code: kode } : { ok: true });
    }
    if (mc) {
      const c = await Threads.catatanHapus(env, url.searchParams.get('kode') ?? '');
      return html(halamanPesan(c ? `Data sambungan sudah dihapus pada ${c.at.slice(0, 10)}.` : 'Untuk menghapus data sambungan, cabut izin aplikasi aisign di pengaturan akun Anda; datanya langsung dihapus.'));
    }
    if (p === '/oauth/threads/hapus' || p === '/oauth/threads/delete') {
      const c = await Threads.catatanHapus(env, url.searchParams.get('kode') ?? '');
      return html(halamanPesan(c ? `Data sambungan Threads sudah dihapus pada ${c.at.slice(0, 10)}.` : 'Untuk menghapus data sambungan Threads, cabut izin aplikasi ini di pengaturan akun Threads Anda (Izin situs web); datanya langsung dihapus.'));
    }
    if (p === '/api/impor' && method === 'POST') { const r = await impor(request, env); return json(r.body, r.status); }
    if (method === 'POST' && request.headers.get('origin') && request.headers.get('origin') !== url.origin) return json({ error: 'origin' }, 403);
    if (p === '/api/masuk' && method === 'POST') {
      const b = await request.json().catch(() => ({}));
      try { return json({ ok: true }, 200, { 'set-cookie': await masuk(env, b) }); } catch (e) { return json({ error: String(e.message), ...(e.daftar ? { daftar: e.daftar } : {}) }, 401); }
    }
    const s = await sesi(env, request);
    if (p === '/api/keluar' && method === 'POST') {
      if (s) await env.STORE.delete(`aisign/sesi/${await sha256hex(s.tok)}.json`);
      return json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict` });
    }
    if (p.startsWith('/api/')) {
      if (!s) return json({ error: 'auth' }, 401);
      // Pusat autopost per bisnis (28 Des 2026): ringkasan tanpa kunci, pengaturan per bisnis, aplikasi LinkedIn
      if (p === '/api/pusat' && method === 'GET') {
        try { return json(await Pusat.ringkasan(env)); } catch (e) { console.log(JSON.stringify({ pusat: String(e?.message || e) })); return json({ error: 'server', detail: String(e?.message || e).slice(0, 200) }, 500); }
      }
      if (p === '/api/bisnis' && method === 'POST') {
        const b = await request.json().catch(() => ({}));
        try { return json({ ok: true, cfg: await Pusat.simpanCfg(env, String(b.id ?? ''), b.cfg) }); } catch (e) { return json({ error: String(e.message) }, 400); }
      }
      const ap = /^\/api\/(linkedin|pinterest|threads)\/aplikasi$/.exec(p);
      if (ap && method === 'POST') {
        try { await { linkedin: LI, pinterest: Pinterest, threads: Threads }[ap[1]].simpanAplikasi(env, await request.json().catch(() => ({}))); return json({ ok: true }); } catch (e) { return json({ error: String(e.message) }, 400); }
      }
      return json({ error: 'not_found' }, 404);
    }
    if (p === '/portal' || p === '/portal/') return s ? html(halamanPortal()) : Response.redirect(`${url.origin}/masuk`, 302);
    if (p === '/masuk' || p === '/masuk/' || p === '/') return s ? Response.redirect(`${url.origin}/portal`, 302) : html(halamanMasuk());
    return new Response('Tidak ditemukan', { status: 404 });
  },
  // Cron (wrangler.toml): pusat autopost per bisnis (slot yang sudah tiba), lalu perawatan token setiap penyedia.
  async scheduled(_event, env, ctx) {
    ctx.waitUntil((async () => {
      const hasil = await Pusat.tick(env).catch((e) => ({ galat: String(e?.message || e) }));
      const token = {};
      for (const [nama, A] of Object.entries(Pusat.ADAPTOR)) token[nama] = await A.rawatToken(env).catch((e) => String(e?.message || e));
      console.log(JSON.stringify({ pusat: hasil, token }));
    })());
  },
};

/* ─────────────────────────────────────────── Tampilan ─────────────────────────────────────────── */
const GAYA = `
:root{--bg:#070614;--ink:#f4f1ff;--muted:#b9b2d9;--a:#7c5cff;--b:#00d4ff;--c:#ff4fd8;--d:#ffd166;--glass:rgba(255,255,255,.07);--line:rgba(255,255,255,.14)}
*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:var(--bg);color:var(--ink);font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
canvas#langit{position:fixed;inset:0;width:100%;height:100%;z-index:0}
.lapis{position:relative;z-index:1}
.merek{font-weight:800;letter-spacing:.32em;font-size:13px;background:linear-gradient(90deg,var(--b),var(--a),var(--c),var(--d));-webkit-background-clip:text;background-clip:text;color:transparent;animation:kilau 6s linear infinite;background-size:300% 100%}
@keyframes kilau{to{background-position:300% 0}}
.kaca{background:var(--glass);border:1px solid var(--line);border-radius:22px;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);box-shadow:0 30px 80px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.12)}
input,button{font:inherit}
input{width:100%;padding:14px 16px;border-radius:14px;border:1px solid var(--line);background:rgba(0,0,0,.35);color:var(--ink);outline:none;transition:border .2s,box-shadow .2s}
input:focus{border-color:var(--b);box-shadow:0 0 0 4px rgba(0,212,255,.18)}
button.utama{width:100%;padding:14px;border:0;border-radius:14px;color:#0b0820;font-weight:800;cursor:pointer;background:linear-gradient(120deg,var(--b),var(--a) 45%,var(--c));background-size:200% 100%;transition:background-position .5s,transform .15s}
button.utama:hover{background-position:100% 0}button.utama:active{transform:scale(.98)}
.muted{color:var(--muted)}a{color:var(--b)}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;

const LANGIT = `
(()=>{const c=document.getElementById('langit'),x=c.getContext('2d');let W,H,D=Math.min(2,devicePixelRatio||1),m={x:-1e3,y:-1e3};
const warna=['#00d4ff','#7c5cff','#ff4fd8','#ffd166'];const P=[];
function ukur(){W=c.width=innerWidth*D;H=c.height=innerHeight*D}ukur();addEventListener('resize',ukur);
addEventListener('pointermove',e=>{m.x=e.clientX*D;m.y=e.clientY*D});
for(let i=0;i<110;i++)P.push({x:Math.random()*W,y:Math.random()*H,vx:(Math.random()-.5)*.35*D,vy:(Math.random()-.5)*.35*D,r:(Math.random()*2+.6)*D,c:warna[i%4]});
const O=[0,1,2,3].map(i=>({a:Math.random()*6.28,s:.0006+i*.0002,r:.28+i*.06,c:warna[i]}));
const diam=matchMedia('(prefers-reduced-motion: reduce)').matches;
function gambar(t){x.clearRect(0,0,W,H);
for(const o of O){const cx=W/2+Math.cos(o.a+t*o.s)*W*o.r*.6,cy=H/2+Math.sin(o.a+t*o.s*1.3)*H*o.r*.6;const g=x.createRadialGradient(cx,cy,0,cx,cy,Math.max(W,H)*.32);g.addColorStop(0,o.c+'55');g.addColorStop(1,'transparent');x.fillStyle=g;x.fillRect(0,0,W,H)}
for(const p of P){const dx=p.x-m.x,dy=p.y-m.y,d=Math.hypot(dx,dy);if(d<140*D){p.vx+=dx/d*.05;p.vy+=dy/d*.05}
p.vx*=.995;p.vy*=.995;p.x+=p.vx;p.y+=p.vy;if(p.x<0||p.x>W)p.vx*=-1;if(p.y<0||p.y>H)p.vy*=-1;
x.beginPath();x.arc(p.x,p.y,p.r,0,6.28);x.fillStyle=p.c;x.shadowColor=p.c;x.shadowBlur=12*D;x.fill()}
x.shadowBlur=0;for(let i=0;i<P.length;i++)for(let j=i+1;j<P.length;j++){const a=P[i],b=P[j],d=Math.hypot(a.x-b.x,a.y-b.y);if(d<110*D){x.strokeStyle='rgba(180,170,255,'+(1-d/(110*D))*.25+')';x.lineWidth=D*.6;x.beginPath();x.moveTo(a.x,a.y);x.lineTo(b.x,b.y);x.stroke()}}
if(!diam)requestAnimationFrame(gambar)}requestAnimationFrame(gambar)})();`;

function halamanPesan(teks) {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AISIGN</title><style>${GAYA}body{display:grid;place-items:center;min-height:100vh;padding:16px}</style></head><body><div class="kaca lapis" style="padding:28px;max-width:440px"><div class="merek">AISIGN</div><p>${teks.replace(/[<>&]/g, '')}</p><p><a href="/portal">Kembali ke portal</a></p></div></body></html>`;
}

export function halamanMasuk() {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AISIGN — Masuk</title><meta name="robots" content="noindex,nofollow"><style>${GAYA}
body{min-height:100vh;display:grid;place-items:center;padding:16px;overflow:hidden}
.kartu{width:min(420px,100%);padding:34px 28px;animation:muncul .9s cubic-bezier(.2,.8,.2,1)}
@keyframes muncul{from{opacity:0;transform:translateY(24px) scale(.97)}}
h1{font-size:30px;line-height:1.15;margin:14px 0 6px;font-weight:800}
.lingkar{width:64px;height:64px;border-radius:50%;margin-bottom:6px;background:conic-gradient(from 0deg,var(--b),var(--a),var(--c),var(--d),var(--b));animation:putar 8s linear infinite;display:grid;place-items:center}
.lingkar span{width:52px;height:52px;border-radius:50%;background:var(--bg);display:grid;place-items:center;font-weight:900;font-size:22px}
@keyframes putar{to{transform:rotate(360deg)}}.lingkar span{animation:putar 8s linear infinite reverse}
form{display:grid;gap:12px;margin-top:22px}label{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
#pesan{min-height:20px;font-size:14px;color:#ff9db8}
</style></head><body>
<canvas id="langit" aria-hidden="true"></canvas>
<main class="kaca kartu lapis">
<div class="lingkar" aria-hidden="true"><span>A</span></div>
<div class="merek">AISIGN</div>
<h1>Pusat promosi karya digital</h1>
<p class="muted" style="margin:0">Masuk dengan akun admin ulyah.com dan kode 2FA.</p>
<form id="f" autocomplete="on">
<div><label for="e">Email admin</label><input id="e" name="email" type="email" required autocomplete="username"></div>
<div><label for="s">Kata sandi</label><input id="s" name="password" type="password" required autocomplete="current-password"></div>
<div><label for="k">Kode 2FA</label><input id="k" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="6 angka" autocomplete="one-time-code"><small class="muted" style="display:block;margin-top:4px;font-size:12px">Login pertama: kosongkan kolom ini, lalu tekan Masuk untuk memasang 2FA.</small></div>
<div id="pesan" role="status" aria-live="polite"></div>
<button class="utama" type="submit">Masuk</button>
</form></main>
<script>${LANGIT}
const ALASAN={email:'Email tidak dikenali.',sandi:'Kata sandi salah.',kode_2fa:'Kode 2FA salah atau kedaluwarsa.',rate_limited:'Terlalu banyak percobaan, tunggu sebentar.','2fa_belum_ada':'Kunci 2FA belum tersedia di server.',input:'Lengkapi semua isian.'};
document.getElementById('f').addEventListener('submit',async ev=>{ev.preventDefault();const p=document.getElementById('pesan');p.textContent='Memeriksa…';
const b=Object.fromEntries(new FormData(ev.target));const r=await fetch('/api/masuk',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});
if(r.ok){location.href='/portal'}else{const j=await r.json().catch(()=>({}));if(j.daftar){p.innerHTML='';const t=document.createElement('div');t.innerHTML='<b>Pasang 2FA aisign</b><ol style="text-align:left;margin:8px 0;padding-left:20px"><li>Ketuk <a>Buka di aplikasi authenticator</a> (Google Authenticator, Microsoft Authenticator, 2FAS, dll.), atau salin kunci di bawah ke aplikasi itu sebagai entri baru bernama AISIGN.</li><li>Isi kode 6 angka dari entri AISIGN di kolom Kode 2FA, lalu tekan Masuk lagi.</li></ol><code style="user-select:all;word-break:break-all"></code><br><small>Kunci ini berlaku 15 menit sampai kode pertama dimasukkan.</small>';t.querySelector('code').textContent=j.daftar.secret;t.querySelector('a').href=j.daftar.uri;p.append(t);document.getElementById('k').value='';return}p.textContent=ALASAN[j.error]||'Gagal masuk ('+(j.error||r.status)+').'}});
</script></body></html>`;
}

export function halamanPortal() {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AISIGN — Portal</title><meta name="robots" content="noindex,nofollow"><style>${GAYA}
html,body{overflow-x:hidden}
header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:18px 16px 10px;max-width:1180px;margin:0 auto}
nav.menu{position:sticky;top:0;z-index:5;display:flex;gap:6px;overflow-x:auto;padding:8px 16px;max-width:1180px;margin:0 auto 12px;background:rgba(7,6,20,.82);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
nav.menu a,nav.menu button{flex:none;font-size:13px;padding:7px 12px}
main{max-width:1180px;margin:0 auto;padding:0 16px 80px;display:grid;grid-template-columns:minmax(0,1fr);gap:18px}
section{scroll-margin-top:64px}.gulir{overflow-x:auto;-webkit-overflow-scrolling:touch}
#atas{position:fixed;right:16px;bottom:16px;z-index:6;border-radius:99px;padding:10px 14px;display:none}
.galat{padding:16px;color:#ff9db8}
.tombol{border:1px solid var(--line);background:rgba(255,255,255,.06);color:var(--ink);padding:8px 14px;border-radius:12px;cursor:pointer;text-decoration:none;display:inline-block}
.tombol:hover{border-color:var(--b)}
.sambung{display:grid;gap:12px;padding:16px}.penyedia{border-top:1px solid var(--line);padding-top:12px;display:grid;gap:8px}.kepala{display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between}
.sambung summary{cursor:pointer}.langkah{margin:8px 0;padding-left:20px;display:grid;gap:4px;line-height:1.5}.sambung form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:10px;align-items:end;margin-top:10px}.sambung form label{display:grid;gap:4px}
.alamat{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;margin:8px 0}.alamat .kecil{flex:1 0 100%}.alamat code{overflow-wrap:anywhere;user-select:all;font-size:13px}.alamat .tombol{padding:4px 10px;font-size:12px}
.bisnis{padding:18px}.bisnis summary{cursor:pointer;display:flex;justify-content:space-between;gap:12px;align-items:center;list-style:none}
.bisnis summary::-webkit-details-marker{display:none}
.lencana{display:inline-block;padding:3px 10px;border-radius:99px;font-size:12px;background:rgba(255,255,255,.08);color:var(--muted)}
.lencana.on{background:rgba(0,212,255,.16);color:var(--b)}
table{width:100%;border-collapse:collapse;font-size:13px;margin-top:12px}th,td{text-align:left;padding:8px 6px;border-top:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:600}td input[type=number]{width:70px}td input[type=time]{width:auto}td input[type=text]{width:110px}
td input{padding:6px 8px;border-radius:10px}.kecil{font-size:12px;color:var(--muted)}
.peringatan{color:var(--d);font-size:13px}
.post{display:grid;grid-template-columns:1fr auto;gap:10px;padding:8px 0;border-top:1px solid var(--line);font-size:13px}
</style></head><body>
<canvas id="langit" aria-hidden="true"></canvas>
<header class="lapis"><div><div class="merek">AISIGN</div><div class="muted" style="font-size:13px">Pusat autopost semua bisnis p2nshooter · setiap bisnis terpisah</div></div>
<div style="display:flex;gap:8px"><button class="tombol" id="keluar">Keluar</button></div></header>
<nav class="menu lapis" aria-label="Bagian portal"><a class="tombol" href="#sambungan">Sambungan</a><a class="tombol" href="#bagianJatah">Jatah</a><a class="tombol" href="#daftar">Bisnis</a><button class="tombol" id="muatUlang" type="button">Muat ulang</button></nav>
<main class="lapis">
<section class="kaca sambung" id="sambungan">Memuat…</section>
<section class="kaca" id="bagianJatah" style="padding:16px"><h2 style="margin:0 0 6px;font-size:18px">Jatah posting per media sosial</h2><div id="jatah" class="kecil">Memuat…</div></section>
<section id="daftar" style="display:grid;gap:14px"></section>
<div id="pesan" class="muted" role="status" aria-live="polite"></div>
</main>
<button class="tombol kaca" id="atas" type="button" aria-label="Kembali ke atas">↑ Atas</button>
<script>${LANGIT}
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let data=null;
async function muat(){const sb=document.getElementById('sambungan');if(!data)sb.textContent='Memuat…';
const henti=new AbortController();const waktu=setTimeout(()=>henti.abort(),30000);
try{const r=await fetch('/api/pusat',{signal:henti.signal,cache:'no-store'});if(r.status===401){location.href='/masuk';return}
const j=await r.json().catch(()=>null);if(!r.ok||!j||!j.bisnis)throw new Error(j&&j.detail?j.detail:'server menjawab '+r.status);data=j;gambar()}
catch(e){const pesan=e.name==='AbortError'?'Server terlalu lama menjawab.':'Gagal memuat: '+e.message;
if(!data){sb.innerHTML='<span class="galat"></span> <button class="tombol" type="button">Coba lagi</button>';sb.querySelector('.galat').textContent=pesan;sb.querySelector('button').onclick=muat;document.getElementById('jatah').textContent='—'}
else document.getElementById('pesan').textContent=pesan}
finally{clearTimeout(waktu)}}
const PENYEDIA={
linkedin:{nama:'LinkedIn',isian:[['client_id','Client ID'],['client_secret','Client Secret']],langkah:['Buka linkedin.com/developers → My apps → aplikasi Anda → Auth. Alamat di bawah harus ada di Authorized redirect URLs.','Salin Client ID dan Client Secret ke sini, Simpan, lalu tekan Sambungkan LinkedIn.'],alamat:[['Redirect URL','/oauth/linkedin/callback']]},
threads:{nama:'Threads',isian:[['id','ID aplikasi Threads'],['rahasia','Secret aplikasi Threads']],langkah:['Buka developers.facebook.com → aplikasi Anda → Kasus penggunaan → Akses API Threads → Pengaturan. Tempelkan tiga alamat di bawah, lalu Simpan.','Peran aplikasi → Peran → Tambahkan Orang → Threads Tester, isi nama akun Threads Anda. Terima undangannya di Threads: Pengaturan akun → Izin situs web.','Salin ID dan secret aplikasi Threads (di halaman Pengaturan tadi) ke sini, Simpan, lalu tekan Sambungkan Threads.'],alamat:[['Callback URL pengalihan','/oauth/threads/callback'],['Callback URL pencabutan izin','/oauth/threads/uninstall'],['Callback URL penghapusan data','/oauth/threads/hapus']]},
instagram:{nama:'Instagram',isian:[],sambung:'oauth',rahasia:['INSTAGRAM_ACCESS_TOKEN','INSTAGRAM_APP_ID','INSTAGRAM_APP_SECRET','INSTAGRAM_USER_ID (boleh kosong)'],langkah:['Kunci Instagram diisi lewat secret GitHub, bukan di sini: github.com/p2nshooter/aisign → Settings → Secrets and variables → Actions → New repository secret. Pakai nama persis di bawah.','Paling mudah: buat token di developers.facebook.com → aplikasi aisign → Instagram → Penyiapan API, langkah 2 (Buat token akses), lalu tempel sebagai INSTAGRAM_ACCESS_TOKEN.','Setelah secret diisi, jalankan ulang workflow Deploy aisign.my.id di tab Actions supaya kuncinya terpasang.','Bila memakai tombol Sambungkan Instagram, alamat di bawah harus terdaftar sebagai URL pengalihan OAuth di pengaturan Instagram aplikasi aisign.'],alamat:[['URL pengalihan OAuth','/oauth/instagram/callback'],['Callback pencabutan izin','/oauth/instagram/uninstall'],['Callback penghapusan data','/oauth/instagram/delete']]},
facebook:{nama:'Halaman Facebook',isian:[],sambung:false,rahasia:['FACEBOOK_PAGE_ACCESS_TOKEN','FACEBOOK_PAGE_ID','FACEBOOK_APP_ID','FACEBOOK_APP_SECRET'],langkah:['Kunci Halaman Facebook diisi lewat secret GitHub: github.com/p2nshooter/aisign → Settings → Secrets and variables → Actions → New repository secret. Pakai nama persis di bawah.','Token Halaman: developers.facebook.com/tools/explorer → pilih aplikasi aisign → Dapatkan Token Akses Halaman, izin pages_manage_posts dan pages_read_engagement → pilih Halamannya. Perpanjang di Access Token Debugger supaya tidak kedaluwarsa.','Setelah secret diisi, jalankan ulang workflow Deploy aisign.my.id di tab Actions supaya kuncinya terpasang.'],alamat:[['Callback pencabutan izin','/oauth/facebook/uninstall'],['Callback penghapusan data','/oauth/facebook/delete']]},
pinterest:{nama:'Pinterest',isian:[['id','ID aplikasi Pinterest'],['rahasia','Secret aplikasi Pinterest']],langkah:['Buka developers.pinterest.com → My apps → aplikasi Anda. Redirect URI di bawah harus terdaftar di sana.','Salin App ID dan App secret key ke sini, Simpan, lalu tekan Sambungkan Pinterest.','Selama aplikasinya masih Trial access, pin hanya terlihat oleh akun Anda sendiri. Agar tampil untuk umum, minta Standard access di halaman aplikasi itu.'],alamat:[['Redirect URI','https://xaa.es/pinterest/callback']]}};
const BUKA={};
function sambungan(){return Object.entries(PENYEDIA).map(([p,P])=>{const k=data[p]||{};const habis=k.expires_at?new Date(k.expires_at):null;const lewat=habis&&habis<Date.now();const tgl=habis?habis.toLocaleDateString('id-ID'):'';
const ket=!k.aplikasi?(P.rahasia?'secret GitHub belum diisi':'ID dan secret aplikasi belum diisi'):!k.tersambung?'siap disambungkan':lewat?'sambungan habis '+tgl:'tersambung'+(k.perbarui?' · diperbarui otomatis':habis?' sampai '+tgl:'');
const ingat=k.tersambung&&habis&&!lewat&&!k.perbarui&&habis-Date.now()<7*864e5?'<div class="peringatan">⚠ Sambungkan ulang '+P.nama+' sebelum '+tgl+'</div>':'';
return '<div class="penyedia"><div class="kepala"><div><b>'+P.nama+'</b> <span class="lencana'+(k.tersambung&&!lewat?' on':'')+'">'+ket+'</span></div>'+(k.aplikasi&&P.sambung!==false&&(P.sambung!=='oauth'||k.oauth)?'<a class="tombol" href="/oauth/'+p+'/mulai">'+(k.tersambung?'Sambungkan ulang':'Sambungkan '+P.nama)+'</a>':'')+'</div>'+ingat+
(k.halaman?'<div class="kecil">Halaman: '+esc(k.halaman)+'</div>':'')+'<details data-p="'+p+'"'+((p in BUKA?BUKA[p]:!k.aplikasi)?' open':'')+'><summary class="kecil">'+(P.rahasia?'Cara mengisi kunci (secret GitHub)':k.aplikasi?'Ganti ID dan secret aplikasi':'Isi ID dan secret aplikasi')+'</summary><ol class="kecil langkah">'+P.langkah.map(x=>'<li>'+x+'</li>').join('')+'</ol>'+
(P.alamat||[]).map(([n,a])=>{const u=a[0]==='/'?location.origin+a:a;return '<div class="alamat"><span class="kecil">'+n+'</span><code>'+u+'</code><button class="tombol" type="button" data-salin="'+u+'">Salin</button></div>'}).join('')+
(P.rahasia?'<div class="kecil">Nama secret:</div>'+P.rahasia.map(n=>'<div class="alamat"><code>'+esc(n)+'</code></div>').join(''):'')+(P.isian.length?'<form data-aplikasi="'+p+'" autocomplete="off">'+P.isian.map(([n,l],i)=>'<label class="kecil">'+l+'<input name="'+n+'" required autocomplete="off" spellcheck="false"'+(i?' type="password"':'')+'></label>').join('')+'<button class="tombol">Simpan</button></form>':'')+'</details></div>'}).join('')}
function gambar(){document.getElementById('sambungan').innerHTML='<h2 style="margin:0;font-size:18px">Sambungan media sosial</h2>'+sambungan();
document.getElementById('jatah').innerHTML='<div class="gulir"><table><tr><th>Media</th><th>Jatah bawaan</th><th>Batas</th><th>Sumber</th></tr>'+Object.values(data.platform).map(p=>'<tr><td>'+esc(p.nama)+(p.adapter?'':' <span class="lencana">belum dipindah</span>')+'</td><td>'+p.jatah+' '+esc(p.satuan)+'</td><td>'+p.maks+'</td><td>'+esc(p.sumber)+'</td></tr>').join('')+'</table></div>';
document.getElementById('daftar').innerHTML=data.bisnis.map(b=>'<details class="kaca bisnis" data-b="'+b.id+'"><summary><div><b>'+esc(b.nama)+'</b> <span class="kecil">· repo '+esc(b.repo)+(b.situs.length?' · '+esc(b.situs.join(', ')):'')+'</span><div class="kecil">'+esc(b.ringkas)+'</div></div><div><span class="lencana'+(b.aktif?' on':'')+'">'+(b.aktif?'menyala':'mati')+'</span> <span class="lencana">'+b.kanal.length+' kanal · '+b.konten+' konten</span></div></summary>'+
(b.kanal.length?'<label style="display:block;margin-top:12px"><input type="checkbox" data-f="aktif" '+(b.aktif?'checked':'')+'> Bisnis ini menyala</label><div class="gulir"><table><tr><th>Kanal</th><th>Nyala</th><th>Jatah/hari</th><th>Jam WIB</th><th>Halaman / papan</th></tr>'+b.kanal.map(k=>'<tr data-k="'+k.id+'"><td>'+esc(k.akun)+'<div class="kecil">'+esc(k.platform)+(k.adaptor?'':' · belum dipindah ke aisign')+(k.catatan?' · '+esc(k.catatan):'')+'</div></td><td><input type="checkbox" data-f="aktif" '+(k.aktif?'checked':'')+'></td><td><input type="number" min="0" max="'+k.maks+'" data-f="jatah" value="'+k.jatah+'"></td><td><input type="time" data-f="mulai" value="'+esc(k.mulai)+'"> – <input type="time" data-f="selesai" value="'+esc(k.selesai)+'"></td><td>'+({linkedin:1,pinterest:1}[k.platform]?'<input type="text" inputmode="numeric" data-f="org" value="'+esc(k.org)+'" placeholder="'+(k.platform==='linkedin'?'kosong = profil':'kosong = papan pertama')+'" aria-label="'+(k.platform==='linkedin'?'ID halaman LinkedIn':'ID papan Pinterest')+'">':'—')+'</td></tr>').join('')+'</table></div><div style="margin-top:10px"><button class="tombol" data-simpan="'+b.id+'">Simpan '+esc(b.nama)+'</button></div>'+
'<h3 style="font-size:14px;margin:14px 0 4px">Riwayat 7 hari</h3>'+(b.riwayat.length?b.riwayat.map(x=>'<div class="post"><div><span class="kecil">'+new Date(x.at).toLocaleString('id-ID')+' · '+esc(x.kanal)+'</span> '+esc(x.status)+(x.galat?': '+esc(x.galat):'')+'</div><div>'+(x.url?'<a href="'+esc(x.url)+'" target="_blank" rel="noopener">Lihat</a>':'')+'</div></div>').join(''):'<div class="kecil">Belum ada posting.</div>'):'<div class="kecil" style="margin-top:10px">Belum ada kanal media sosial untuk bisnis ini.</div>')+'</details>').join('');
document.querySelectorAll('[data-simpan]').forEach(t=>t.onclick=async()=>{const el=document.querySelector('details[data-b="'+t.dataset.simpan+'"]');const cfg={aktif:el.querySelector(':scope > label [data-f=aktif]').checked,kanal:{}};
el.querySelectorAll('tr[data-k]').forEach(tr=>{const o={};tr.querySelectorAll('[data-f]').forEach(i=>{o[i.dataset.f]=i.type==='checkbox'?i.checked:i.type==='number'?Number(i.value):i.value});cfg.kanal[tr.dataset.k]=o});
const r=await fetch('/api/bisnis',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:t.dataset.simpan,cfg})});document.getElementById('pesan').textContent=r.ok?'Tersimpan.':'Gagal menyimpan.';const buka=t.dataset.simpan;await muat();const d=document.querySelector('details[data-b="'+buka+'"]');if(d)d.open=true});
document.querySelectorAll('details[data-p]').forEach(d=>d.ontoggle=()=>{BUKA[d.dataset.p]=d.open});
document.querySelectorAll('[data-salin]').forEach(t=>t.onclick=async()=>{try{await navigator.clipboard.writeText(t.dataset.salin);t.textContent='Tersalin'}catch{const r=document.createRange();r.selectNodeContents(t.previousElementSibling);const s=getSelection();s.removeAllRanges();s.addRange(r);t.textContent='Pilih, lalu salin'}setTimeout(()=>{t.textContent='Salin'},2500)});
document.querySelectorAll('form[data-aplikasi]').forEach(fa=>fa.onsubmit=async ev=>{ev.preventDefault();const p=fa.dataset.aplikasi,P=PENYEDIA[p],t=fa.querySelector('button');t.disabled=true;
const r=await fetch('/api/'+p+'/aplikasi',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(fa)))}).catch(()=>null);t.disabled=false;
if(!r||!r.ok){document.getElementById('pesan').textContent='';fa.querySelector('.peringatan')?.remove();fa.insertAdjacentHTML('beforeend','<div class="peringatan" role="alert">'+(r&&r.status===401?'Sesi habis, masuk lagi.':r?'ID berupa angka dan secret disalin utuh tanpa spasi. Periksa lagi isiannya.':'Tidak ada jawaban dari server, coba lagi.')+'</div>');return}
delete BUKA[p];document.getElementById('pesan').textContent='Kunci '+P.nama+' tersimpan. Tekan Sambungkan '+P.nama+'.';muat()})}
document.getElementById('muatUlang').onclick=()=>{document.getElementById('pesan').textContent='';muat()};
const atas=document.getElementById('atas');atas.onclick=()=>scrollTo({top:0,behavior:'smooth'});addEventListener('scroll',()=>{atas.style.display=scrollY>400?'block':'none'},{passive:true});
document.getElementById('keluar').onclick=async()=>{await fetch('/api/keluar',{method:'POST'});location.href='/masuk'};
const baru=new URLSearchParams(location.search).get('tersambung');if(PENYEDIA[baru]){document.getElementById('pesan').textContent=PENYEDIA[baru].nama+' tersambung.';history.replaceState(null,'','/portal')}
muat();
</script></body></html>`;
}
