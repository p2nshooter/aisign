/**
 * Bahan promosi, dibaca langsung dari situsnya sendiri: judul, keterangan, dan gambar yang memang tampil di sana. Tidak ada
 * AI dan tidak ada layanan berbayar; teksnya dirapikan dengan aturan tetap di bawah.
 *
 *   axtoIo, rubiy     mengalir: ribuan karya, dipilih bergiliran per galeri; satu karya dipromosikan sekali
 *   axtoDev, luaja, xaa   tetap: daftar tulisan (isi-*.mjs) + halaman situs; dipakai berurutan, lalu diulang yang paling lama
 *
 * Bahasa Inggris saja (pemilik, 28 Des 2026). Tidak menyebut harga (berubah-ubah), tidak menjanjikan keuntungan, tidak menyebut
 * cara karya dibuat.
 */
import { createHash } from 'node:crypto';
import { APLIKASI, NEGARA, PROMPT_PER_BIDANG } from './isi-axto-dev.mjs';
import { FRASA, BUKU, INFO } from './isi-luaja.mjs';
import { XAA } from './isi-xaa.mjs';

/** Naikkan bila rancangan kartu berubah: semua kartu dibuat ulang. */
export const VERSI = 1;

const KEPALA = { 'user-agent': 'Mozilla/5.0 (compatible; AISIGN)' };
export async function ambil(url, sebagai = 'text') {
  for (let i = 0; ; i += 1) {
    try {
      const r = await fetch(url, { headers: KEPALA, signal: AbortSignal.timeout(30_000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return sebagai === 'text' ? await r.text() : Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (i >= 2) throw new Error(`${new URL(url).host}: ${e.message}`);
      await new Promise((s) => setTimeout(s, 1500 * (i + 1)));
    }
  }
}
/** Jalankan `f` untuk setiap isi `daftar`, `n` sekaligus; hasilnya tetap berurutan. */
export async function paralel(daftar, n, f) {
  const out = new Array(daftar.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, daftar.length) }, async () => { while (i < daftar.length) { const k = i; i += 1; out[k] = await f(daftar[k], k); } }));
  return out;
}
export const sidik = (x, n = 10) => createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex').slice(0, n);

