/**
 * Promosi siap kirim setiap hari (pemilik, 28 Des 2026: „tolong buatkan promosi2 nya yg siap kirim setiap hari, gunakan bahasa
 * Inggris saja, autopost“). Untuk setiap situs: teks Inggris + kartu gambar → R2 `aisign/bisnis/<id>/konten.json` dan
 * `aisign/media/<id>/…jpg`. Worker aisign mengirimnya sendiri menurut jadwal setiap kanal. Media Bahari tidak ada di sini:
 * beritanya langsung dari umpan situsnya.
 *
 *   mengalir  axto-io, rubiy: stok dijaga `stok` karya yang belum pernah dikirim; satu karya sekali saja (`pernah.json`)
 *   tetap     luaja, axto-dev, xaa: seluruh daftar; kartu dibuat ulang hanya bila isinya berubah
 *
 * Gratis semuanya: runner GitHub, Chrome bawaannya, huruf OFL, R2 paket gratis. Repository publik: yang dicetak hanya judul dan jumlah.
 */
import * as S from './promosi/sumber.mjs';
import { STORE as R2 } from './r2.mjs';

export const SITUS = {
  'axto-io': { alir: S.axtoIo, stok: 21 },
  rubiy: { alir: S.rubiy, stok: 18 },
  luaja: { tetap: S.luaja },
  'axto-dev': { tetap: S.axtoDev },
  xaa: { tetap: S.xaa },
};
const SIMPAN_HARI = 45;
const HARI = 86_400_000;
const padat = (ms) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, '');
const lama = (h, now) => h && h < padat(now - SIMPAN_HARI * HARI);
const baca = async (R, k, kosong) => { const o = await R.get(k); return o ? JSON.parse(await o.text()) : kosong; };
const berkas = (x) => `${x.id}-${x.v}.jpg`;

/** Isi satu situs. `R` = penyimpanan, `st` = studio kartu. Mengembalikan ringkasan untuk log. */
export async function isi(id, { R = R2, st, now = Date.now(), atur = SITUS[id] }) {
  const k = (s) => `aisign/bisnis/${id}/${s}`;
  const [konten, jejak, pernah] = await Promise.all([baca(R, k('konten.json'), []), baca(R, k('jejak.json'), {}), baca(R, k('pernah.json'), {})]);
  const pakai = {};
  for (const p of Object.values(jejak.pakai ?? {})) for (const [x, h] of Object.entries(p)) if (!pakai[x] || h < pakai[x]) pakai[x] = h;
  const gagal = [];
  /** Kartu dibuat, disimpan, dan alamatnya dicatat di kontennya. */
  const jadikan = async ({ kartu, ...x }) => {
    const y = { ...x, v: S.sidik([S.VERSI, kartu], 8) };
    const ada = konten.find((l) => l.id === y.id && l.v === y.v && l.gambar);
    if (!ada) await R.put(`aisign/media/${id}/${berkas(y)}`, await st.gambar(kartu), { httpMetadata: { contentType: 'image/jpeg' } });
    return { ...y, gambar: `https://aisign.my.id/media/${id}/${berkas(y)}` };
  };
  const coba = (x) => jadikan(x).catch((e) => { gagal.push(`${x.id}: ${String(e.message).slice(0, 120)}`); return null; });

  let daftar, baru;
  if (atur.alir) {
    daftar = konten.filter((x) => !lama(pakai[x.id], now));
    const perlu = Math.max(0, atur.stok - daftar.filter((x) => !pakai[x.id]).length);
    baru = [];
    if (perlu) {
      const kelompok = await atur.alir.daftar();
      const terpakai = {};
      for (const [, g] of Object.values(pernah)) terpakai[g] = (terpakai[g] ?? 0) + 1;
      for (const g of Object.keys(kelompok)) kelompok[g] = kelompok[g].filter((u) => !pernah[atur.alir.id(u)]);
      const G = S.giliran(kelompok, terpakai, atur.alir.bobot);
      for (let sisa = perlu * 3; baru.length < perlu && sisa > 0;) {
        const L = [];
        while (L.length < Math.min(6, perlu - baru.length)) { const x = G.berikut(); if (!x) break; L.push(x); }
        if (!L.length) break;
        sisa -= L.length;
        const jadi = await S.paralel(L, 3, async ({ g, x: u }) => {
          const x = await atur.alir.karya(u).catch((e) => { gagal.push(`${u}: ${String(e.message).slice(0, 120)}`); return undefined; });
          if (x === undefined) return null;                    // situsnya sedang tidak menjawab: dicoba lagi besok
          if (!x) { pernah[atur.alir.id(u)] = [padat(now), 'lewati']; return null; }
          const y = await coba(x);
          if (y) pernah[y.id] = [padat(now), g];
          return y;
        });
        baru.push(...jadi.filter(Boolean));
      }
    }
    daftar = [...daftar, ...baru];
  } else {
    const isian = await atur.tetap();
    const jadi = (await S.paralel(isian, 3, coba)).filter(Boolean);
    baru = jadi.filter((x) => !konten.some((l) => l.id === x.id && l.v === x.v));
    const ada = new Set(jadi.map((x) => x.id));
    // halaman yang hari ini tidak terbaca tetap dipertahankan; yang memang dihapus dari daftar ikut hilang
    const hilang = konten.filter((x) => !ada.has(x.id));
    daftar = jadi.length < konten.length * 0.8 ? [...jadi, ...hilang] : jadi;
  }
  const buang = konten.filter((x) => x.gambar && !daftar.some((y) => y.gambar === x.gambar));
  await R.put(k('konten.json'), JSON.stringify(daftar));
  if (atur.alir) await R.put(k('pernah.json'), JSON.stringify(pernah));
  await R.delete(buang.map((x) => `aisign/media/${id}/${x.gambar.split('/').pop()}`));
  return { id, jumlah: daftar.length, siap: daftar.filter((x) => !pakai[x.id]).length, baru: baru.map((x) => x.judul), dibuang: buang.length, gagal };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const st = await (await import('./promosi/kartu.mjs')).studio();
  let salah = 0;
  for (const id of process.argv[2] ? process.argv[2].split(',') : Object.keys(SITUS)) {
    try {
      const r = await isi(id, { st });
      console.log(`${id}: ${r.jumlah} promosi, ${r.siap} belum pernah dikirim, ${r.baru.length} baru, ${r.dibuang} gambar lama dihapus`);
      for (const j of r.baru.slice(0, 30)) console.log(`   + ${j}`);
      for (const g of r.gagal) console.log(`   ! ${g}`);
      if (!r.siap && !r.jumlah) salah += 1;
    } catch (e) { salah += 1; console.log(`${id}: GAGAL ${String(e.message).slice(0, 200)}`); }
  }
  await st.tutup();
  process.exitCode = salah ? 1 : 0;
}
