/**
 * Satu posting sungguhan ke satu kanal, dengan kode yang sama seperti Worker (pemilik, 28 Des 2026: „Coba aja dulu post“).
 * Pemakaian: node ops/uji-posting.mjs <bisnis>/<kanal> [<bisnis>/<kanal> …]
 * Repository publik: yang dicetak hanya status dan alamat posting yang memang terbuka untuk umum.
 */
import * as Pusat from '../web/src/pusat.js';
import { STORE } from './r2.mjs';

const env = { ...process.env, STORE };
console.log('sambungan:', JSON.stringify(await Pusat.rawat(env)));
for (const t of process.argv.slice(2).flatMap((x) => x.split(/[\s,]+/)).filter(Boolean)) {
  const [b, k] = t.split('/');
  try {
    const r = await Pusat.kirimSekarang(env, b, k);
    console.log(`${t}: ${r.status}${r.judul ? ` „${r.judul}“` : ''} ${r.url || r.galat || ''}`);
    for (const x of r.rincian ?? []) console.log(`   ${x.platform}: ${x.status} ${x.url || x.galat || ''}`);
    if (r.status !== 'terbit') process.exitCode = 1;
  } catch (e) { console.log(`${t}: GAGAL ${String(e.message).slice(0, 200)}`); process.exitCode = 1; }
}