const ENTITAS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '’', nbsp: ' ', '#39': '’', '#x27': '’' };
const bersih = (h) => String(h ?? '').replace(/<!--.*?-->/gs, '').replace(/<[^>]+>/g, ' ').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => ENTITAS[e.toLowerCase()] ?? (e[0] === '#' ? String.fromCodePoint(/x/i.test(e[1]) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : m)).replace(/\s+/g, ' ').replace(/ ([.,;:!?])(?=\s|$)/g, '$1').trim();
const rapi = (s) => bersih(s).replace(/(\w)'(\w)/g, '$1’$2').replace(/"([^"]*)"/g, '“$1”');
const meta = (h, n) => bersih((new RegExp(`<meta (?:name|property)="${n}" content="([^"]*)"`).exec(h) ?? [])[1]);
/** Objek JSON-LD bertipe `t` di sebuah halaman. */
export function jsonLd(h, t) {
  for (const [, x] of h.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) {
    try { const j = JSON.parse(x); const o = [].concat(j['@graph'] ?? j).find((y) => [].concat(y['@type']).includes(t)); if (o) return o; } catch { /* bukan JSON */ }
  }
  return null;
}
/** Kalimat utuh sampai `maks` karakter. */
export function kalimat(teks, maks) {
  const L = String(teks).match(/[^.!?…]+(?:[.!?…]+[”’"')]*|$)\s*/g) ?? [];
  let out = '';
  for (const k of L) { if ((out + k).trim().length > maks) break; out += k; }
  return out.trim();
}
/** Versi pendek: kalimat utuh bila muat, kalau tidak dipotong rapi di koma atau spasi. */
export const singkat = (teks, maks) => { const k = kalimat(teks, maks); if (k) return k; const p = String(teks).slice(0, maks - 1); const i = p.lastIndexOf(', '); return `${(i > maks * 0.5 ? p.slice(0, i) : p.replace(/\s+\S*$/, '')).replace(/[,;:]$/, '')}…`; };
/** Kalimat hiasan yang tidak menjelaskan karyanya. */
const HIASAN = /^(this|the) (painting|piece|work|artwork|image|composition|scene|video|edition)\b.*\b(evok|invit|captur|remind|reflect|represent|symboli|speaks|celebrat)|\b(evokes|evoking|inviting (the )?viewers?|invites (the )?viewers?|testament to|sense of (timeless|wonder|serenity|mystery))/i;
export const tanpaHiasan = (s) => { const L = String(s).match(/[^.!?…]+(?:[.!?…]+[”’"')]*|$)\s*/g) ?? []; const p = L.filter((k) => !HIASAN.test(k.trim())); return (p.length ? p : L.slice(0, 1)).join('').trim(); };
/** Tema yang tidak cocok untuk promosi umum, merek orang lain, dan cara pembuatan. */
const TOLAK = /\b(slave|slavery|bonded|blood|corpse|dead|death|kill|murder|suicide|weapon|gun|nude|naked|erotic|drug|terror|holocaust|swastika|crucif|allah|quran|qur[’']an|prophet|jesus|christ|ai|a\.i\.|artificial intelligence|generated|midjourney|disney|marvel|ferrari|porsche|mercedes|bmw|audi|lamborghini|bugatti|tesla|harley|rolex|nike|apple|google|trump|putin)\b/i;
export const layak = (...s) => !TOLAK.test(s.join(' '));

const lokasi = (xml, re) => [...new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).filter((u) => re.test(u)))];
/** Galeri yang gilirannya paling jauh tertinggal didahulukan: (sudah dipakai + 1) / bobot terkecil. */
export function giliran(kelompok, terpakai, bobot = {}) {
  const n = { ...terpakai };
  const sisa = Object.fromEntries(Object.entries(kelompok).map(([g, l]) => [g, [...l]]));
  return { berikut() {
    const g = Object.keys(sisa).filter((x) => sisa[x].length).sort((a, b) => ((n[a] ?? 0) + 1) / (bobot[a] ?? 1) - ((n[b] ?? 0) + 1) / (bobot[b] ?? 1) || (a < b ? -1 : 1))[0];
    if (!g) return null;
    n[g] = (n[g] ?? 0) + 1;
    return { g, x: sisa[g].shift() };
  } };
}
const pilih = (id, daftar) => daftar[parseInt(sidik(id, 8), 16) % daftar.length];

/* ── axto.io: karya museum ── */
const BOBOT_AXTO = { 'atelier/sawah-desa-foto': 2.5, 'atelier/subuh-di-pematang': 2, 'works/ocean-worlds': 2, 'works/cosmos': 2, 'works/wild-earth': 2, 'works/art-nature': 1.5, 'atelier/kidung-krayon': 0.6, 'atelier/kerajaan-besi': 0.4, 'atelier/kerajaan-yaser': 0.4, 'atelier/seri-fantasi': 0.6, 'atelier/veilum': 0.6, 'atelier/sang-bijak-blockchain': 0.3, 'works/vehicles': 0.7 };
/** Video, seri bertema berat atau keagamaan, karya mitra, dan seri yang isinya terlalu sedikit. */
const LEWATI_AXTO = /\/(sawah-desa-video|archeon|kronik-kerajaan|mahkota-muda|bukti-keyakinan|nft-partner|aurelion|kemajemukan|flagship-odyssey|futurisme-nusantara)\//;
const TAGAR_AXTO = [[/sawah-desa|subuh/, ['Photography', 'RiceFields', 'Indonesia']], [/ocean/, ['OceanArt', 'DigitalArt', 'WildlifeArt']], [/cosmos/, ['SpaceArt', 'DigitalArt', 'Astronomy']], [/wild-earth/, ['WildlifeArt', 'DigitalArt', 'Nature']], [/art-nature|verdantia/, ['NatureArt', 'DigitalArt', 'ContemporaryArt']], [/vehicles/, ['DigitalArt', 'Machines', 'ContemporaryArt']], [/fine-art/, ['FineArt', 'ClassicalArt', 'OilPainting']], [/conceptual/, ['ConceptualArt', 'ContemporaryArt', 'Minimalism']], [/cinematic/, ['CinematicArt', 'DigitalArt', 'ContemporaryArt']], [/krayon/, ['Illustration', 'FamilyArt', 'DigitalArt']], [/./, ['DigitalArt', 'ContemporaryArt', 'ArtOfTheDay']]];
const PENUTUP_AXTO = ['One original, recorded on Base.', 'A single edition: 1 of 1 on Base.', 'There is only one. 1 of 1, on Base.', '1 of 1, with its owner recorded on Base.'];
const huruf = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()) : s);
export function karyaAxto(url, h) {
  const d = jsonLd(h, 'VisualArtwork');
  if (!d?.name || !/^https:\/\//.test(d.image ?? '')) return null;
  const jalur = url.split('/en/')[1].replace(/\/$/, '');
  const [jenis, galeri, no] = jalur.split('/');
  const judul = rapi(d.name).replace(/ — .*$/, '');
  let ket = rapi(String(d.description).split('\n\n')[0]);
  let aula = rapi(d.isPartOf ?? '');
  if (jenis === 'works') {
    aula = rapi((/<title>([^<]*)/.exec(h) ?? [])[1] ?? '').split(' — ')[2] ?? '';
    const i = ket.search(/A (?:photoreal )?living canvas/);
    ket = (i < 0 ? ket : ket.slice(i)).replace(/photoreal /, '').replace(/(one )breathtaking /, '$1').replace(/\s*The camera tours.*$/, '');
  } else if (jenis === 'paviliun') aula = huruf(aula.split(' — ').pop());
  else aula = aula.replace(/ — .*$/, '');
  if (ket.startsWith(`${judul}:`)) ket = ket.slice(judul.length + 1).trim().replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  ket = kalimat(tanpaHiasan(ket.replace(/\n/g, ' ')), 420);
  if (judul.length < 4 || judul.length > 70 || ket.length < 50 || !aula || !layak(judul, ket, aula)) return null;
  const foto = /photograph/i.test(d.artMedium ?? '');
  const akhir = `${foto ? `Original photograph from “${aula}”` : `From “${aula}”`}, AXTO Museum. ${pilih(jalur, PENUTUP_AXTO)}`;
  return { id: `${galeri}-${no}`, kelompok: `${jenis}/${galeri}`, judul, teks: `${judul}\n\n${ket}\n\n${akhir}`, pendek: `${judul}. ${singkat(ket, 160)}\n\n“${aula}”, AXTO Museum. 1 of 1.`, tautan: url, tagar: [...TAGAR_AXTO.find(([re]) => re.test(jalur))[1], 'NFTArt', 'AXTOMuseum'], alt: `${judul}: ${kalimat(ket, 380) || ket.slice(0, 380)}`, kartu: { jenis: 'axto', karya: d.image, judul, aula, foto } };
}
export const axtoIo = {
  bobot: BOBOT_AXTO,
  async daftar() {
    const out = {};
    for (const u of lokasi(await ambil('https://axto.io/sitemap.xml'), /^https:\/\/axto\.io\/en\/(paviliun|atelier|works|salon)\/[^/]+\/\d+\/$/)) if (!LEWATI_AXTO.test(u)) (out[u.split('/').slice(4, 6).join('/')] ??= []).push(u);
    for (const l of Object.values(out)) l.sort((a, b) => (sidik(a) < sidik(b) ? -1 : 1));
    return out;
  },
  id: (u) => u.split('/').slice(5, 7).join('-'),
  async karya(u) { const h = await ambil(u); return h ? karyaAxto(u, h) : null; },
};

/* ── rubiy.de: karya sepuluh aula ── */
const TAGAR_AULA = { 'Old Masters': ['OldMasters', 'ClassicalArt'], Impressions: ['Impressionism', 'LandscapePainting'], Modern: ['ModernArt', 'ArtDeco'], Abstraction: ['AbstractArt', 'ColorField'], 'Legends & Myths': ['FantasyArt', 'Mythology'], Whimsy: ['WhimsicalArt', 'AnimalPortrait'], Landscapes: ['LandscapeArt', 'NatureArt'], 'Still Life & Botanicals': ['StillLife', 'BotanicalArt'], Portraits: ['PortraitArt', 'Portrait'], Dreamworlds: ['Surrealism', 'DreamArt'] };
const PENUTUP_RUBIY = ['Made to order on artist canvas, as an art print, or as something for every day.', 'Yours as a canvas, an art print or an everyday companion, made to order.', 'Choose the canvas, the print or the cup. Each one is made when you order it.', 'Printed for you on canvas or paper and delivered to your wall.'];
export function karyaRubiy(url, h) {
  const d = jsonLd(h, 'VisualArtwork');
  const cerita = rapi((/<div class="story">(.*?)<\/div>/s.exec(h) ?? [])[1]).replace(/^The story\s*/i, '');
  const judul = rapi(d?.name), aula = rapi(d?.isPartOf?.name);
  const ket = kalimat(cerita, 400);
  if (!d?.image || !judul || judul.length > 70 || ket.length < 80 || !aula || !layak(judul, ket)) return null;
  const id = url.split('/').pop();
  return { id, kelompok: aula, judul, teks: `${judul}\n\n${ket}\n\n${pilih(id, PENUTUP_RUBIY)} From the hall “${aula}” at Rubiy.`, pendek: `${judul}. ${singkat(ket, 160)}\n\nOn canvas or as a print, from Rubiy.`, tautan: url, tagar: [...(TAGAR_AULA[aula] ?? ['ArtPrint', 'Painting']), 'WallArt', 'CanvasPrint', 'HomeDecor'], alt: `“${judul}”, a painting from the hall ${aula} at Rubiy, shown on a wall.`, kartu: { jenis: 'rubiy', karya: d.image, judul, aula } };
}
export const rubiy = {
  bobot: {},
  async daftar() {
    const out = {};
    for (const u of new Set((await ambil('https://rubiy.de/sitemap.xml')).match(/https:\/\/rubiy\.de\/en\/werk\/[\w-]+/g))) (out[u.split('/').pop().replace(/-\d+$/, '')] ??= []).push(u);
    for (const l of Object.values(out)) l.sort((a, b) => (sidik(a) < sidik(b) ? -1 : 1));
    return out;
  },
  id: (u) => u.split('/').pop(),
  async karya(u) { const h = await ambil(u); return h ? karyaRubiy(u, h) : null; },
};

/* ── luaja.com ── */
const BAHASA = { de: ['German', ['LearnGerman', 'DeutschLernen', 'German'], 'jerman'], en: ['English', ['LearnEnglish', 'EnglishGrammar', 'EnglishLearning'], 'inggris'], ja: ['Japanese', ['LearnJapanese', 'JLPT', 'Nihongo'], 'jepang'] };
const JALUR_INGGRIS = { Beginner: 'beginner', Elementary: 'elementary', 'Pre-Intermediate': 'pre-intermediate', Intermediate: 'intermediate', 'Upper-Intermediate': 'upper-intermediate', Advanced: 'advanced', Proficiency: 'proficiency' };
const LUAJA = 'https://luaja.com/en/';
const PENJELASAN = 'Explanations are currently in Indonesian.';
export const LUAJA_ISI = () => {
  const frasa = FRASA.map(([b, lv, f, baca, arti, catatan, contoh, contohArti]) => {
    const [nama, tagar, jalur] = BAHASA[b];
    return { id: `f-${b}-${sidik(f, 8)}`, judul: f, teks: `${f}${baca ? `\n${baca}` : ''}\n${arti}\n\n${catatan}\n\n${contoh}${contohArti ? `\n${contohArti}` : ''}\n\nThe first ${nama} lesson at LUAJA is free. ${PENJELASAN}`, pendek: `${f}${baca ? ` (${baca.replace(/\.$/, '')})` : ''}\n${arti}\n\n${singkat(catatan, 140)}`, tautan: `${LUAJA}${jalur}/${b === 'en' ? JALUR_INGGRIS[lv] : lv.toLowerCase()}`, tagar: [...tagar, 'LanguageLearning'], alt: `${nama}, level ${lv}: “${f}” means “${arti}”.`, kartu: { jenis: 'frasa', b, nama, lv, f, baca, arti, contoh, contohArti } };
  });
  const buku = BUKU.map(([b, lv, id, judul, penulis, kutip, arti]) => {
    const [nama, tagar] = BAHASA[b];
    const ruang = 168 - judul.length - penulis.length - nama.length - lv.length;
    return { id: `b-${id}`, judul: `${judul}, ${penulis}`, teks: `${judul}, by ${penulis}\n\n“${kutip}”${arti ? `\n${arti}` : ''}\n\nRead the original at LUAJA, page by page: listen to each paragraph and tap a word to hear and save it. ${nama} ${lv}. The first three pages are free.`, pendek: `${judul}, by ${penulis}\n\n“${kutip.length > ruang ? `${kutip.slice(0, ruang - 2).replace(/[,;]?\s+\S*$/, '')} …` : kutip}”\n\n${nama} ${lv}. First three pages free.`, tautan: `${LUAJA}pustaka/${id}`, tagar: [...tagar.slice(0, 2), 'ClassicBooks', 'Reading'], alt: `${judul} by ${penulis}, a ${nama} reader for level ${lv}. First line: “${kutip}”`, kartu: { jenis: 'buku', b, nama, lv, judul, penulis, kutip, arti } };
  });
  const info = INFO.map((x) => ({ id: `i-${x.id}`, judul: x.judul, teks: `${x.judul}\n\n${x.teks}\n\n${PENJELASAN}`, pendek: `${x.judul}. ${singkat(x.teks, 170)}`, tautan: `${LUAJA}${x.tautan}`, tagar: x.tagar, alt: `${x.judul}. ${x.baris.join(', ')}.`, kartu: { jenis: 'info', judul: x.judul, baris: x.baris } }));
  return selang([frasa, buku, info], [5, 2, 1]);
};
/** Selang-seling: `n[i]` isi dari kelompok ke-i setiap putaran, sampai semuanya habis. */
export function selang(kelompok, n) {
  const k = kelompok.map((l) => [...l]), out = [];
  while (k.some((l) => l.length)) k.forEach((l, i) => out.push(...l.splice(0, n[i])));
  return out;
}

/* ── axto.dev ── */
const DEV = 'https://axto.dev';
const TAGAR_BLOG = [[/ssh|ransom|phish|zero-trust|mfa|threat|soc|log|network|segment|breach|incident|vulner|patch/, ['CyberSecurity', 'InfoSec', 'SysAdmin']], [/docker|container|backup|server|edge/, ['DevOps', 'SelfHosted', 'Docker']], [/gpu|inference|model|llm|prompt|rag|agent/, ['AIEngineering', 'LLM', 'MLOps']], [/legal|law|contract/, ['LegalTech', 'LegalAI', 'LawFirm']], [/compliance|gdpr|iso|privacy/, ['Compliance', 'GDPR', 'DataPrivacy']], [/./, ['AITools', 'SaaS', 'Productivity']]];
const aplikasiDev = () => APLIKASI.map((x) => ({ id: `a-${x.id}`, judul: x.judul, teks: `${x.judul}\n\n${x.teks}`, pendek: `${x.judul}\n\n${singkat(x.teks, 180)}`, tautan: `${DEV}/${x.tautan}`, tagar: x.tagar, alt: `${x.judul} ${x.panel[0]}: ${x.panel[1].map((r) => r.filter(Boolean).join(', ')).join('; ')}.`, kartu: { jenis: 'dev', judul: x.judul, panel: x.panel } }));
export function artikelDev(url, h) {
  const d = jsonLd(h, 'BlogPosting');
  const judul = rapi(d?.headline), ket = rapi(d?.description);
  if (!judul || ket.length < 40) return null;
  const s = url.split('/').pop();
  const menit = (/(\d+)(?:<!-- -->)?\s*(?:<[^>]+>\s*)*min read/.exec(h) ?? [])[1];
  return { id: `t-${s}`, judul, teks: `${judul}\n\n${ket}${menit ? `\n\n${/^(8|11|18|8\d)$/.test(menit) ? 'An' : 'A'} ${menit}-minute read on the AXTO blog.` : ''}`, pendek: `${judul}\n\n${singkat(ket, 160)}`, tautan: url, tagar: TAGAR_BLOG.find(([re]) => re.test(s))[1], alt: `Article: ${judul}`, kartu: { jenis: 'dev', judul, kutip: kalimat(ket, 210) || ket, menit } };
}
export function promptDev(url, h) {
  const judul = rapi((/<h1[^>]*>(.*?)<\/h1>/s.exec(h) ?? [])[1]);
  const d = jsonLd(h, 'CreativeWork');
  const ket = rapi(d?.description).replace(/ A ready-to-run.*$/, '');
  const isian = [...(/Inputs you provide(.*?)How it works/s.exec(h)?.[1] ?? '').matchAll(/<(?:li|span|div|p)[^>]*>([^<]{3,60})<\//g)].map((m) => rapi(m[1])).filter((x) => !/^Fill these|^\d+$/.test(x));
  const gratis = /Free on every account/.test(h);
  if (!judul || ket.length < 30 || !isian.length) return null;
  const [bidang, s] = url.split('/').slice(-2);
  return { id: `p-${s}`, judul: `Prompt: ${judul}`, teks: `${judul}\n\n${ket}\n\nYou fill in: ${[...new Set(isian)].slice(0, 4).join(', ')}. The prompt does the rest, on your own AI.${gratis ? ' Free with an AXTO account.' : ''}`, pendek: `A ready prompt: ${judul}. ${singkat(ket, 130)}${gratis ? ' Free with an AXTO account.' : ''}`, tautan: url, tagar: ['PromptEngineering', 'AITools', { finance: 'Finance', marketing: 'Marketing', sales: 'Sales', software: 'Coding', legal: 'LegalTech', hr: 'HumanResources', business: 'Business', education: 'Education', data: 'DataAnalysis' }[bidang] ?? 'Productivity'], alt: `AXTO prompt “${judul}”. Fields: ${[...new Set(isian)].slice(0, 4).join(', ')}.`, kartu: { jenis: 'dev', judul, sub: ket, panel: ['You fill in', [...new Set(isian)].slice(0, 4).map((x) => [x, ''])] } };
}
export function negaraDev(url, h) {
  const nama = (/^AI Legal Assistant for (.*?) \|/.exec(bersih((/<title>([^<]*)/.exec(h) ?? [])[1])) ?? [])[1];
  const di = /^(United|Netherlands|Philippines|Czech|Dominican)/.test(nama ?? '') ? `the ${nama}` : nama;
  const n = Number((/research .*? law down to (\d+)/.exec(meta(h, 'description')) ?? [])[1] ?? 0);
  const t = bersih(h.replace(/<script.*?<\/script>/gs, ''));
  const sumber = [...h.matchAll(/<a [^>]*href="https?:\/\/(?!axto)[^"]+"[^>]*>(.*?)<\/a>/gs)].map((m) => bersih(m[1])).filter((x) => /[a-z]/.test(x)).map((x) => x.replace(/\s*(?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?$/i, '').trim()).filter((x) => x.length > 3 && x.length < 46 && !/WorldLII|CommonLII|Constitute|PayPal|XAA/.test(x)).slice(0, 4);
  if (!nama || !/legal system/i.test(t) || sumber.length < 2) return null;
  const s = url.split('/').pop();
  const wilayah = n > 1 ? ` It covers ${n} states, provinces and special regimes.` : '';
  return { id: `n-${s}`, judul: `Legal AI for ${di}`, teks: `Working on a matter in ${di}?\n\nAXTO Legal AI rebuilds case files, reviews contracts and drafts court documents under the law of ${di}, and cites the provisions so you can check them.${wilayah} Your documents stay in your browser. A tool for legal professionals, not a replacement for one.`, pendek: `Legal AI for ${di}: case files, contracts and court drafts under local law, with the provisions cited. Your documents stay in your browser.`, tautan: url, tagar: ['LegalTech', 'LegalAI', nama.replace(/[^A-Za-z]/g, '')], alt: `AXTO Legal AI for ${di}. Sources it cites and checks: ${sumber.join(', ')}.`, kartu: { jenis: 'dev', judul: `Legal AI for ${di}`, panel: ['Sources it cites and checks', sumber.map((x) => [x, ''])] } };
}
export const axtoDev = async () => {
  const xml = await ambil(`${DEV}/sitemap.xml`);
  const blog = lokasi(xml, /^https:\/\/axto\.dev\/blog\/[\w-]+$/);
  const bidang = {};
  for (const u of lokasi(xml, /^https:\/\/axto\.dev\/prompts\/[\w-]+\/[\w-]+$/)) (bidang[u.split('/')[4]] ??= []).push(u);
  const prompt = Object.values(bidang).flatMap((l) => l.slice(0, PROMPT_PER_BIDANG));
  const baca = (l, f) => paralel(l, 8, async (u) => { try { const h = await ambil(u); return h ? f(u, h) : null; } catch { return null; } }).then((r) => r.filter(Boolean));
  const [t, p, n] = await Promise.all([baca(blog, artikelDev), baca(prompt, promptDev), baca(NEGARA.map((c) => `${DEV}/legal-ai/${c}`), negaraDev)]);
  return selang([aplikasiDev(), t, p, n], [1, 2, 1, 1]);
};

/* ── xaa.es ── */
export const xaa = async () => XAA.map((x) => ({ id: x.id, judul: x.judul, teks: `${x.judul}\n\n${x.teks}`, pendek: `${x.judul}\n\n${singkat(x.teks, 180)}`, tautan: `https://xaa.es/${x.tautan}`, tagar: x.tagar, alt: `${x.judul} ${x.daftar.map(([a, b]) => `${a}: ${b}`).join('; ')}.`, kartu: { jenis: 'xaa', judul: x.judul, daftar: x.daftar } }));
export const luaja = async () => LUAJA_ISI();
