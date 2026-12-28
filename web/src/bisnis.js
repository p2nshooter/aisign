/**
 * Daftar bisnis di github.com/p2nshooter dan kanal media sosialnya — pusat autopost aisign.my.id.
 *
 * Pemilik, 28 Des 2026: „Hapus autopost di axto.dev dan semua yg punya autopost, central kan semuanya skrg melalui aisign,
 * design aisign agar mampu memisahkan setiap bisnis di github/p2nshooter, pisahkan dulu, jika sudah terpisah rapih baru kita
 * tulis promosinya“ · „Catet aja jatah posting setiap social media“.
 *
 * Setiap bisnis terpisah: profilnya sendiri, kanalnya sendiri (akun/halaman/channel), jatah & jam per kanal, konten
 * (`aisign/bisnis/<id>/konten.json`, masih kosong) dan riwayat (`aisign/bisnis/<id>/riwayat/…`) sendiri di R2. Tidak ada konten
 * atau kanal yang dipakai bersama antar bisnis. Semua bisnis dan kanal MATI sampai pemilik menyalakannya di portal.
 *
 * Yang tercatat di sini hanya yang bisa dibaca dari repo masing-masing (README, wrangler, mesin autopost lama). Kunci tidak
 * pernah ditulis di sini; kunci ada di R2 privat aisign (`private/…`) atau di secret repository aisign.
 */

/** Jatah posting per kanal per hari: bawaan (dari mesin/perintah lama) dan batas aman platform. */
export const PLATFORM = {
  x: { nama: 'X', jatah: 17, maks: 17, satuan: 'posting per akun per hari', sumber: 'pemilik 30 Nov 2026: „17 postingan ke setiap akun setiap hari“ (mesin X lama di repo axto)', adapter: false },
  linkedin: { nama: 'LinkedIn', jatah: 1, maks: 6, satuan: 'posting per halaman/profil per hari', sumber: 'guardian-ai: 1 posting per merek per hari; mesin sosial lama: paling cepat 1 per 4 jam', adapter: true },
  pinterest: { nama: 'Pinterest', jatah: 48, maks: 48, satuan: 'pin per akun per hari', sumber: 'mesin sosial lama (repo axto): 1 pin per 30 menit', adapter: true },
  threads: { nama: 'Threads', jatah: 24, maks: 24, satuan: 'posting per akun per hari', sumber: 'mesin sosial lama (repo axto): 1 posting per 60 menit', adapter: true },
  instagram: { nama: 'Instagram', jatah: 3, maks: 50, satuan: 'posting bergambar per akun per hari', sumber: 'batas Meta: 50 posting lewat API per akun per 24 jam (content_publishing_limit); wajib bergambar', adapter: true },
  facebook: { nama: 'Halaman Facebook', jatah: 3, maks: 24, satuan: 'posting per Halaman per hari', sumber: 'Meta tidak menyebut batas posting Halaman; aisign membatasi paling banyak 1 per jam', adapter: true },
  telegram: { nama: 'Telegram', jatah: 144, maks: 144, satuan: 'posting per channel per hari', sumber: 'mesin Telegram lama (repo axto): NFT 1 per 10 menit, koin 1 per 30 menit; batas Telegram ±20 pesan/menit per channel', adapter: false },
  youtube: { nama: 'YouTube', jatah: 6, maks: 6, satuan: 'video per channel per hari', sumber: 'workflow film aisign: YT_DAILY_UPLOADS = 6; Vdeo 6 putaran/hari, ulyah.com 5 putaran/hari', adapter: false },
};

