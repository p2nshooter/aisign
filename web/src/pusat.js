/**
 * Pusat autopost per bisnis (pemilik, 28 Des 2026: „central kan semuanya skrg melalui aisign, design aisign agar mampu
 * memisahkan setiap bisnis di github/p2nshooter, pisahkan dulu, jika sudah terpisah rapih baru kita tulis promosinya“).
 *
 * Penyimpanan R2 per bisnis, tidak pernah bercampur:
 *   aisign/bisnis/<id>/cfg.json                    { aktif, kanal: { <kanal>: { aktif, jatah, mulai, selesai, org } } }
 *   aisign/bisnis/<id>/konten.json                 [ { id, teks, tautan, tagar[], gambar, alt, platform[] } ] — masih kosong
 *   aisign/bisnis/<id>/riwayat/<YYYYMMDD>/<kanal>_<n>.json   satu catatan per slot posting (dibuat sekali)
 *
 * Jadwal: jatah posting sehari dibagi rata di antara jam mulai–selesai (WIB). Slot ke-n jatuh pada mulai + n × jarak; setiap
 * cron mengambil slot yang sudah tiba lewat penulisan sekali-saja di R2, jadi cron yang bertumpuk tidak memposting dua kali.
 * Bisnis atau kanal yang mati, kanal tanpa adaptor, dan bisnis tanpa konten dilewati. Semua MATI sampai pemilik
 * menyalakannya di portal. Penyimpanan: R2 saja.
 */
import { BISNIS, PLATFORM, bisnisDari, jatahBawaan } from './bisnis.js';
import * as LinkedIn from './linkedin.js';
import * as Pinterest from './pinterest.js';
import * as Threads from './threads.js';
import * as Instagram from './instagram.js';
import * as Facebook from './facebook.js';

export const WIB_MS = 7 * 3_600_000;
const JAM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Adaptor per platform yang sudah dipindah ke aisign. Platform lain tercatat tetapi belum memposting. */
export const ADAPTOR = { linkedin: LinkedIn, pinterest: Pinterest, threads: Threads, instagram: Instagram, facebook: Facebook };

async function baca(B, key) { const o = await B.get(key); if (!o) return null; try { return JSON.parse(await o.text()); } catch { return null; } }
const tulis = (B, key, v, opsi = {}) => B.put(key, JSON.stringify(v), { httpMetadata: { contentType: 'application/json' }, ...opsi });
const kunci = (id, sisa) => `aisign/bisnis/${id}/${sisa}`;

export const hariWib = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);
const menit = (jam) => Number(jam.slice(0, 2)) * 60 + Number(jam.slice(3));

