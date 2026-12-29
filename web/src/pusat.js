/**
 * Pusat autopost per bisnis (pemilik, 28 Des 2026: „central kan semuanya skrg melalui aisign, design aisign agar mampu
 * memisahkan setiap bisnis di github/p2nshooter“ · „tolong buatkan promosi2 nya yg siap kirim setiap hari … autopost“).
 *
 * Penyimpanan R2 per bisnis, tidak pernah bercampur:
 *   aisign/bisnis/<id>/cfg.json                    { aktif, kanal: { <kanal>: { aktif, jatah, mulai, selesai, org, tujuan } } }
 *   aisign/bisnis/<id>/konten.json                 [ { id, judul, teks, pendek, tautan, tagar[], gambar, alt, platform[] } ] dari ops/promosi.mjs
 *                                                  (situs berita: dari `umpan` situsnya sendiri, tanpa berkas)
 *   aisign/bisnis/<id>/jejak.json                  { slot: { <kanal>: 'YYYYMMDD_n' }, pakai: { <kanal>: { <konten>: 'YYYYMMDD' } } }
 *   aisign/bisnis/<id>/riwayat/<YYYYMMDD>/<kanal>_<n>.json   satu catatan per slot posting (dibuat sekali)
 *
 * Jadwal: jatah posting sehari dibagi rata di antara jam mulai–selesai (WIB). Slot ke-n jatuh pada mulai + n × jarak. Setiap cron
 * mengambil slot yang sudah tiba lewat penulisan sekali-saja di R2, jadi cron yang bertumpuk tidak memposting dua kali. Konten yang
 * belum pernah dipakai di kanal itu didahulukan; bila semuanya sudah, yang paling lama. Penyimpanan: R2 saja.
 */
import { BISNIS, PLATFORM, bisnisDari, kanalDari, jatahBawaan } from './bisnis.js';
import { baca, tulis, siapkan, namaSecret } from './kunci.js';
import * as LinkedIn from './linkedin.js';
import * as Pinterest from './pinterest.js';
import * as Threads from './threads.js';
import * as Instagram from './instagram.js';
import * as Facebook from './facebook.js';
import * as Ayrshare from './ayrshare.js';
import * as Buffer from './buffer.js';

export const WIB_MS = 7 * 3_600_000;
const HARI = 86_400_000;
const JAM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Paling banyak posting per putaran cron (10 menit): cukup untuk 288 posting sehari, tetap ringan di paket gratis. */
const PER_PUTARAN = 2;
/** Adaptor per platform yang sudah dipindah ke aisign. Platform lain tercatat tetapi belum memposting. */
export const ADAPTOR = { linkedin: LinkedIn, pinterest: Pinterest, threads: Threads, instagram: Instagram, facebook: Facebook, ayrshare: Ayrshare };
/** Sambungan yang satu untuk semua situs (satu token, banyak akun): dirawat sekali per putaran. */
const BERSAMA = new Set(['instagram', 'facebook', 'ayrshare']);

/** Jalur kirim sebuah kanal: langsung ke platformnya; bila belum bisa, lewat Buffer. `m` = alasan bila keduanya belum bisa. */
async function jalur(env, b, k, kc, now) {
  const A = ADAPTOR[k.platform];
  const m = A ? await A.masalah(env, b, kc, now) : 'Belum dipindah ke aisign.';
  if (!m || !A || !Buffer.LAYANAN[k.platform]) return { A, kc, m };
  const lewat = { ...kc, platform: k.platform };
  return (await Buffer.masalah(env, b, lewat)) ? { A, kc, m } : { A: Buffer, kc: lewat, m: null };
}
/** Tujuan Ayrshare tanpa platform yang sudah punya jalur sendiri di situs itu, supaya satu konten tidak tampil dua kali di satu akun. */
async function untukAyrshare(env, b, cfg, kc, now) {
  const sendiri = await Promise.all(b.kanal.filter((k) => k.platform !== 'ayrshare' && cfg.kanal[k.id].aktif && ADAPTOR[k.platform]).map(async (k) => ((await jalur(env, b, k, cfg.kanal[k.id], now)).m ? '' : k.platform)));
  return { ...kc, tujuan: kc.tujuan.filter((p) => !sendiri.includes(p)) };
}

const kunci = (id, sisa) => `aisign/bisnis/${id}/${sisa}`;
export const hariWib = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);
const padat = (hari) => hari.replace(/-/g, '');
const menit = (jam) => Number(jam.slice(0, 2)) * 60 + Number(jam.slice(3));

