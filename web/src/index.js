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
export const AKUN = ['axtodigital', 'KPinisi', 'Flagship_2026'];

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
    authorize: 'https://threads.net/oauth/authorize',
    token: 'https://graph.threads.net/oauth/access_token',
    scope: 'threads_basic,threads_content_publish',
    redirect: (origin) => `${origin}/oauth/threads/callback`,
    client: (k) => ({ id: k.threads?.app_id, secret: k.threads?.app_secret }),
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

async function kunciState(env) { const k = await readJSON(env.STORE, 'private/social-credentials.json'); return { k, rahasia: await sha256hex(`aisign-state|${k?.pinterest?.app_secret ?? ''}|${k?.threads?.app_secret ?? ''}`) }; }

async function oauthMulai(env, p, url) {
  const P = PENYEDIA[p];
  const { k, rahasia } = await kunciState(env);
  const c = P?.client(k ?? {});
  if (!c?.id) return json({ error: 'kunci_belum_ada' }, 400);
  const kembali = url.searchParams.get('kembali');
  const isi = b64u(enc.encode(JSON.stringify({ p, kembali: kembali && kembaliSah(kembali) ? kembali : null, ts: Date.now() })));
  const state = `${isi}.${await hmac(rahasia, isi)}`;
  // LinkedIn: izin halaman organisasi hanya diminta bila ada merek yang memposting atas nama halaman (LinkedIn menolak izin yang belum disetujui untuk aplikasinya)
  const scope = p === 'linkedin' && LI.pakaiHalaman(await LI.bacaCfg(env)) ? `${P.scope} w_organization_social` : P.scope;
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
  const c = P.client(k ?? {});
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: P.redirect(url.origin) });
  const headers = { 'content-type': 'application/x-www-form-urlencoded' };
  if (P.basicAuth) headers.authorization = `Basic ${btoa(`${c.id}:${c.secret}`)}`;
  else { body.set('client_id', c.id); body.set('client_secret', c.secret); }
  const r = await fetchImpl(P.token, { method: 'POST', headers, body });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token) return html(halamanPesan(`Penukaran kode gagal (${r.status}).`));
  await putJSON(env.STORE, `private/oauth/${p}.json`, { access_token: t.access_token, refresh_token: t.refresh_token ?? null, scope: t.scope ?? P.scope, expires_at: t.expires_in ? Date.now() + t.expires_in * 1000 : null, user_id: t.user_id ?? null, ...(p === 'linkedin' ? { sub: await LI.ambilSub(fetchImpl, t.access_token) } : {}), at: new Date().toISOString() });
  if (st.kembali) return Response.redirect(st.kembali, 302);
  return Response.redirect(`${url.origin}/portal?tersambung=${p}`, 302);
}

import { impor } from './impor.js';
import * as LI from './linkedin.js';

