/**
 * Central key pool (owner, 22 Dec 2026): the keys the owner enters in the aisign admin portal (/portal → Kunci API) are
 * kept in R2 (bucket aisign-data, private/kunci-pool.json). A workflow step runs this script to load them into its own
 * environment: each value is masked in the logs first, then written to GITHUB_ENV, and a key set in the portal takes
 * the place of the repository secret of the same name. Only names are printed, never a value.
 */
import { appendFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const { CLOUDFLARE_ACCOUNT_ID: acc, CLOUDFLARE_API_KEY: key, CLOUDFLARE_EMAIL: email, GITHUB_ENV } = process.env;
if (!acc || !key || !email) { console.log('pool kunci: secret Cloudflare tidak ada, dilewati'); process.exit(0); }
const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acc}/r2/buckets/aisign-data/objects/private/kunci-pool.json`, { headers: { 'X-Auth-Email': email, 'X-Auth-Key': key } });
if (r.status === 404) { console.log('pool kunci: belum ada kunci yang diisi di portal'); process.exit(0); }
if (!r.ok) { console.log(`::warning::pool kunci tidak terbaca (HTTP ${r.status}); memakai secret repository`); process.exit(0); }
let pool = {};
try { pool = JSON.parse(await r.text()); } catch { console.log('::warning::pool kunci rusak; memakai secret repository'); process.exit(0); }
const dipakai = [];
for (const [nama, isi] of Object.entries(pool)) {
  const nilai = typeof isi === 'object' ? isi?.nilai : isi;
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(nama) || typeof nilai !== 'string' || !nilai) continue;
  for (const baris of nilai.split(/\r?\n/)) if (baris.trim()) console.log(`::add-mask::${baris}`);
  if (GITHUB_ENV) { const batas = `KUNCI_${randomBytes(12).toString('hex')}`; appendFileSync(GITHUB_ENV, `${nama}<<${batas}\n${nilai}\n${batas}\n`); }
  dipakai.push(nama);
}
console.log(`pool kunci dari portal aisign: ${dipakai.length ? dipakai.join(', ') : 'kosong'}`);
