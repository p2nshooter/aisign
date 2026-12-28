import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import app from '../src/index.js';
import * as Threads from '../src/threads.js';
import * as Pinterest from '../src/pinterest.js';
import * as Pusat from '../src/pusat.js';

/** R2 palsu dengan etag dan onlyIf (etagDoesNotMatch '*'). */
function r2() {
  const m = new Map();
  let n = 0;
  return {
    m,
    get: async (k) => (m.has(k) ? { etag: m.get(k).etag, text: async () => m.get(k).v } : null),
    put: async (k, v, o = {}) => { if (o.onlyIf?.etagDoesNotMatch === '*' && m.has(k)) return null; const etag = `e${(n += 1)}`; m.set(k, { v: String(v), etag }); return { key: k, etag }; },
    delete: async (k) => { m.delete(k); },
    list: async ({ prefix }) => ({ objects: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
  };
}
const set = (S, k, v) => S.m.set(k, { v: JSON.stringify(v), etag: 'x' });
const baca = (S, k) => JSON.parse(S.m.get(k).v);
const KRED = 'private/social-credentials.json';
const RAHASIA = 'rahasia-aplikasi-1234567890';
const J = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
const HARI = 86_400_000;
const tanpaTunggu = async () => {};
/** Permintaan dengan sesi admin yang sah. */
async function masuk(S) {
  const tok = 'a'.repeat(43);
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tok));
  set(S, `aisign/sesi/${Buffer.from(h).toString('hex')}.json`, { email: 'a@b.c', exp: Date.now() + 3600_000 });
  return { cookie: `aisign_s=${tok}`, origin: 'https://aisign.my.id', 'content-type': 'application/json' };
}

test('kunci aplikasi: hanya admin, digabung tanpa menyentuh kunci lain, tidak pernah kembali ke browser', async () => {
  const S = r2(); const env = { STORE: S };
  set(S, KRED, { x: { api_key: 'tetap' }, threads: { lain: 1 }, linkedin: { apps: { AXTO: { client_id: 'c', client_secret: 's' } } } });
  const kirim = (p, body, headers) => app.fetch(new Request(`https://aisign.my.id/api/${p}/aplikasi`, { method: 'POST', headers, body: JSON.stringify(body) }), env);
  const isi = { id: ' 123456789012345 ', rahasia: ` ${RAHASIA} ` };
  assert.equal((await kirim('threads', isi, { origin: 'https://aisign.my.id' })).status, 401);
  const admin = await masuk(S);
  assert.equal((await kirim('threads', { ...isi, id: 'bukan angka' }, admin)).status, 400);
  assert.equal((await kirim('threads', { ...isi, rahasia: 'pendek' }, admin)).status, 400);
  assert.equal((await kirim('tiktok', isi, admin)).status, 404);
  for (const p of ['threads', 'pinterest']) assert.equal((await kirim(p, isi, admin)).status, 200);
  const k = baca(S, KRED);
  assert.deepEqual(k.threads, { lain: 1, app_id: '123456789012345', app_secret: RAHASIA });
  assert.deepEqual(k.pinterest, { app_id: '123456789012345', app_secret: RAHASIA });
  assert.equal(k.x.api_key, 'tetap');
  assert.equal(k.linkedin.apps.AXTO.client_secret, 's');
  const r = await app.fetch(new Request('https://aisign.my.id/api/pusat', { headers: admin }), env);
  const t = await r.text();
  assert.equal(r.status, 200);
  assert.ok(!t.includes(RAHASIA) && !t.includes('123456789012345'));
  assert.deepEqual(JSON.parse(t).threads, { aplikasi: true, tersambung: false, expires_at: null, perbarui: false });
});

test('Threads: izin → token pendek → token 60 hari; bila penukaran gagal token pendek disimpan dan cron menukarnya', async () => {
  const S = r2(); const env = { STORE: S };
  set(S, KRED, { threads: { app_id: '123456789012345', app_secret: RAHASIA } });
  const mulai = await app.fetch(new Request('https://aisign.my.id/oauth/threads/mulai', { headers: await masuk(S) }), env);
  const u = new URL(mulai.headers.get('location'));
  assert.equal(`${u.origin}${u.pathname}`, 'https://threads.com/oauth/authorize');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://aisign.my.id/oauth/threads/callback');
  assert.equal(u.searchParams.get('scope'), 'threads_basic,threads_content_publish');
  const asli = globalThis.fetch;
  let tukar = 200;
  globalThis.fetch = async (url, init) => {
    url = String(url);
    if (url === 'https://graph.threads.com/oauth/access_token') { assert.equal(init.body.get('client_secret'), RAHASIA); return J({ access_token: 'pendek', user_id: 7 }); }
    if (url.startsWith('https://graph.threads.com/access_token?')) return tukar === 200 ? J({ access_token: 'panjang', expires_in: 5_183_944 }) : J({ error: { message: 'x' } }, tukar);
    return J({}, 404);
  };
  try {
    const kembali = () => app.fetch(new Request(`https://aisign.my.id/oauth/threads/callback?code=abc&state=${encodeURIComponent(u.searchParams.get('state'))}`), env);
    const r = await kembali();
    assert.equal(r.headers.get('location'), 'https://aisign.my.id/portal?tersambung=threads');
    let tok = baca(S, 'private/oauth/threads.json');
    assert.equal(tok.access_token, 'panjang');
    assert.ok(tok.expires_at - Date.now() > 59 * HARI);
    tukar = 500;
    await kembali();
    tok = baca(S, 'private/oauth/threads.json');
    assert.equal(tok.access_token, 'pendek');
    assert.ok(tok.expires_at - Date.now() <= 3600_000);
    tukar = 200;
    assert.equal(await Threads.rawatToken(env, globalThis.fetch), 'ditukar');
    assert.equal(baca(S, 'private/oauth/threads.json').access_token, 'panjang');
    assert.equal(await Threads.rawatToken(env, globalThis.fetch), 'ok');
  } finally { globalThis.fetch = asli; }
});

