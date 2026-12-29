/**
 * aisign.my.id — pusat autopost semua situs (pemilik, 29 Nov – 28 Des 2026). Tampilan: halaman.js + public/aset/.
 *
 * - Beranda: masuk admin + 2FA. Akunnya milik aisign sendiri (secret ADMIN_EMAIL / ADMIN_PASSWORD); kunci 2FA khusus aisign di R2
 *   privat. Delapan kali gagal dari alamat yang sama → ditutup 15 menit.
 * - Portal: ringkasan, jadwal, halaman setiap situs, riwayat, sambungan (pusat.js, bisnis.js).
 * - OAuth per situs: /oauth/<platform>/mulai?bisnis=<id> → izin → token di R2 privat private/oauth/<platform>/<bisnis>.json. Callback
 *   Pinterest terdaftar di xaa.es/pinterest/callback; xaa.es meneruskannya ke /oauth/pinterest/callback di sini.
 * - /media/<bisnis>/<berkas>: gambar promosi, terbuka supaya media sosial bisa mengambilnya.
 * Penyimpanan: R2 saja. Kunci tidak pernah dikirim ke browser.
 */
import { impor } from './impor.js';
import * as LI from './linkedin.js';
import * as Pinterest from './pinterest.js';
import * as Threads from './threads.js';
import * as Instagram from './instagram.js';
import * as Facebook from './facebook.js';
import * as Pusat from './pusat.js';
import { bisnisDari } from './bisnis.js';
import { aplikasi, simpanAplikasi, tulisToken } from './kunci.js';
import { KEAMANAN, halamanMasuk, halamanPortal, halamanPesan } from './halaman.js';

export { halamanMasuk, halamanPortal };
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

/** Penjaga halaman masuk: delapan kali gagal dari alamat yang sama → ditutup 15 menit. Alamatnya hanya disimpan sebagai sidik. */
async function jagaPintu(env, request) {
  const key = `aisign/gagal/${(await sha256hex(`aisign|${env.ADMIN_PASSWORD ?? ''}|${request.headers.get('cf-connecting-ip') ?? ''}`)).slice(0, 32)}.json`;
  const g = await readJSON(env.STORE, key);
  const n = g && g.sampai > Date.now() ? g.n : 0;
  return { tutup: n >= 8, gagal: () => putJSON(env.STORE, key, { n: n + 1, sampai: Date.now() + 15 * 60_000 }) };
}

async function sesi(env, request) {
  const tok = /(?:^|;\s*)aisign_s=([\w-]{20,})/.exec(request.headers.get('cookie') ?? '')?.[1];
  if (!tok) return null;
  const s = await readJSON(env.STORE, `aisign/sesi/${await sha256hex(tok)}.json`);
  return s && s.exp > Date.now() ? { ...s, tok } : null;
}

const json = (v, status = 200, extra = {}) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store', ...extra } });
const html = (body) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow', ...KEAMANAN } });

/* ───────────────────────────── OAuth per situs (Pinterest, Threads, LinkedIn, Instagram, Facebook) ───────────────────────────── */
export const PENYEDIA = {
  pinterest: {
    authorize: 'https://www.pinterest.com/oauth/', token: 'https://api.pinterest.com/v5/oauth/token', scope: Pinterest.IZIN,
    redirect: () => 'https://xaa.es/pinterest/callback', // terdaftar di aplikasi Pinterest pemilik (xaa.es meneruskan ke sini)
    basicAuth: true, lengkapi: Pinterest.lengkapi,
  },
  threads: { authorize: 'https://threads.com/oauth/authorize', token: 'https://graph.threads.com/oauth/access_token', scope: 'threads_basic,threads_content_publish', lengkapi: Threads.lengkapi },
  instagram: { authorize: 'https://www.instagram.com/oauth/authorize', token: 'https://api.instagram.com/oauth/access_token', scope: 'instagram_business_basic,instagram_business_content_publish' },
  facebook: { authorize: 'https://www.facebook.com/v26.0/dialog/oauth', token: 'https://graph.facebook.com/v26.0/oauth/access_token', scope: Facebook.IZIN },
  linkedin: { authorize: 'https://www.linkedin.com/oauth/v2/authorization', token: 'https://www.linkedin.com/oauth/v2/accessToken', scope: 'openid profile w_member_social', lengkapi: LI.lengkapi },
};
const alamatKembali = (p, origin) => (PENYEDIA[p].redirect ? PENYEDIA[p].redirect() : `${origin}/oauth/${p}/callback`);
/** Alamat kembali hanya ke situs milik pemilik (https) — bukan pengalihan terbuka. */
export const kembaliSah = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)(axto\.io|xaa\.es|aisign\.my\.id|luaja\.com|ulyah\.com|yapida\.sch\.id|xscan\.es|axto\.us|axto\.dev)$/.test(x.hostname); } catch { return false; } };

