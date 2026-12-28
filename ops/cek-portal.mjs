/**
 * Menjalankan ringkasan portal (/api/pusat) terhadap R2 aisign yang asli, BACA SAJA, untuk menemukan kenapa portal macet di
 * „Memuat…“ (pemilik, 28 Des 2026). Repository publik: yang dicetak hanya galat (pesan + baris kode) dan jumlah, bukan isi data.
 */
import * as Pusat from '../web/src/pusat.js';

const E = process.env;
const dasar = `https://api.cloudflare.com/client/v4/accounts/${E.CLOUDFLARE_ACCOUNT_ID}/r2/buckets/aisign-data/objects`;
const H = { 'X-Auth-Email': E.CLOUDFLARE_EMAIL, 'X-Auth-Key': E.CLOUDFLARE_API_KEY };
let panggilan = 0;
const STORE = {
  async get(key) {
    panggilan++;
    const r = await fetch(`${dasar}/${key}`, { headers: H });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`R2 get ${r.status}`);
    const t = await r.text();
    return { async text() { return t; }, async json() { return JSON.parse(t); } };
  },
  async list({ prefix = '', cursor, startAfter, limit = 1000 } = {}) {
    panggilan++;
    const q = new URLSearchParams({ prefix, per_page: String(Math.min(limit, 1000)) });
    if (cursor) q.set('cursor', cursor);
    if (startAfter) q.set('start_after', startAfter);
    const r = await fetch(`${dasar}?${q}`, { headers: H });
    const j = await r.json();
    if (!j.success) throw new Error(`R2 list ${r.status}`);
    return { objects: (j.result ?? []).map((o) => ({ key: o.key })), truncated: Boolean(j.result_info?.is_truncated), cursor: j.result_info?.cursor };
  },
  async put() { throw new Error('pemeriksa tidak menulis'); },
  async delete() { throw new Error('pemeriksa tidak menghapus'); },
  async head(key) { return (await this.get(key)) ? {} : null; },
};

const mulai = Date.now();
try {
  const r = await Pusat.ringkasan({ STORE });
  const json = JSON.stringify(r);
  console.log(`ringkasan OK: ${r.bisnis.length} bisnis, ${r.bisnis.reduce((n, b) => n + b.riwayat.length, 0)} riwayat, ${json.length} bita JSON, ${panggilan} panggilan R2, ${Date.now() - mulai} ms`);
  for (const b of r.bisnis) for (const k of b.kanal) for (const f of ['aktif', 'jatah', 'mulai', 'selesai']) if (k[f] === undefined) console.log(`kanal ${b.id}/${k.id}: ${f} kosong`);
} catch (e) {
  console.log(`ringkasan GAGAL setelah ${panggilan} panggilan R2: ${e?.message}`);
  console.log(String(e?.stack ?? '').split('\n').slice(1, 6).map((s) => s.replace(/\(.*\/aisign\//, '(')).join('\n'));
  process.exitCode = 1;
}