test('Threads: token diperbarui 10 hari sebelum habis; yang sudah habis perlu disambungkan lagi', async () => {
  const S = r2(); const env = { STORE: S }; const now = Date.parse('2027-02-01T00:00:00Z');
  set(S, KRED, { threads: { app_id: '123456789012345', app_secret: RAHASIA } });
  const simpan = (sisa) => set(S, 'private/oauth/threads.json', { access_token: 'lama', jenis: 'panjang', expires_at: now + sisa, at: new Date(now - 50 * HARI).toISOString() });
  const f = async (url) => { assert.match(String(url), /refresh_access_token\?grant_type=th_refresh_token&access_token=lama$/); return J({ access_token: 'baru', expires_in: 5_184_000 }); };
  simpan(11 * HARI); assert.equal(await Threads.rawatToken(env, f, now), 'ok');
  simpan(9 * HARI); assert.equal(await Threads.rawatToken(env, f, now), 'diperbarui');
  assert.equal(baca(S, 'private/oauth/threads.json').expires_at, now + 60 * HARI);
  simpan(-1); assert.equal(await Threads.rawatToken(env, f, now), 'perlu_sambung_ulang');
  assert.match(await Threads.masalah(env, {}, now), /habis/);
});

test('Threads: wadah → siap → terbit; teks ≤500 dengan tautan utuh; galat yang belum pasti ditandai', async () => {
  const S = r2(); const env = { STORE: S };
  set(S, 'private/oauth/threads.json', { access_token: 'tok' });
  const item = { teks: 'Kalimat panjang sekali. '.repeat(40), tautan: 'https://axto.io/salon/', tagar: ['#Digital Art', '#Lain'], gambar: 'https://axto.io/a.webp', alt: 'Lukisan laut' };
  const panggilan = []; let status = ['IN_PROGRESS', 'FINISHED']; let terbit = () => J({ id: '99' });
  const f = async (url, init = {}) => {
    url = String(url); panggilan.push([init.method ?? 'GET', url, init.body]);
    if (url.endsWith('/v1.0/me/threads')) return J({ id: 'w1' });
    if (url.includes('/v1.0/w1?')) return J({ status: status.shift(), error_message: 'gambar rusak' });
    if (url.endsWith('/v1.0/me/threads_publish')) return terbit();
    if (url.includes('/v1.0/99?')) return J({ permalink: 'https://www.threads.com/@axto/post/abc' });
    return J({}, 404);
  };
  assert.deepEqual(await Threads.kirim(env, {}, item, f, tanpaTunggu), { urn: '99', url: 'https://www.threads.com/@axto/post/abc' });
  const b = panggilan[0][2];
  assert.equal(b.get('media_type'), 'IMAGE');
  assert.equal(b.get('alt_text'), 'Lukisan laut');
  assert.ok([...b.get('text')].length <= 500);
  assert.ok(b.get('text').endsWith('…\n\nhttps://axto.io/salon/\n\n#DigitalArt'));
  assert.ok(panggilan.every(([m, u]) => m === 'GET' || !u.includes('tok')), 'token tidak ada di alamat POST');
  status = ['ERROR'];
  await assert.rejects(Threads.kirim(env, {}, item, f, tanpaTunggu), (e) => e.pasti === true && /gambar rusak/.test(e.message));
  status = ['FINISHED']; terbit = () => J({ error: { message: 'gangguan' } }, 500);
  await assert.rejects(Threads.kirim(env, {}, item, f, tanpaTunggu), (e) => e.pasti === false);
  status = ['FINISHED']; terbit = () => { throw new Error('putus'); };
  await assert.rejects(Threads.kirim(env, {}, item, f, tanpaTunggu), (e) => e.pasti === false);
});