/** kanal: { id, platform, akun (nama tampilan, bukan kunci), jatah? (bila beda dari bawaan platform), catatan? } */
export const BISNIS = [
  { id: 'axto-dev', nama: 'AXTO — ruang kerja AI', repo: 'axtodev', situs: ['axto.dev'], ringkas: 'Langganan ruang kerja AI: Legal AI, Prompt Library, Clipper, Vault, Compliance, Security Analyst, dan 10 aplikasi self-hosted.',
    kanal: [{ id: 'linkedin', platform: 'linkedin', akun: 'LinkedIn AXTO', catatan: 'dulu posting harian dari guardian-ai' }] },
  { id: 'axto-io', nama: 'AXTO Museum (NFT)', repo: 'axto', situs: ['axto.io'], ringkas: 'Museum karya digital orisinal di Base, dijual di OpenSea.',
    kanal: [
      { id: 'x-axtodigital', platform: 'x', akun: '@axtodigital' },
      { id: 'x-kpinisi', platform: 'x', akun: '@KPinisi' },
      { id: 'x-flagship_2026', platform: 'x', akun: '@Flagship_2026' },
      { id: 'telegram-nft', platform: 'telegram', akun: 'channel NFT (@huwaalghoniy_bot)' },
      { id: 'pinterest', platform: 'pinterest', akun: 'Pinterest' },
      { id: 'threads', platform: 'threads', akun: 'Threads' },
      { id: 'instagram', platform: 'instagram', akun: 'Instagram @flagship_2026', catatan: 'penguji aplikasi Meta aisign sejak 28 Des 2026' },
      { id: 'facebook', platform: 'facebook', akun: 'Halaman Facebook', catatan: 'Halaman dari secret FACEBOOK_PAGE_ID / token Halaman' },
    ] },
  { id: 'axto-coin', nama: 'AXTO Coin', repo: 'coinaxto', situs: [], ringkas: 'Koin AXTO.',
    kanal: [{ id: 'telegram-koin', platform: 'telegram', akun: 'channel koin (@axtocoin_bot)', jatah: 48 }] },
  { id: 'xaa', nama: 'xaa.es — studio web & aplikasi', repo: 'xaa', situs: ['xaa.es'], ringkas: 'Jasa pembuatan situs, aplikasi dan platform.',
    kanal: [{ id: 'linkedin', platform: 'linkedin', akun: 'LinkedIn xaa.es', catatan: 'dulu posting harian dari guardian-ai' }] },
  { id: 'ulyah', nama: 'ULYAH.COM', repo: 'ulyah.com', situs: ['ulyah.com'], ringkas: 'Audio & ilmu Islam tanpa login, didanai donasi.',
    kanal: [{ id: 'youtube', platform: 'youtube', akun: 'YouTube film ulyah.com', jatah: 5, catatan: 'jadwal film dimatikan di repo ulyah.com 28 Des 2026' }] },
  { id: 'vdeo', nama: 'v-deo', repo: 'Vdeo', situs: ['v-deo.my.id'], ringkas: 'Film AI orisinal.',
    kanal: [{ id: 'youtube', platform: 'youtube', akun: 'YouTube v-deo', catatan: 'jadwal film dimatikan di repo Vdeo 28 Des 2026' }] },
  { id: 'aisign-film', nama: 'AISIGN — film anak', repo: 'aisign', situs: ['aisign.my.id'], ringkas: 'Cerita pendek untuk anak 3–8 tahun.',
    kanal: [{ id: 'youtube', platform: 'youtube', akun: 'YouTube aisign', catatan: 'berjalan dari workflow Film engine di repo ini' }] },
  { id: 'luaja', nama: 'luaja.com', repo: 'luaja.com', situs: ['luaja.com'], ringkas: 'Kursus bahasa: Jerman, Inggris, Jepang, TOEFL, IELTS.', kanal: [] },
  { id: 'yapida', nama: 'Yayasan Al-Huda Yapida', repo: 'alhuda', situs: ['yapida.sch.id'], ringkas: 'Situs yayasan: 15 lembaga, kabar, perpustakaan digital.', kanal: [] },
  { id: 'th', nama: 'Keluarga situs th', repo: 'th', situs: ['3th.my.id'], ringkas: 'Situs-situs th (1th–9th.my.id) jaringan AXTO.', kanal: [] },
  { id: 'xad', nama: 'xad.es', repo: 'xad', situs: ['xad.es'], ringkas: '', kanal: [] },
  { id: 'rubiy', nama: 'Rubiy', repo: 'Rubiy', situs: ['rubiy.de'], ringkas: '', kanal: [] },
  { id: 'axto-us', nama: 'AXTO — panduan membaca', repo: 'axto.us', situs: ['axto.us'], ringkas: 'Panduan berbahasa Inggris untuk membesarkan dan mengajar pembaca.', kanal: [] },
  { id: 'profity', nama: 'profity.in', repo: 'profity.in', situs: ['profity.in'], ringkas: '', kanal: [] },
  { id: 'oldco', nama: 'oldco.in', repo: 'oldco.in', situs: ['oldco.in'], ringkas: '', kanal: [] },
  { id: 'lie', nama: 'Lie', repo: 'Lie', situs: [], ringkas: '', kanal: [] },
  { id: 'jai', nama: 'Jai', repo: 'Jai', situs: [], ringkas: '', kanal: [] },
  { id: 'desa', nama: 'app-desa (Sukakarya)', repo: 'Sukakarya', situs: [], ringkas: 'CMS situs resmi desa.', kanal: [] },
  { id: 'quantum', nama: 'CV. Quantum Karya Bersama', repo: 'Quantum', situs: [], ringkas: 'Karoseri, body repair & servis mobil, Sukakarya, Bekasi.', kanal: [] },
  { id: 'klinik', nama: 'Global Klinik', repo: 'klinik', situs: [], ringkas: 'Situs klinik + aplikasi SIM klinik.', kanal: [] },
];

export const bisnisDari = (id) => BISNIS.find((b) => b.id === id) ?? null;
export const kanalDari = (b, kid) => b?.kanal.find((k) => k.id === kid) ?? null;
/** Jatah bawaan sebuah kanal: bawaan kanal itu, atau bawaan platformnya. */
export const jatahBawaan = (k) => Math.min(k.jatah ?? PLATFORM[k.platform].jatah, PLATFORM[k.platform].maks);
