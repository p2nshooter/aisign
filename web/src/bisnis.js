/**
 * Daftar bisnis di github.com/p2nshooter dan kanal media sosialnya — pusat autopost aisign.my.id.
 *
 * Pemilik, 28 Des 2026: „Hapus autopost di axto.dev dan semua yg punya autopost, central kan semuanya skrg melalui aisign,
 * design aisign agar mampu memisahkan setiap bisnis di github/p2nshooter, pisahkan dulu, jika sudah terpisah rapih baru kita
 * tulis promosinya“ · „Catet aja jatah posting setiap social media“ · „tolong buatkan promosi2 nya yg siap kirim setiap hari,
 * gunakan bahasa Inggris saja, autopost“.
 *
 * Setiap bisnis terpisah: profilnya sendiri, kanalnya sendiri (akun/halaman/papan), jatah & jam per kanal, konten
 * (`aisign/bisnis/<id>/konten.json`, diisi setiap hari oleh ops/promosi.mjs) dan riwayat sendiri di R2. Tidak ada konten atau
 * kanal yang dipakai bersama antar bisnis.
 *
 *   kode    akhiran nama secret GitHub milik situs itu, mis. PINTEREST_APP_ID_RUBIY (kunci.js)
 *   nyala   autopost menyala sejak awal (perintah pemilik 28 Des 2026); bisa dimatikan di portal
 *   ig, fb  akun Instagram bawaan · ID Halaman Facebook wajib · papan: nama papan Pinterest yang dibuat bila belum ada
 *           (pemilik: „g usah pilih akun di Facebook, kirim aja sesuai promosinya tentang apa … yg wajib di face media.bahari ya,
 *           sisanya di random aja di sesuaikan apa yg sedang di posting“ → akun lain dipilih sendiri oleh adaptornya)
 *   umpan   situs berita: isinya langsung dari umpan situs itu (JSON Feed); setiap berita diposting sekali, tidak diulang
 *
 * Kunci tidak pernah ditulis di sini; kunci ada di secret repository aisign dan R2 privat (`private/…`).
 */

/** Jatah posting per kanal per hari: bawaan (dari mesin/perintah lama) dan batas aman platform. */
export const PLATFORM = {
  x: { nama: 'X', jatah: 17, maks: 17, satuan: 'posting per akun per hari', sumber: 'pemilik 30 Nov 2026: „17 postingan ke setiap akun setiap hari“ (mesin X lama di repo axto)', adapter: false },
  linkedin: { nama: 'LinkedIn', jatah: 1, maks: 6, satuan: 'posting per halaman/profil per hari', sumber: 'guardian-ai: 1 posting per merek per hari; mesin sosial lama: paling cepat 1 per 4 jam', adapter: true },
  pinterest: { nama: 'Pinterest', jatah: 48, maks: 48, satuan: 'pin per akun per hari', sumber: 'mesin sosial lama (repo axto): 1 pin per 30 menit', adapter: true },
  threads: { nama: 'Threads', jatah: 24, maks: 24, satuan: 'posting per akun per hari', sumber: 'mesin sosial lama (repo axto): 1 posting per 60 menit', adapter: true },
  instagram: { nama: 'Instagram', jatah: 3, maks: 50, satuan: 'posting bergambar per akun per hari', sumber: 'batas Meta: 100 posting lewat API per akun per 24 jam; aisign membatasi 50; wajib bergambar', adapter: true },
  facebook: { nama: 'Halaman Facebook', jatah: 3, maks: 48, satuan: 'posting per Halaman per hari', sumber: 'Meta tidak menyebut batas posting Halaman; aisign membatasi paling banyak 1 per 30 menit', adapter: true },
  telegram: { nama: 'Telegram', jatah: 144, maks: 144, satuan: 'posting per channel per hari', sumber: 'mesin Telegram lama (repo axto): NFT 1 per 10 menit, koin 1 per 30 menit; batas Telegram ±20 pesan/menit per channel', adapter: false },
  ayrshare: { nama: 'Ayrshare', jatah: 1, maks: 5, satuan: 'konten per hari (satu konten ke beberapa platform = satu hitungan)', sumber: 'kuota paket Ayrshare: 20 konten per bulan; aisign membaginya rata sepanjang bulan', adapter: true },
  youtube: { nama: 'YouTube', jatah: 6, maks: 6, satuan: 'video per channel per hari', sumber: 'workflow film aisign: YT_DAILY_UPLOADS = 6; Vdeo 6 putaran/hari, ulyah.com 5 putaran/hari', adapter: false },
};