test('Threads: pencabutan dan hapus data hanya dengan tanda tangan Meta yang sah', async () => {
  const S = r2(); const env = { STORE: S };
  set(S, KRED, { threads: { app_id: '123456789012345', app_secret: RAHASIA } });
  set(S, 'private/oauth/threads.json', { access_token: 'tok' });
  const muatan = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: '7' })).toString('base64url');
  const tanda = (k) => `${createHmac('sha256', k).update(muatan).digest('base64url')}.${muatan}`;
  const panggil = (p, signed) => app.fetch(new Request(`https://aisign.my.id/oauth/threads/${p}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(signed ? { signed_request: signed } : {}) }), env);
  for (const s of [null, 'x.y', tanda('kunci-salah-1234567890')]) assert.equal((await panggil('hapus', s)).status, 400);
  assert.ok(S.m.has('private/oauth/threads.json'));
  const r = await panggil('hapus', tanda(RAHASIA));
  const j = await r.json();
  assert.equal(r.status, 200);
  assert.match(j.confirmation_code, /^[0-9a-f]{16}$/);
  assert.equal(j.url, `https://aisign.my.id/oauth/threads/hapus?kode=${j.confirmation_code}`);
  assert.equal(S.m.has('private/oauth/threads.json'), false);
  assert.match(await (await app.fetch(new Request(j.url), env)).text(), /sudah dihapus pada \d{4}-/);
  assert.match(await (await app.fetch(new Request('https://aisign.my.id/oauth/threads/hapus?kode=../../x'), env)).text(), /cabut izin/);
  set(S, 'private/oauth/threads.json', { access_token: 'tok' });
  assert.deepEqual(await (await panggil('uninstall', tanda(RAHASIA))).json(), { ok: true });
  assert.equal(S.m.has('private/oauth/threads.json'), false);
});

test('Pinterest: pin gambar ke papan pilihan, papan pertama, atau papan baru; token diperbarui', async () => {
  const S = r2(); const env = { STORE: S }; const now = Date.parse('2027-02-01T00:00:00Z');
  set(S, KRED, { pinterest: { app_id: '1234567', app_secret: RAHASIA } });
  set(S, 'private/oauth/pinterest.json', { access_token: 'tok', refresh_token: 'segar', expires_at: now + 5 * HARI });
  let papan = [{ id: '11' }]; const badan = [];
  const f = async (url, init = {}) => {
    url = String(url);
    if (url.endsWith('/oauth/token')) { assert.equal(init.headers.authorization, `Basic ${btoa(`1234567:${RAHASIA}`)}`); assert.equal(init.body.get('refresh_token'), 'segar'); return J({ access_token: 'baru', refresh_token: 'segar2', expires_in: 2_592_000 }); }
    if (url.includes('/boards?')) return J({ items: papan });
    if (url.endsWith('/boards')) return J({ id: '12' }, 201);
    if (url.endsWith('/pins')) { badan.push(JSON.parse(init.body)); return J({ id: '555' }, 201); }
    return J({}, 404);
  };
  const item = { teks: `Senja di Pematang\n${'kata '.repeat(300)}`, tautan: 'https://axto.io/atelier/', tagar: ['#Art'], gambar: 'https://axto.io/a.webp', alt: '' };
  assert.deepEqual(await Pinterest.kirim(env, { org: '77' }, item, f), { urn: '555', url: 'https://www.pinterest.com/pin/555/' });
  await Pinterest.kirim(env, { org: '' }, item, f);
  papan = [];
  await Pinterest.kirim(env, { org: '' }, item, f);
  assert.deepEqual(badan.map((b) => b.board_id), ['77', '11', '12']);
  assert.equal(badan[0].title, 'Senja di Pematang');
  assert.ok(badan[0].description.length <= 800 && badan[0].description.endsWith('…\n\n#Art'));
  assert.equal(badan[0].link, 'https://axto.io/atelier/');
  assert.deepEqual(badan[0].media_source, { source_type: 'image_url', url: 'https://axto.io/a.webp' });
  await assert.rejects(Pinterest.kirim(env, {}, { ...item, gambar: '' }, f), /gambar/);
  await assert.rejects(Pinterest.kirim(env, { org: '1' }, item, async () => J({ message: 'penuh' }, 503)), (e) => e.pasti === false);
  assert.equal(await Pinterest.rawatToken(env, f, now), 'diperbarui');
  const t = baca(S, 'private/oauth/pinterest.json');
  assert.deepEqual([t.access_token, t.refresh_token, t.expires_at], ['baru', 'segar2', now + 30 * HARI]);
});

test('pusat: kanal Threads dan Pinterest tetap mati sampai dinyalakan, tanpa kunci ada petunjuknya', async () => {
  const S = r2(); const env = { STORE: S };
  assert.deepEqual(await Pusat.tick(env, async () => { throw new Error('tidak boleh memanggil'); }, Date.parse('2026-12-29T12:00:00+07:00')), {});
  assert.match(await Threads.masalah(env), /ID dan secret aplikasi Threads/);
  assert.match(await Pinterest.masalah(env), /ID dan secret aplikasi Pinterest/);
  for (const p of ['threads', 'pinterest']) assert.ok(Pusat.ADAPTOR[p]);
});