/* ─────────────────────────────────────────── Router ─────────────────────────────────────────── */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;
    const method = request.method;
    // autopost hub only (owner, 22 Dec 2026): the homepage is the admin sign-in with 2FA; nothing else is public
    if (p === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } });
    let m = /^\/oauth\/(pinterest|threads|linkedin)\/(mulai|callback)$/.exec(p);
    if (m) {
      if (m[2] === 'mulai') { if (!(await sesi(env, request))) return Response.redirect(`${url.origin}/masuk`, 302); return oauthMulai(env, m[1], url); }
      return oauthCallback(env, m[1], url);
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
      if (p === '/api/status') {
        const status = Object.fromEntries(await Promise.all(AKUN.map(async (a) => [a, await readJSON(env.STORE, `aisign/status/${a}.json`)])));
        for (const v of Object.values(status)) if (v) delete v.milikMesin;
        const oauth = Object.fromEntries(await Promise.all(Object.keys(PENYEDIA).map(async (k) => { const o = await readJSON(env.STORE, `private/oauth/${k}.json`); return [k, o ? { tersambung: true, at: o.at, expires_at: o.expires_at } : { tersambung: false }]; })));
        return json({ status, jeda: (await readJSON(env.STORE, 'aisign/cfg/jeda.json')) ?? {}, oauth });
      }
      if (p === '/api/riwayat') {
        const akun = url.searchParams.get('akun');
        if (!AKUN.includes(akun)) return json({ error: 'akun' }, 400);
        const hari = [];
        for (let i = 0; i < 7; i += 1) {
          const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
          const h = await readJSON(env.STORE, `aisign/riwayat/${akun}/${d}.json`);
          if (h) hari.push(h);
        }
        return json({ akun, hari });
      }
      if (p === '/api/linkedin' && method === 'GET') return json(await LI.ringkasan(env));
      if (p === '/api/linkedin' && method === 'POST') {
        const b = await request.json().catch(() => ({}));
        await LI.simpanCfg(env, LI.rapikan(b, await LI.bacaCfg(env)));
        return json({ ok: true, cfg: await LI.bacaCfg(env) });
      }
      if (p === '/api/linkedin/aplikasi' && method === 'POST') {
        try { await LI.simpanAplikasi(env, await request.json().catch(() => ({}))); return json({ ok: true }); } catch (e) { return json({ error: String(e.message) }, 400); }
      }
      if (p === '/api/linkedin/kirim' && method === 'POST') {
        const b = await request.json().catch(() => ({}));
        try { return json({ ok: true, hasil: await LI.kirimSekarang(env, String(b.merek ?? ''), String(b.id ?? '')) }); } catch (e) { return json({ error: String(e.message) }, 400); }
      }
      if (p === '/api/jeda' && method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const cur = (await readJSON(env.STORE, 'aisign/cfg/jeda.json')) ?? {};
        const kunci = b.akun === 'semua' ? 'semua' : AKUN.includes(b.akun) ? b.akun : null;
        if (!kunci) return json({ error: 'akun' }, 400);
        cur[kunci] = Boolean(b.jeda);
        await putJSON(env.STORE, 'aisign/cfg/jeda.json', cur);
        return json({ ok: true, jeda: cur });
      }
      return json({ error: 'not_found' }, 404);
    }
    if (p === '/portal' || p === '/portal/') return s ? html(halamanPortal()) : Response.redirect(`${url.origin}/masuk`, 302);
    if (p === '/masuk' || p === '/masuk/' || p === '/') return s ? Response.redirect(`${url.origin}/portal`, 302) : html(halamanMasuk());
    return new Response('Tidak ditemukan', { status: 404 });
  },
  // Cron (wrangler.toml): posting LinkedIn harian yang jamnya tiba, lalu perawatan token.
  async scheduled(_event, env, ctx) {
    ctx.waitUntil((async () => {
      const hasil = await LI.tick(env).catch((e) => ({ galat: String(e?.message || e) }));
      const token = await LI.rawatToken(env).catch((e) => String(e?.message || e));
      console.log(JSON.stringify({ linkedin: hasil, token }));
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
header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 16px;max-width:1180px;margin:0 auto}
main{max-width:1180px;margin:0 auto;padding:0 16px 48px;display:grid;gap:18px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px}
.akun{padding:20px;transition:transform .25s,box-shadow .25s}.akun:hover{transform:translateY(-4px);box-shadow:0 36px 90px rgba(124,92,255,.25)}
.atas{display:flex;align-items:center;gap:14px}
.cincin{--n:0;width:74px;height:74px;border-radius:50%;background:conic-gradient(var(--b) calc(var(--n)*1%),rgba(255,255,255,.1) 0);display:grid;place-items:center;flex:none;transition:--n 1s}
.cincin b{width:60px;height:60px;border-radius:50%;background:#0d0b22;display:grid;place-items:center;font-size:15px}
.fase{display:inline-block;padding:3px 10px;border-radius:99px;font-size:12px;background:rgba(0,212,255,.14);color:var(--b);margin-top:4px}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;font-size:13px;margin:14px 0 0}dt{color:var(--muted)}dd{margin:0;text-align:right}
.galat{color:#ff9db8;font-size:12px;margin-top:8px;word-break:break-word}
.tombol{border:1px solid var(--line);background:rgba(255,255,255,.06);color:var(--ink);padding:8px 14px;border-radius:12px;cursor:pointer}
.tombol:hover{border-color:var(--b)}
.riwayat{padding:20px}.tab{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
.tab button[aria-pressed=true]{background:linear-gradient(120deg,var(--b),var(--a));color:#0b0820;border:0}
.post{display:grid;grid-template-columns:1fr auto;gap:10px;padding:12px 0;border-top:1px solid var(--line);font-size:14px}
.post pre{white-space:pre-wrap;margin:0;font-family:inherit;color:#e9e6ff}.post time{color:var(--muted);font-size:12px}
.sambung{display:flex;gap:10px;flex-wrap:wrap}.sambung a{text-decoration:none}
.li-baris{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;margin:12px 0}
.li-kartu{border:1px solid var(--line);border-radius:16px;padding:14px;display:grid;gap:8px}
.li-kartu img{width:100%;border-radius:10px;border:1px solid var(--line)}
.li-kartu pre{white-space:pre-wrap;margin:0;font-family:inherit;font-size:13px;max-height:220px;overflow:auto;color:#e9e6ff}
.li-form{display:flex;gap:10px;flex-wrap:wrap;align-items:center;font-size:14px}.li-form input[type=text],.li-form input[type=time],.li-form input[type=password]{width:auto;padding:8px 10px}
.peringatan{color:var(--d);font-size:13px}
</style></head><body>
<canvas id="langit" aria-hidden="true"></canvas>
<header class="lapis"><div><div class="merek">AISIGN</div><div class="muted" style="font-size:13px">Autopost NFT axto.io &amp; OpenSea · 17 posting/hari per akun</div></div>
<div style="display:flex;gap:8px"><button class="tombol" id="jedaSemua">Jeda semua</button><button class="tombol" id="keluar">Keluar</button></div></header>
<main class="lapis">
<section class="grid" id="kartu" aria-live="polite"></section>
<section class="kaca sambung" style="padding:16px" id="oauth"></section>
<section class="kaca riwayat" id="li"><h2 style="margin:0 0 10px;font-size:18px">LinkedIn otomatis — axto.dev &amp; xaa.es</h2><div id="liIsi" class="muted">Memuat…</div></section>
<section class="kaca riwayat"><h2 style="margin:0 0 10px;font-size:18px">Riwayat posting (7 hari)</h2><div class="tab" id="tab"></div><div id="daftar" class="muted">Memuat…</div></section>
</main>
<script>${LANGIT}
const AKUN=${JSON.stringify(AKUN)};let aktif=AKUN[0],data=null;
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const FASE={bio:'Memperbarui BIO','berhenti-ikuti':'Berhenti mengikuti',bersihkan:'Membersihkan posting lama',posting:'Posting aktif'};
async function muat(){const r=await fetch('/api/status');if(r.status===401){location.href='/masuk';return}data=await r.json();gambarKartu();gambarOauth()}
function gambarKartu(){document.getElementById('kartu').innerHTML=AKUN.map(a=>{const s=data.status[a]||{};const n=Math.round(((s.hariIni||0)/17)*100);const j=data.jeda[a];
return '<article class="kaca akun"><div class="atas"><div class="cincin" style="--n:'+n+'"><b>'+(s.hariIni||0)+'/17</b></div><div><div style="font-weight:800;font-size:18px">@'+esc(s.username||a)+'</div><span class="fase">'+esc(j?'Dijeda':FASE[s.fase]||'Menunggu putaran pertama')+'</span></div></div>'+
'<dl><dt>Posting lama dihapus</dt><dd>'+(s.dihapus||0)+'</dd><dt>Berhenti mengikuti</dt><dd>'+(s.berhentiIkuti||0)+'</dd><dt>Total posting mesin</dt><dd>'+(s.totalPosting||0)+'</dd><dt>Posting berikutnya</dt><dd>'+(s.berikutnya?new Date(s.berikutnya).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'}):'-')+'</dd><dt>BIO</dt><dd>'+(s.bio?.ok?'✓ diperbarui':s.bio?'✗':'-')+'</dd></dl>'+
(s.perluTindakanPemilik?'<div class="galat" style="color:var(--d)">⚠ '+esc(s.perluTindakanPemilik)+'</div>':'')+(s.galatTerakhir?'<div class="galat">'+esc(s.galatTerakhir.galat)+'</div>':'')+(s.bersihkanGalat?'<div class="galat">Pembersihan: '+esc(s.bersihkanGalat)+'</div>':'')+
'<div style="margin-top:12px"><button class="tombol" data-jeda="'+a+'">'+(j?'Lanjutkan':'Jeda akun ini')+'</button></div></article>'}).join('');
document.querySelectorAll('[data-jeda]').forEach(b=>b.onclick=()=>jeda(b.dataset.jeda,!data.jeda[b.dataset.jeda]));
document.getElementById('jedaSemua').textContent=data.jeda.semua?'Lanjutkan semua':'Jeda semua'}
function gambarOauth(){document.getElementById('oauth').innerHTML='<strong style="margin-right:6px">Sambungan:</strong>'+Object.entries(data.oauth).map(([k,v])=>'<a class="tombol" href="/oauth/'+k+'/mulai">'+k[0].toUpperCase()+k.slice(1)+(v.tersambung?' ✓':' — sambungkan')+'</a>').join('')}
async function jeda(akun,nilai){await fetch('/api/jeda',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({akun,jeda:nilai})});muat()}
document.getElementById('jedaSemua').onclick=()=>jeda('semua',!data?.jeda?.semua);
document.getElementById('keluar').onclick=async()=>{await fetch('/api/keluar',{method:'POST'});location.href='/masuk'};
function gambarTab(){document.getElementById('tab').innerHTML=AKUN.map(a=>'<button class="tombol" aria-pressed="'+(a===aktif)+'" data-a="'+a+'">@'+a+'</button>').join('');document.querySelectorAll('#tab button').forEach(b=>b.onclick=()=>{aktif=b.dataset.a;gambarTab();riwayat()})}
async function riwayat(){const r=await fetch('/api/riwayat?akun='+encodeURIComponent(aktif));const j=await r.json();const p=j.hari.flatMap(h=>h.posting.slice().reverse());
document.getElementById('daftar').innerHTML=p.length?p.map(x=>'<div class="post"><div><time>'+new Date(x.at).toLocaleString('id-ID')+'</time><pre>'+esc(x.teks)+'</pre></div><div><a href="'+esc(x.url)+'" target="_blank" rel="noopener">Lihat di X</a></div></div>').join(''):'<p class="muted">Belum ada posting dari mesin untuk akun ini.</p>'}
async function muatLi(){const r=await fetch('/api/linkedin');if(!r.ok)return;const d=await r.json();const c=d.cfg;const el=document.getElementById('liIsi');el.classList.remove('muted');
const sb=d.sambungan;const habis=sb.expires_at?new Date(sb.expires_at):null;
let h='<div class="li-form"><label><input type="checkbox" id="liAktif" '+(c.aktif?'checked':'')+'> Posting otomatis menyala</label>'+
'<span class="muted">Sambungan: '+(sb.tersambung?'LinkedIn ✓'+(habis?' sampai '+habis.toLocaleDateString('id-ID'):''):'belum')+'</span> <a class="tombol" href="/oauth/linkedin/mulai">'+(sb.tersambung?'Sambungkan ulang':'Sambungkan LinkedIn')+'</a></div>';
if(sb.tersambung&&habis&&!sb.perbarui&&habis-Date.now()<7*864e5)h+='<div class="peringatan">⚠ Sambungan LinkedIn habis '+habis.toLocaleDateString('id-ID')+'. Sambungkan ulang agar posting tetap jalan.</div>';
if(!d.aplikasi.ada)h+='<form class="li-form" id="liApp" style="margin-top:10px"><span>Aplikasi LinkedIn:</span><input type="text" name="client_id" placeholder="Client ID" required><input type="password" name="client_secret" placeholder="Client Secret" required autocomplete="off"><button class="tombol" type="submit">Simpan</button></form>';
h+='<div class="li-baris">'+d.hariIni.map(m=>'<div class="li-kartu"><div class="li-form"><b>'+esc(m.nama)+'</b><label><input type="checkbox" data-m="'+m.merek+'" data-k="aktif" '+(m.aktif?'checked':'')+'> aktif</label><label>jam WIB <input type="time" data-m="'+m.merek+'" data-k="jam" value="'+esc(m.jam)+'"></label><label>ID halaman <input type="text" data-m="'+m.merek+'" data-k="org" value="'+esc(c.merek[m.merek].org)+'" placeholder="kosong = profil" size="10"></label></div>'+
(m.masalah?'<div class="peringatan">'+esc(m.masalah)+'</div>':'')+(m.post?'<div class="muted" style="font-size:12px">Posting hari ini · '+esc(m.post.id)+'</div><img src="'+esc(m.post.gambar)+'" alt="" loading="lazy"><pre>'+esc(m.post.teks)+'</pre><div><button class="tombol" data-kirim="'+m.merek+'" data-id="'+esc(m.post.id)+'">Posting sekarang</button></div>':'<div class="muted">Semua posting merek ini dimatikan.</div>')+'</div>').join('')+'</div>';
h+='<div style="margin-top:6px"><button class="tombol" id="liSimpan">Simpan pengaturan</button> <span id="liPesan" class="muted"></span></div>';
h+='<h3 style="font-size:15px;margin:16px 0 6px">Riwayat LinkedIn (14 hari)</h3>'+(d.riwayat.length?d.riwayat.map(x=>'<div class="post"><div><time>'+new Date(x.at).toLocaleString('id-ID')+' · '+esc(x.merek)+' · '+esc(x.jenis)+'</time><pre>'+esc(x.post)+' — '+esc(x.status)+(x.galat?': '+esc(x.galat):'')+'</pre></div><div>'+(x.url?'<a href="'+esc(x.url)+'" target="_blank" rel="noopener">Lihat di LinkedIn</a>':'')+'</div></div>').join(''):'<div class="muted">Belum ada posting LinkedIn.</div>');
el.innerHTML=h;
document.getElementById('liSimpan').onclick=async()=>{const merek={};document.querySelectorAll('[data-m]').forEach(i=>{merek[i.dataset.m]=merek[i.dataset.m]||{};merek[i.dataset.m][i.dataset.k]=i.type==='checkbox'?i.checked:i.value});
const r=await fetch('/api/linkedin',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({aktif:document.getElementById('liAktif').checked,merek})});document.getElementById('liPesan').textContent=r.ok?'Tersimpan.':'Gagal menyimpan.';muatLi()};
const fa=document.getElementById('liApp');if(fa)fa.onsubmit=async ev=>{ev.preventDefault();const r=await fetch('/api/linkedin/aplikasi',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(fa)))});document.getElementById('liPesan').textContent=r.ok?'Aplikasi tersimpan.':'Gagal menyimpan aplikasi.';muatLi()};
document.querySelectorAll('[data-kirim]').forEach(b=>b.onclick=async()=>{if(!confirm('Posting ini akan terbit sekarang di LinkedIn dan terlihat publik. Lanjutkan?'))return;b.disabled=true;const r=await fetch('/api/linkedin/kirim',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({merek:b.dataset.kirim,id:b.dataset.id})});const j=await r.json().catch(()=>({}));
document.getElementById('liPesan').textContent=r.ok?(j.hasil.status==='terbit'?'Terbit di LinkedIn.':'Gagal: '+(j.hasil.galat||'')):'Gagal: '+(j.error||r.status);muatLi()})}
gambarTab();muat();riwayat();muatLi();setInterval(muat,60000);
</script></body></html>`;
}