const kunciState = (env) => sha256hex(`aisign-state|${env.THREADS_APP_SECRET ?? ''}|${env.FACEBOOK_APP_SECRET ?? ''}|${env.ADMIN_PASSWORD ?? ''}|${env.AYRSHARE_API_KEY ?? ''}`);

async function oauthMulai(env, p, url) {
  const P = PENYEDIA[p];
  const b = bisnisDari(url.searchParams.get('bisnis') ?? '');
  if (!b) return json({ error: 'bisnis' }, 400);
  const c = await aplikasi(env, p, b);
  if (!c.id || !c.secret) return json({ error: 'kunci_belum_ada' }, 400);
  const kembali = url.searchParams.get('kembali');
  const isi = b64u(enc.encode(JSON.stringify({ p, b: b.id, kembali: kembali && kembaliSah(kembali) ? kembali : null, ts: Date.now() })));
  const state = `${isi}.${await hmac(await kunciState(env), isi)}`;
  // LinkedIn: izin halaman organisasi hanya diminta bila kanalnya memposting atas nama halaman (LinkedIn menolak izin yang belum disetujui)
  const scope = p === 'linkedin' && (await Pusat.linkedinPakaiHalaman(env, b)) ? `${P.scope} w_organization_social` : P.scope;
  const q = new URLSearchParams({ client_id: c.id, redirect_uri: alamatKembali(p, url.origin), response_type: 'code', scope, state });
  return Response.redirect(`${P.authorize}?${q}`, 302);
}

async function oauthCallback(env, p, url, fetchImpl = fetch) {
  // Media Bahari memposting sendiri (pemilik, 29 Des 2026); aplikasi Facebook, Threads, dan LinkedIn-nya memakai alamat kembali yang sama, jadi jawabannya diteruskan
  if (/^mb-[0-9a-f]{64}$/.test(url.searchParams.get('state') ?? '')) return Response.redirect(`https://mediabahari.id/api/sosial/kembali/${p}${url.search}`, 302);
  const P = PENYEDIA[p];
  const [isi, sig] = String(url.searchParams.get('state') ?? '').split('.');
  if (!isi || sig !== (await hmac(await kunciState(env), isi))) return html(halamanPesan('Tautan izin tidak sah atau kedaluwarsa.'));
  const st = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(isi.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0))));
  const b = bisnisDari(st.b);
  if (st.p !== p || !b || Date.now() - st.ts > 15 * 60_000) return html(halamanPesan('Tautan izin kedaluwarsa — ulangi dari portal.'));
  const code = url.searchParams.get('code');
  if (!code) return html(halamanPesan(`Izin dibatalkan: ${url.searchParams.get('error_description') ?? url.searchParams.get('error') ?? '-'}`));
  const c = await aplikasi(env, p, b);
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: alamatKembali(p, url.origin) });
  const headers = { 'content-type': 'application/x-www-form-urlencoded' };
  if (P.basicAuth) headers.authorization = `Basic ${btoa(`${c.id}:${c.secret}`)}`;
  else { body.set('client_id', c.id); body.set('client_secret', c.secret); }
  const r = await fetchImpl(P.token, { method: 'POST', headers, body });
  const j0 = await r.json().catch(() => ({}));
  const t = Array.isArray(j0.data) ? (j0.data[0] ?? {}) : j0; // Instagram Login dapat menjawab { data: [ { access_token, user_id } ] }
  if (!r.ok || !t.access_token) return html(halamanPesan(`Penukaran kode gagal (${r.status}). Periksa ID dan secret aplikasinya, lalu ulangi.`));
  const tok = { access_token: t.access_token, refresh_token: t.refresh_token ?? null, scope: t.scope ?? P.scope, expires_at: t.expires_in ? Date.now() + t.expires_in * 1000 : null, user_id: t.user_id == null ? null : String(t.user_id), at: new Date().toISOString() };
  try {
    if (p === 'facebook') {
      const halaman = await Facebook.simpanSambungan(env, b, tok, fetchImpl);
      if (halaman.length === 1) await Pusat.simpanCfg(env, b.id, { kanal: { facebook: { org: halaman[0].id } } });
    } else if (p === 'instagram') {
      const baru = await Instagram.tukarPanjang(env, b, tok, fetchImpl);
      await Instagram.simpanSambungan(env, baru);
      if (baru.akun.length === 1) await Pusat.simpanCfg(env, b.id, { kanal: { instagram: { org: baru.akun[0].id } } });
    } else {
      // Threads: token pendek (1 jam) langsung ditukar menjadi 60 hari; bila gagal disimpan dulu, cron menukarnya lagi
      if (p === 'threads') tok.expires_at ??= Date.now() + 3600_000;
      await tulisToken(env, p, b, await P.lengkapi(env, b, tok, fetchImpl).catch(() => tok));
    }
  } catch (e) { return html(halamanPesan(String(e?.message || e).slice(0, 300))); }
  return Response.redirect(st.kembali ?? `${url.origin}/portal?tersambung=${p}&bisnis=${b.id}`, 302);
}