/** Pengaturan bawaan sebuah bisnis: semuanya mati, jatah dari daftar platform. */
export function cfgBawaan(b) {
  return { aktif: false, kanal: Object.fromEntries(b.kanal.map((k) => [k.id, { aktif: false, jatah: jatahBawaan(k), mulai: '07:00', selesai: '22:00', org: '' }])) };
}
/** Pengaturan tersimpan atau kiriman portal → pengaturan yang sah untuk bisnis itu (kanal bisnis lain tidak bisa masuk). */
export function rapikan(b, v, dasar = cfgBawaan(b)) {
  const c = structuredClone(dasar);
  if (!v || typeof v !== 'object') return c;
  if (typeof v.aktif === 'boolean') c.aktif = v.aktif;
  for (const k of b.kanal) {
    const x = v.kanal?.[k.id] ?? {};
    const d = c.kanal[k.id];
    if (typeof x.aktif === 'boolean') d.aktif = x.aktif;
    const n = Number(x.jatah);
    if (Number.isInteger(n) && n >= 0) d.jatah = Math.min(n, PLATFORM[k.platform].maks);
    if (JAM_RE.test(String(x.mulai ?? ''))) d.mulai = String(x.mulai);
    if (JAM_RE.test(String(x.selesai ?? ''))) d.selesai = String(x.selesai);
    if (typeof x.org === 'string') d.org = x.org.replace(/\D/g, '').slice(0, 20);
    if (menit(d.selesai) <= menit(d.mulai)) d.selesai = dasar.kanal[k.id].selesai;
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
export const bacaKonten = async (env, id) => { const k = await baca(env.STORE, kunci(id, 'konten.json')); return Array.isArray(k) ? k : []; };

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
const nomorHari = (hari) => Math.floor(Date.parse(`${hari}T00:00:00Z`) / 86_400_000);
/** Konten untuk slot ini: bergilir di antara konten bisnis yang cocok dengan platformnya. */
export function kontenUntuk(konten, platform, hari, n, jatah) {
  const cocok = konten.filter((x) => !Array.isArray(x.platform) || !x.platform.length || x.platform.includes(platform));
  return cocok.length ? cocok[(nomorHari(hari) * Math.max(jatah, 1) + n) % cocok.length] : null;
}

/** Satu putaran cron: setiap bisnis yang menyala, setiap kanalnya yang menyala, paling banyak satu posting per kanal. */
export async function tick(env, f = fetch, now = Date.now()) {
  const out = {};
  for (const b of BISNIS) {
    const cfg = await bacaCfg(env, b);
    if (!cfg.aktif) continue;
    const konten = await bacaKonten(env, b.id);
    const hari = hariWib(now);
    for (const k of b.kanal) {
      const kc = cfg.kanal[k.id];
      const tanda = `${b.id}/${k.id}`;
      if (!kc.aktif) continue;
      const A = ADAPTOR[k.platform];
      if (!A) { out[tanda] = 'adaptor_belum'; continue; }
      const n = slotTiba(kc, now);
      if (n < 0) { out[tanda] = 'nanti'; continue; }
      const item = kontenUntuk(konten, k.platform, hari, n, kc.jatah);
      if (!item) { out[tanda] = 'tanpa_konten'; continue; }
      const m = await A.masalah(env, kc, now);
      if (m) { out[tanda] = 'belum_siap'; continue; }
      const key = kunci(b.id, `riwayat/${hari.replace(/-/g, '')}/${k.id}_${n}.json`);
      const at = new Date(now).toISOString();
      const catatan = { bisnis: b.id, kanal: k.id, platform: k.platform, slot: n, konten: item.id ?? '', status: 'memposting', url: '', galat: '', at };
      if (!(await tulis(env.STORE, key, catatan, { onlyIf: { etagDoesNotMatch: '*' } }))) { out[tanda] = 'diambil'; continue; }
      try {
        const r = await A.kirim(env, kc, item, f);
        await tulis(env.STORE, key, { ...catatan, status: 'terbit', url: r.url });
        out[tanda] = 'terbit';
      } catch (e) {
        await tulis(env.STORE, key, { ...catatan, status: 'gagal', galat: String(e?.message || e).slice(0, 300), pasti: e?.pasti ?? false });
        out[tanda] = 'gagal';
      }
    }
  }
  return out;
}

/** Ringkasan untuk portal: setiap bisnis dengan kanal, jatah, keadaan dan riwayat 7 hari — tanpa kunci. */
export async function ringkasan(env, now = Date.now()) {
  const [li, pinterest, threads, instagram, facebook] = await Promise.all([LinkedIn.keadaan(env), Pinterest.keadaan(env), Threads.keadaan(env), Instagram.keadaan(env), Facebook.keadaan(env)]);
  const batas = hariWib(now - 7 * 86_400_000).replace(/-/g, '');
  const bisnis = [];
  for (const b of BISNIS) {
    const cfg = await bacaCfg(env, b);
    const konten = await bacaKonten(env, b.id);
    const riwayat = [];
    if (b.kanal.length) {
      let cursor;
      const keys = [];
      do {
        const l = await env.STORE.list({ prefix: kunci(b.id, 'riwayat/'), cursor, limit: 1000 });
        for (const o of l.objects) if ((/riwayat\/(\d{8})\//.exec(o.key)?.[1] ?? '') >= batas) keys.push(o.key);
        cursor = l.truncated ? l.cursor : undefined;
      } while (cursor);
      for (const key of keys.sort().reverse().slice(0, 30)) { const r = await baca(env.STORE, key); if (r) riwayat.push(r); }
    }
    bisnis.push({
      id: b.id, nama: b.nama, repo: b.repo, situs: b.situs, ringkas: b.ringkas, aktif: cfg.aktif, konten: konten.length,
      kanal: b.kanal.map((k) => ({ id: k.id, platform: k.platform, akun: k.akun, catatan: k.catatan ?? '', adaptor: Boolean(ADAPTOR[k.platform]), ...cfg.kanal[k.id], maks: PLATFORM[k.platform].maks })),
      riwayat,
    });
  }
  return { platform: PLATFORM, linkedin: li, pinterest, threads, instagram, facebook, bisnis };
}

/** Apakah ada kanal LinkedIn yang memposting atas nama halaman (izin organisasi diminta saat menyambung). */
export async function linkedinPakaiHalaman(env) {
  for (const b of BISNIS) {
    if (!b.kanal.some((k) => k.platform === 'linkedin')) continue;
    const c = await bacaCfg(env, b);
    if (b.kanal.some((k) => k.platform === 'linkedin' && c.kanal[k.id].org)) return true;
  }
  return false;
}