/** Pengaturan bawaan sebuah bisnis dari bisnis.js. */
export function cfgBawaan(b) {
  return { aktif: Boolean(b.nyala), kanal: Object.fromEntries(b.kanal.map((k) => [k.id, { aktif: Boolean(k.nyala), jatah: jatahBawaan(k), mulai: k.mulai ?? '07:00', selesai: k.selesai ?? '22:00', org: '', ...(k.platform === 'ayrshare' ? { tujuan: k.tujuan ?? [] } : {}) }])) };
}
/** Pengaturan tersimpan atau kiriman portal → pengaturan yang sah untuk bisnis itu (kanal bisnis lain tidak bisa masuk). */
export function rapikan(b, v, dasar = cfgBawaan(b)) {
  const c = structuredClone(dasar);
  if (!v || typeof v !== 'object') return c;
  if (typeof v.aktif === 'boolean') c.aktif = v.aktif && !b.sendiri; // situs yang memposting sendiri tidak bisa dinyalakan di sini
  for (const k of b.kanal) {
    const x = v.kanal?.[k.id] ?? {};
    const d = c.kanal[k.id];
    if (typeof x.aktif === 'boolean') d.aktif = x.aktif;
    const n = Number(x.jatah);
    if (x.jatah !== undefined && x.jatah !== '' && Number.isInteger(n) && n >= 0) d.jatah = Math.min(n, PLATFORM[k.platform].maks);
    if (JAM_RE.test(String(x.mulai ?? ''))) d.mulai = String(x.mulai);
    if (JAM_RE.test(String(x.selesai ?? ''))) d.selesai = String(x.selesai);
    if (typeof x.org === 'string') d.org = x.org.replace(/\D/g, '').slice(0, 20);
    if (d.tujuan && Array.isArray(x.tujuan)) d.tujuan = Ayrshare.TUJUAN.filter((t) => x.tujuan.includes(t));
    if (menit(d.selesai) <= menit(d.mulai)) d.selesai = menit(dasar.kanal[k.id].selesai) > menit(d.mulai) ? dasar.kanal[k.id].selesai : '23:59';
  }
  return c;
}
export const bacaCfg = async (env, b) => rapikan(b, await baca(env.STORE, kunci(b.id, 'cfg.json')));
export async function simpanCfg(env, id, v) {
  const b = bisnisDari(id);
  if (!b) throw new Error('bisnis');
  const c = rapikan(b, v, await bacaCfg(env, b));
  await tulis(env.STORE, kunci(id, 'cfg.json'), { ...c, diubah: new Date().toISOString() });
  return c;
}
/** Konten sebuah bisnis: daftar promosinya di R2, atau berita terbaru dari umpan situsnya. */
export async function bacaKonten(env, b, f = fetch, now = Date.now()) {
  if (b.umpan) return dariUmpan(b, f, now);
  const k = await baca(env.STORE, kunci(b.id, 'konten.json'));
  return Array.isArray(k) ? k : [];
}
/** Hashtag setiap berita (pemilik, 28 Des 2026: „Jgn lupa sama hastag nya di setiap post mediabahari“): menu, topik, nama situs. */
const tagarBerita = (b, tags) => { const t = (Array.isArray(tags) ? tags : []).map(String).filter(Boolean).slice(0, 4); return [...new Set([...(t.length ? t : ['Berita', 'Indonesia']), b.nama])]; };
/** Umpan berita (JSON Feed) → konten, berita terlama dulu; yang lebih tua dari tiga hari tidak diposting lagi. */
export async function dariUmpan(b, f = fetch, now = Date.now()) {
  const r = await f(b.umpan, { headers: { accept: 'application/feed+json, application/json' }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  const j = r?.ok ? await r.json().catch(() => null) : null;
  const https = (u) => (/^https:\/\//.test(u || '') ? String(u) : '');
  return (Array.isArray(j?.items) ? j.items : [])
    .map((x) => ({ at: Date.parse(x.date_published), id: String(x.id || x.url || '').replace(/[/?#]+$/, '').split('/').pop().slice(0, 100), judul: String(x.title ?? '').trim(), ringkas: String(x.summary ?? '').trim(), tautan: https(x.url), gambar: https(x.image), alt: String(x.title ?? ''), tagar: tagarBerita(b, x.tags) }))
    .filter((x) => x.id && x.judul && x.tautan && x.at <= now && now - x.at < 3 * HARI)
    .sort((x, y) => x.at - y.at)
    .map(({ at, ringkas, ...x }) => ({ ...x, teks: [x.judul, ringkas].filter(Boolean).join('\n\n'), bentuk: 'tautan' }));
}

/** Slot ke-berapa yang sudah tiba hari ini (0-based), atau -1 bila belum ada. */
export function slotTiba(kc, now) {
  if (!kc.jatah) return -1;
  const hari = hariWib(now);
  const awal = Date.parse(`${hari}T${kc.mulai}:00Z`) - WIB_MS;
  const akhir = Date.parse(`${hari}T${kc.selesai}:00Z`) - WIB_MS;
  if (now < awal) return -1;
  const jarak = (akhir - awal) / kc.jatah;
  return Math.min(kc.jatah - 1, Math.floor((now - awal) / jarak));
}
/** Konten berikutnya untuk sebuah kanal: yang belum pernah dipakai (urut daftar), lalu yang paling lama dipakai (`ulang`). */
export function kontenUntuk(konten, platform, pakai = {}, ulang = true) {
  const cocok = konten.filter((x) => (!Array.isArray(x.platform) || !x.platform.length || x.platform.includes(platform)) && (x.gambar || !['instagram', 'pinterest'].includes(platform)));
  return cocok.find((x) => !pakai[x.id]) ?? (ulang ? cocok : []).reduce((a, x) => (!a || pakai[x.id] < pakai[a.id] ? x : a), null);
}
/** Ayrshare dihitung per bulan: kuotanya dibagi rata, supaya tidak habis di awal bulan. */
const bolehHariIni = (status, now) => {
  if (!status.kuota) return true;
  const d = new Date(now);
  const hariBulan = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return status.kuota.terpakai < Math.ceil((status.kuota.batas * d.getUTCDate()) / hariBulan);
};

/** Satu posting: klaim slotnya, kirim, catat hasilnya. Mengembalikan 'terbit' | 'gagal' | 'diambil'. */
async function posting(env, b, k, { A, kc }, item, key, slot, now, f, tunggu) {
  const at = new Date(now).toISOString();
  const catatan = { bisnis: b.id, kanal: k.id, platform: k.platform, slot, konten: item.id ?? '', judul: String(item.judul || item.teks || '').split('\n')[0].slice(0, 90), status: 'memposting', url: '', galat: '', at };
  if (!(await tulis(env.STORE, key, catatan, { onlyIf: { etagDoesNotMatch: '*' } }))) return { status: 'diambil' };
  try {
    const r = await A.kirim(env, b, kc, item, f, ...(tunggu ? [tunggu] : []));
    const hasil = { ...catatan, status: 'terbit', url: r.url, ...(r.rincian ? { rincian: r.rincian } : {}) };
    await tulis(env.STORE, key, hasil);
    return hasil;
  } catch (e) {
    const hasil = { ...catatan, status: 'gagal', galat: String(e?.message || e).slice(0, 300), pasti: e?.pasti ?? false };
    await tulis(env.STORE, key, hasil);
    return hasil;
  }
}

/** Satu putaran cron: kanal menyala yang slotnya sudah tiba dan belum diposting, paling banyak PER_PUTARAN posting. */
export async function tick(env0, f = fetch, now = Date.now(), tunggu) {
  const env = await siapkan(env0);
  const out = {};
  const hari = padat(hariWib(now));
  const antre = [];
  await Promise.all(BISNIS.filter((b) => b.kanal.length).map(async (b) => {
    const [cfg, jejak] = await Promise.all([bacaCfg(env, b), baca(env.STORE, kunci(b.id, 'jejak.json'))]);
    if (!cfg.aktif) return;
    for (const k of b.kanal) {
      const kc = cfg.kanal[k.id];
      const tanda = `${b.id}/${k.id}`;
      if (!kc.aktif) continue;
      if (!ADAPTOR[k.platform]) { out[tanda] = 'adaptor_belum'; continue; }
      const n = slotTiba(kc, now);
      if (n < 0) { out[tanda] = 'nanti'; continue; }
      const slot = `${hari}_${n}`;
      const lama = jejak?.slot?.[k.id] ?? '';
      if (lama === slot) { out[tanda] = 'sudah'; continue; }
      antre.push({ b, k, cfg, kc, n, slot, lama });
    }
  }));
  // kanal yang paling lama tidak memposting didahulukan
  antre.sort((x, y) => (x.lama < y.lama ? -1 : x.lama > y.lama ? 1 : 0));
  let sisa = PER_PUTARAN;
  for (const { b, k, cfg, kc: kc0, n, slot } of antre) {
    const tanda = `${b.id}/${k.id}`;
    if (!sisa) { out[tanda] = 'putaran_berikutnya'; continue; }
    const J = await jalur(env, b, k, k.platform === 'ayrshare' ? await untukAyrshare(env, b, cfg, kc0, now) : kc0, now);
    if (J.m) { out[tanda] = 'belum_siap'; continue; }
    if (k.platform === 'ayrshare' && !bolehHariIni(await Ayrshare.keadaan(env, b, J.kc, now), now)) { out[tanda] = 'kuota_hari_ini'; continue; }
    const jejak = (await baca(env.STORE, kunci(b.id, 'jejak.json'))) ?? {};
    const konten = await bacaKonten(env, b, f, now);
    const pakai = jejak.pakai?.[k.id] ?? {};
    const item = kontenUntuk(konten, k.platform, pakai, !b.umpan);
    if (!item) { out[tanda] = b.umpan ? 'menunggu_berita' : 'tanpa_konten'; continue; }
    sisa -= 1;
    const r = await posting(env, b, k, J, item, kunci(b.id, `riwayat/${hari}/${k.id}_${n}.json`), n, now, f, tunggu);
    const masih = new Set(konten.map((x) => x.id));
    const pakaiBaru = Object.fromEntries(Object.entries({ ...pakai, ...(r.status === 'terbit' ? { [item.id]: hari } : {}) }).filter(([id, h]) => masih.has(id) || h > padat(hariWib(now - 120 * HARI))));
    await tulis(env.STORE, kunci(b.id, 'jejak.json'), { slot: { ...jejak.slot, [k.id]: slot }, pakai: { ...jejak.pakai, [k.id]: pakaiBaru } });
    out[tanda] = r.status;
  }
  return out;
}

/** Posting sekarang ke satu kanal (tombol „Coba posting“ di portal, atau workflow uji): item sendiri atau konten berikutnya. */
export async function kirimSekarang(env0, id, kanalId, item0, f = fetch, now = Date.now(), tunggu) {
  const env = await siapkan(env0);
  const b = bisnisDari(id), k = kanalDari(b, kanalId);
  if (!b || !k) throw new Error('kanal');
  if (!ADAPTOR[k.platform]) throw new Error('adaptor');
  const cfg = await bacaCfg(env, b);
  const J = await jalur(env, b, k, k.platform === 'ayrshare' ? await untukAyrshare(env, b, cfg, cfg.kanal[k.id], now) : cfg.kanal[k.id], now);
  if (J.m) return { status: 'belum_siap', galat: J.m };
  const jejak = (await baca(env.STORE, kunci(b.id, 'jejak.json'))) ?? {};
  const item = item0 ? rapikanItem(item0) : kontenUntuk(await bacaKonten(env, b, f, now), k.platform, jejak.pakai?.[k.id], !b.umpan);
  if (!item) return { status: 'belum_siap', galat: 'Belum ada konten untuk kanal ini.' };
  const hari = padat(hariWib(now));
  const r = await posting(env, b, k, J, item, kunci(id, `riwayat/${hari}/${k.id}_uji${now}.json`), 'uji', now, f, tunggu);
  if (r.status === 'terbit' && item.id) await tulis(env.STORE, kunci(id, 'jejak.json'), { ...jejak, pakai: { ...jejak.pakai, [k.id]: { ...(jejak.pakai?.[k.id] ?? {}), [item.id]: hari } } });
  return r;
}
/** Konten kiriman portal: hanya kolom yang dikenal, tautan dan gambar wajib https. */
export function rapikanItem(v) {
  const s = (x, n) => String(x ?? '').trim().slice(0, n);
  const url = (x) => { try { const u = new URL(s(x, 2000)); return u.protocol === 'https:' ? u.href : ''; } catch { return ''; } };
  const item = { id: s(v.id, 80), judul: s(v.judul, 100), teks: s(v.teks, 3000), ...(v.pendek ? { pendek: s(v.pendek, 400) } : {}), tautan: url(v.tautan), gambar: url(v.gambar), alt: s(v.alt, 500), tagar: (Array.isArray(v.tagar) ? v.tagar : s(v.tagar, 300).split(/[\s,]+/)).map((t) => s(t, 40)).filter(Boolean).slice(0, 10), ...(v.bentuk === 'tautan' ? { bentuk: 'tautan' } : {}) };
  if (!item.teks) throw new Error('teks');
  return item;
}

/** Setiap cron: token setiap sambungan yang ada diperbarui; sambungan yang bisa menyambung sendiri disambungkan. */
export async function rawat(env0, f = fetch, now = Date.now()) {
  const env = await siapkan(env0);
  const out = {};
  for (const [p, A] of [...[...BERSAMA].map((x) => [x, ADAPTOR[x]]), ['buffer', Buffer]]) out[p] = await A.rawatToken(env, null, f, now).catch((e) => String(e?.message || e).slice(0, 120));
  for (const b of BISNIS) {
    for (const p of new Set(b.kanal.map((k) => k.platform))) {
      if (!ADAPTOR[p] || BERSAMA.has(p)) continue;
      const r = await ADAPTOR[p].rawatToken(env, b, f, now).catch((e) => String(e?.message || e).slice(0, 120));
      if (r !== 'tidak_tersambung') out[`${b.id}/${p}`] = r;
    }
  }
  return out;
}

/** Ringkasan untuk portal: setiap bisnis dengan kanal, keadaan sambungan, jatah dan riwayat 7 hari — tanpa kunci. */
export async function ringkasan(env0, now = Date.now(), f = fetch) {
  const env = await siapkan(env0);
  const hari = padat(hariWib(now));
  const batas = padat(hariWib(now - 7 * HARI));
  const bisnis = await Promise.all(BISNIS.map(async (b) => {
    const dasar = { id: b.id, kode: b.kode, nama: b.nama, repo: b.repo, situs: b.situs, ringkas: b.ringkas, berita: Boolean(b.umpan) };
    if (!b.kanal.length) return { ...dasar, aktif: false, konten: 0, hariIni: 0, kanal: [], riwayat: [] };
    const awalan = kunci(b.id, 'riwayat/');
    const [cfg, konten, l] = await Promise.all([bacaCfg(env, b), bacaKonten(env, b, f, now), env.STORE.list({ prefix: awalan, startAfter: `${awalan}${batas}`, limit: 1000 })]);
    const kunciRiwayat = l.objects.map((o) => o.key).filter((x) => x.slice(awalan.length, awalan.length + 8) >= batas);
    const riwayat = (await Promise.all(kunciRiwayat.sort().reverse().slice(0, 12).map((x) => baca(env.STORE, x)))).filter(Boolean).sort((x, y) => (x.at < y.at ? 1 : -1));
    const kanal = await Promise.all(b.kanal.map(async (k) => {
      const A = ADAPTOR[k.platform];
      const kc = cfg.kanal[k.id];
      const dasarKanal = { id: k.id, platform: k.platform, nama: PLATFORM[k.platform].nama, akunNama: k.akun, catatan: k.catatan ?? '', adaptor: Boolean(A), ...kc, maks: PLATFORM[k.platform].maks, secret: namaSecret(k.platform, b) };
      if (!A) return { ...dasarKanal, sambungan: null, masalah: 'Belum dipindah ke aisign.', berikutnya: '' };
      const J = await jalur(env, b, k, k.platform === 'ayrshare' ? await untukAyrshare(env, b, cfg, kc, now) : kc, now);
      const s = await J.A.keadaan(env, b, J.kc, now);
      const item = kontenUntuk(b.umpan ? [...konten].reverse() : konten, k.platform, {});
      return { ...dasarKanal, sambungan: s, masalah: J.m ?? '', berikutnya: item ? String(item.judul || item.teks).split('\n')[0].slice(0, 90) : '' };
    }));
    return { ...dasar, aktif: cfg.aktif, konten: konten.length, hariIni: kunciRiwayat.filter((x) => x.slice(awalan.length, awalan.length + 8) === hari).length, kanal, riwayat };
  }));
  const ayr = await Ayrshare.keadaan(env, null, { tujuan: Ayrshare.TUJUAN }, now);
  return { platform: PLATFORM, ayrshare: { aplikasi: ayr.aplikasi, tujuan: ayr.tujuan, kuota: ayr.kuota }, buffer: await Buffer.daftar(env), bisnis };
}

/** Apakah kanal LinkedIn situs itu memposting atas nama halaman (izin organisasi diminta saat menyambung). */
export async function linkedinPakaiHalaman(env, b) {
  const c = await bacaCfg(env, b);
  return b.kanal.some((k) => k.platform === 'linkedin' && Boolean(c.kanal[k.id].org));
}