/** Jam tayang promosi (WIB): 07.00–17.00 UTC, pagi sampai sore di Eropa dan pagi di Amerika. */
const JAM = { mulai: '14:00', selesai: '23:50' };

/** Akun Ayrshare untuk promosi. Kuotanya satu untuk semua situs; situs yang paling lama tidak memposting didahulukan. */
const AYRSHARE = ['bluesky', 'threads', 'pinterest', 'linkedin', 'facebook'];

/** kanal: { id, platform, akun (nama tampilan, bukan kunci), nyala?, jatah?, mulai?, selesai?, tujuan? (Ayrshare), catatan? } */
export const BISNIS = [
  { id: 'axto-io', kode: 'AXTO_IO', nama: 'AXTO Museum (NFT)', repo: 'axto', situs: ['axto.io', 'axto.my.id'], ringkas: 'Museum karya digital orisinal 1/1 di jaringan Base.', nyala: true, ig: '@flagship_2026', papan: 'AXTO Museum',
    kanal: [
      { id: 'instagram', platform: 'instagram', akun: 'Instagram', nyala: true, jatah: 3, ...JAM },
      { id: 'ayrshare', platform: 'ayrshare', akun: 'Ayrshare', nyala: true, jatah: 2, ...JAM, tujuan: AYRSHARE },
      { id: 'threads', platform: 'threads', akun: 'Threads', nyala: true, jatah: 3, ...JAM },
      { id: 'facebook', platform: 'facebook', akun: 'Halaman Facebook', nyala: true, jatah: 2, ...JAM },
      { id: 'pinterest', platform: 'pinterest', akun: 'Pinterest', nyala: true, jatah: 6, ...JAM },
      { id: 'x-axtodigital', platform: 'x', akun: '@axtodigital' },
      { id: 'x-kpinisi', platform: 'x', akun: '@KPinisi' },
      { id: 'x-flagship_2026', platform: 'x', akun: '@Flagship_2026' },
      { id: 'telegram-nft', platform: 'telegram', akun: 'channel NFT (@huwaalghoniy_bot)' },
    ] },
  { id: 'rubiy', kode: 'RUBIY', nama: 'Rubiy', repo: 'Rubiy', situs: ['rubiy.de'], ringkas: 'Galeri seni cetak kanvas, poster dan hadiah; dikirim ke seluruh Uni Eropa.', nyala: true, ig: '@flagship_2026', papan: 'Rubiy · Art for your walls',
    kanal: [
      { id: 'ayrshare', platform: 'ayrshare', akun: 'Ayrshare', nyala: true, jatah: 2, ...JAM, tujuan: AYRSHARE },
      { id: 'pinterest', platform: 'pinterest', akun: 'Pinterest', nyala: true, jatah: 6, ...JAM },
      { id: 'instagram', platform: 'instagram', akun: 'Instagram', nyala: true, jatah: 2, ...JAM },
      { id: 'facebook', platform: 'facebook', akun: 'Halaman Facebook', nyala: true, jatah: 2, ...JAM },
      { id: 'threads', platform: 'threads', akun: 'Threads', nyala: true, jatah: 2, ...JAM },
    ] },
  { id: 'luaja', kode: 'LUAJA', nama: 'luaja.com', repo: 'luaja.com', situs: ['luaja.com'], ringkas: 'Kursus bahasa: Jerman, Inggris, Jepang, TOEFL, IELTS.', nyala: true, ig: '@jurnalseru2an', papan: 'LUAJA · Learn languages',
    kanal: [
      { id: 'ayrshare', platform: 'ayrshare', akun: 'Ayrshare', nyala: true, jatah: 2, ...JAM, tujuan: AYRSHARE },
      { id: 'pinterest', platform: 'pinterest', akun: 'Pinterest', nyala: true, jatah: 4, ...JAM },
      { id: 'instagram', platform: 'instagram', akun: 'Instagram', nyala: true, jatah: 1, ...JAM },
      { id: 'facebook', platform: 'facebook', akun: 'Halaman Facebook', nyala: true, jatah: 1, ...JAM },
      { id: 'threads', platform: 'threads', akun: 'Threads', nyala: true, jatah: 1, ...JAM },
    ] },
  { id: 'axto-dev', kode: 'AXTO', nama: 'AXTO — ruang kerja AI', repo: 'axtodev', situs: ['axto.dev'], ringkas: 'Langganan ruang kerja AI: Legal AI, Prompt Library, Clipper, Vault, Compliance, Security Analyst.', nyala: true, ig: '@flagship_2026', papan: 'AXTO · AI workspace',
    kanal: [
      { id: 'ayrshare', platform: 'ayrshare', akun: 'Ayrshare', nyala: true, jatah: 2, ...JAM, tujuan: AYRSHARE.filter((p) => p !== 'facebook') },
      { id: 'threads', platform: 'threads', akun: 'Threads', nyala: true, jatah: 1, ...JAM },
      { id: 'pinterest', platform: 'pinterest', akun: 'Pinterest', nyala: true, jatah: 2, ...JAM },
      { id: 'linkedin', platform: 'linkedin', akun: 'LinkedIn', nyala: true, jatah: 1, ...JAM },
      { id: 'facebook', platform: 'facebook', akun: 'Halaman Facebook', nyala: true, jatah: 1, ...JAM },
    ] },
  { id: 'xaa', kode: 'XAA', nama: 'xaa.es — studio web & aplikasi', repo: 'xaa', situs: ['xaa.es'], ringkas: 'Jasa pembuatan situs, toko online, SaaS dan platform.', nyala: true, ig: '@flagship_2026', papan: 'XAA · Web development studio',
    kanal: [
      { id: 'ayrshare', platform: 'ayrshare', akun: 'Ayrshare', nyala: true, jatah: 2, ...JAM, tujuan: AYRSHARE.filter((p) => p !== 'facebook') },
      { id: 'threads', platform: 'threads', akun: 'Threads', nyala: true, jatah: 1, ...JAM },
      { id: 'pinterest', platform: 'pinterest', akun: 'Pinterest', nyala: true, jatah: 2, ...JAM },
      { id: 'linkedin', platform: 'linkedin', akun: 'LinkedIn', nyala: true, jatah: 1, ...JAM },
      { id: 'facebook', platform: 'facebook', akun: 'Halaman Facebook', nyala: true, jatah: 1, ...JAM },
    ] },
  { id: 'mediabahari', kode: 'MEDIABAHARI', nama: 'Media Bahari', repo: 'axtodev', situs: ['mediabahari.id'], ringkas: 'Portal berita Indonesia. Autopostnya diatur sendiri di portal redaksi mediabahari.id.', nyala: false, sendiri: true, papan: 'Media Bahari',
    // pemilik, 28 Des 2026: „Bisa ga buat mediabahari.id autopost ke <Halaman Media Bahari> Setiap beritanya“
    // pemilik, 29 Des 2026: „Untuk mediabahari bikin control autopost sendiri aja … Jd ga usah numpang di aisign.“ → sendiri: true, tidak pernah dikirim dari sini
    umpan: 'https://mediabahari.id/feed.json', fb: '1515930731606160', ig: '@jurnalseru2an',
    kanal: [
      { id: 'facebook', platform: 'facebook', akun: 'Halaman Media Bahari', nyala: true, jatah: 48, mulai: '00:00', selesai: '23:59' },
      { id: 'instagram', platform: 'instagram', akun: 'Instagram', nyala: true, jatah: 8, mulai: '06:00', selesai: '22:00' },
      { id: 'threads', platform: 'threads', akun: 'Threads', nyala: true, jatah: 24, mulai: '00:00', selesai: '23:59' },
    ] },
  { id: 'axto-coin', kode: 'COINAXTO', nama: 'AXTO Coin', repo: 'coinaxto', situs: [], ringkas: 'Koin AXTO.',
    kanal: [{ id: 'telegram-koin', platform: 'telegram', akun: 'channel koin (@axtocoin_bot)', jatah: 48 }] },
  { id: 'ulyah', kode: 'ULYAH', nama: 'ULYAH.COM', repo: 'ulyah.com', situs: ['ulyah.com'], ringkas: 'Audio & ilmu Islam tanpa login, didanai donasi.',
    kanal: [{ id: 'youtube', platform: 'youtube', akun: 'YouTube film ulyah.com', jatah: 5, catatan: 'jadwal film dimatikan di repo ulyah.com 28 Des 2026' }] },
  { id: 'vdeo', kode: 'VDEO', nama: 'v-deo', repo: 'Vdeo', situs: ['v-deo.my.id'], ringkas: 'Film AI orisinal.',
    kanal: [{ id: 'youtube', platform: 'youtube', akun: 'YouTube v-deo', catatan: 'jadwal film dimatikan di repo Vdeo 28 Des 2026' }] },
  { id: 'aisign-film', kode: 'AISIGN', nama: 'AISIGN — film anak', repo: 'aisign', situs: ['aisign.my.id'], ringkas: 'Cerita pendek untuk anak 3–8 tahun.',
    kanal: [{ id: 'youtube', platform: 'youtube', akun: 'YouTube aisign', catatan: 'berjalan dari workflow Film engine di repo ini' }] },
  { id: 'yapida', kode: 'YAPIDA', nama: 'Yayasan Al-Huda Yapida', repo: 'alhuda', situs: ['yapida.sch.id'], ringkas: 'Situs yayasan: 15 lembaga, kabar, perpustakaan digital.', kanal: [] },
  { id: 'th', kode: 'TH', nama: 'Keluarga situs th', repo: 'th', situs: ['3th.my.id'], ringkas: 'Situs-situs th (1th–9th.my.id) jaringan AXTO.', kanal: [] },
  { id: 'xad', kode: 'XAD', nama: 'xad.es', repo: 'xad', situs: ['xad.es'], ringkas: 'Qur\'an, hadis dan tafsir berbahasa Inggris.', kanal: [] },
  { id: 'axto-us', kode: 'AXTO_US', nama: 'AXTO — panduan membaca', repo: 'axto.us', situs: ['axto.us'], ringkas: 'Panduan berbahasa Inggris untuk membesarkan dan mengajar pembaca.', kanal: [] },
  { id: 'profity', kode: 'PROFITY', nama: 'profity.in', repo: 'profity.in', situs: ['profity.in'], ringkas: '', kanal: [] },
  { id: 'oldco', kode: 'OLDCO', nama: 'oldco.in', repo: 'oldco.in', situs: ['oldco.in'], ringkas: '', kanal: [] },
  { id: 'lie', kode: 'LIE', nama: 'Lie', repo: 'Lie', situs: [], ringkas: '', kanal: [] },
  { id: 'jai', kode: 'JAI', nama: 'Jai', repo: 'Jai', situs: [], ringkas: '', kanal: [] },
  { id: 'desa', kode: 'SUKAKARYA', nama: 'app-desa (Sukakarya)', repo: 'Sukakarya', situs: [], ringkas: 'CMS situs resmi desa.', kanal: [] },
  { id: 'quantum', kode: 'QUANTUM', nama: 'CV. Quantum Karya Bersama', repo: 'Quantum', situs: [], ringkas: 'Karoseri, body repair & servis mobil, Sukakarya, Bekasi.', kanal: [] },
  { id: 'klinik', kode: 'KLINIK', nama: 'Global Klinik', repo: 'klinik', situs: [], ringkas: 'Situs klinik + aplikasi SIM klinik.', kanal: [] },
];

export const bisnisDari = (id) => BISNIS.find((b) => b.id === id) ?? null;
export const kanalDari = (b, kid) => b?.kanal.find((k) => k.id === kid) ?? null;
/** Jatah bawaan sebuah kanal: bawaan kanal itu, atau bawaan platformnya. */
export const jatahBawaan = (k) => Math.min(k.jatah ?? PLATFORM[k.platform].jatah, PLATFORM[k.platform].maks);