/* ─────────────────────────────────────────── Router ─────────────────────────────────────────── */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;
    const method = request.method;
    // autopost hub only (owner, 22 Dec 2026): the homepage is the admin sign-in with 2FA; nothing else is public
    // Gambar promosi: hanya folder /media/ yang terbuka, karena Meta, Pinterest, LinkedIn dan Ayrshare mengambilnya sendiri
    if (p === '/robots.txt') return new Response('User-agent: *\nAllow: /media/\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } });
    const md = /^\/media\/([a-z0-9-]{1,40}\/[\w.-]{1,120}\.(jpg|png))$/.exec(p);
    if (md && (method === 'GET' || method === 'HEAD')) {
      const o = await env.STORE.get(`aisign/media/${md[1]}`);
      if (!o) return new Response('Tidak ditemukan', { status: 404 });
      return new Response(method === 'HEAD' ? null : o.body, { headers: { 'content-type': md[2] === 'png' ? 'image/png' : 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex' } });
    }
    let m = /^\/oauth\/(pinterest|threads|linkedin|instagram|facebook)\/(mulai|callback)$/.exec(p);
    if (m) {
      if (m[2] === 'mulai') { if (!(await sesi(env, request))) return Response.redirect(`${url.origin}/masuk`, 302); return oauthMulai(env, m[1], url); }
      return oauthCallback(env, m[1], url);
    }
    // Dipanggil server Meta bila izin Threads dicabut atau pemilik akun meminta datanya dihapus (signed_request diperiksa)
    // /oauth/threads/delete = nama lain /oauth/threads/hapus (alamat yang sempat diberikan ke pemilik, 28 Des 2026)
    if (method === 'POST' && (p === '/oauth/threads/uninstall' || p === '/oauth/threads/hapus' || p === '/oauth/threads/delete')) {
      const form = await request.formData().catch(() => null);
      const minta = await Threads.periksaPermintaan(env, form?.get('signed_request'));
      if (!minta) return json({ error: 'signed_request' }, 400);
      await Threads.cabutAkun(env, 'threads', minta.user_id);
      const kode = await Threads.catatHapus(env);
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
      const pintu = await jagaPintu(env, request);
      if (pintu.tutup) return json({ error: 'rate_limited' }, 429);
      try { return json({ ok: true }, 200, { 'set-cookie': await masuk(env, b) }); } catch (e) {
        if (!e.daftar && e.message !== 'input') await pintu.gagal();
        return json({ error: String(e.message), ...(e.daftar ? { daftar: e.daftar } : {}) }, 401);
      }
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
      // Posting sekarang: tombol „Coba posting“ (konten berikutnya, atau teks yang ditulis di portal)
      if (p === '/api/kirim' && method === 'POST') {
        const b = await request.json().catch(() => ({}));
        try { return json(await Pusat.kirimSekarang(env, String(b.bisnis ?? ''), String(b.kanal ?? ''), b.item ?? null)); } catch (e) { return json({ error: String(e.message) }, 400); }
      }
      if (p === '/api/konten' && method === 'GET') {
        const b = bisnisDari(url.searchParams.get('bisnis') ?? '');
        return b ? json({ konten: await Pusat.bacaKonten(env, b) }) : json({ error: 'bisnis' }, 400);
      }
      const ap = /^\/api\/(linkedin|pinterest)\/aplikasi$/.exec(p);
      if (ap && method === 'POST') {
        const v = await request.json().catch(() => ({}));
        const b = bisnisDari(String(v.bisnis ?? ''));
        try { if (!b) throw new Error('bisnis'); await simpanAplikasi(env, ap[1], b, v); return json({ ok: true }); } catch (e) { return json({ error: String(e.message) }, 400); }
      }
      return json({ error: 'not_found' }, 404);
    }
    if (p === '/portal' || p === '/portal/') return s ? html(halamanPortal()) : Response.redirect(`${url.origin}/masuk`, 302);
    if (p === '/masuk' || p === '/masuk/' || p === '/') return s ? Response.redirect(`${url.origin}/portal`, 302) : html(halamanMasuk());
    return new Response('Tidak ditemukan', { status: 404 });
  },
  // Cron (wrangler.toml): perawatan token setiap sambungan, lalu pusat autopost per bisnis (slot yang sudah tiba).
  async scheduled(_event, env, ctx) {
    ctx.waitUntil((async () => {
      const token = await Pusat.rawat(env).catch((e) => ({ galat: String(e?.message || e) }));
      const hasil = await Pusat.tick(env).catch((e) => ({ galat: String(e?.message || e) }));
      console.log(JSON.stringify({ pusat: hasil, token }));
    })());
  },
};
