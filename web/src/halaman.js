/**
 * Halaman aisign.my.id: masuk, portal, dan pesan singkat. Gaya dan skripnya berkas statis di public/aset/ (gratis, tanpa Worker,
 * tanpa skrip di dalam halaman); portal mengambil datanya sendiri dari /api/pusat setelah sesi diperiksa.
 */
export const KEAMANAN = {
  'content-security-policy': "default-src 'self'; img-src 'self' https://axto.io https://cdn.rubiy.de https://mediabahari.id data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY', 'strict-transport-security': 'max-age=31536000',
};

/** Lambang: papan penunjuk (sign) yang mengarah ke dua sisi. */
const LAMBANG = '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M14 2.500v23" stroke="#8fa6c6" stroke-width="2.400" stroke-linecap="round"/><path d="M11 5h10.500l3.500 3.500-3.500 3.500H11z" fill="#6ea0ff"/><path d="M17 14.500H6.500L3 18l3.500 3.500H17z" fill="#ffd27a"/></svg>'.replace(/(\d\.\d)00/g, '$1');
const MEREK = (tautan) => (tautan ? `<a class="merek" href="${tautan}">${LAMBANG}AISIGN</a>` : `<span class="merek">${LAMBANG}AISIGN</span>`);
const kepala = (judul) => `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${judul}</title><meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#0e1b2e"><link rel="preload" href="/aset/schibsted-grotesk.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/aset/aisign.css"><link rel="icon" href="data:image/svg+xml,${encodeURIComponent(LAMBANG.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '))}"></head>`;

export function halamanMasuk() {
  return `${kepala('Masuk — AISIGN')}<body>
<div class="masuk">
<main class="pintu"><div class="kotak">
${MEREK()}
<div><h1>Masuk ke portal</h1><p style="margin-top:6px">Khusus admin, dengan kode 2FA.</p></div>
<form id="f" novalidate>
<label class="isian">Email<input name="email" type="email" required autocomplete="username" autocapitalize="none" spellcheck="false"></label>
<div class="isian"><label for="sandi">Kata sandi</label><span class="sandi"><input id="sandi" name="password" type="password" required autocomplete="current-password"><button type="button" id="lihat" aria-controls="sandi">Tampilkan</button></span></div>
<label class="isian kode">Kode 2FA<input name="code" inputmode="numeric" maxlength="6" placeholder="000000" autocomplete="one-time-code"></label>
<div class="pasang" id="pasang" hidden><b>Pasang kode 2FA</b><ol><li>Buka aplikasi authenticator Anda, lalu tambahkan akun baru bernama AISIGN dengan kunci ini.</li><li>Isi 6 angka yang muncul di kolom Kode 2FA, lalu tekan Masuk.</li></ol><code></code><div class="aksi"><button class="tombol" type="button" id="salin">Salin kunci</button><a class="tombol" href="#">Buka authenticator</a></div><p>Kunci ini berlaku 15 menit.</p></div>
<p class="galat" id="galat" role="alert" hidden></p>
<button class="tombol utama" type="submit">Masuk</button>
</form></div></main>
<section class="papan" aria-hidden="true"><h2>Semua situs, semua kanal, satu jadwal.</h2><div class="siar" id="siar"></div></section>
</div>
<script src="/aset/masuk.js" defer></script></body></html>`;
}

const GARIS = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export function halamanPortal() {
  return `${kepala('Portal — AISIGN')}<body>
<div class="rangka">
<header class="palang"><button type="button" data-aksi="menu" aria-label="Menu">${GARIS('<path d="M4 7h16M4 12h16M4 17h16"/>')}</button>${MEREK('#/')}<button class="segar" type="button" data-aksi="muat" aria-label="Muat ulang">${GARIS('<path d="M19 12a7 7 0 1 1-2.200-5.100M19 4v4h-4"/>').replace('2.200', '2.2')}</button></header>
<div class="tirai" data-aksi="menu"></div>
<aside class="sisi">${MEREK('#/')}
<nav aria-label="Menu utama"><a href="#/">${GARIS('<rect x="4" y="4" width="7" height="9" rx="1.500"/><rect x="13" y="4" width="7" height="5" rx="1.500"/><rect x="13" y="11" width="7" height="9" rx="1.500"/><rect x="4" y="15" width="7" height="5" rx="1.500"/>').replaceAll('1.500', '1.5')}Ringkasan</a>
<a href="#/riwayat">${GARIS('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>')}Riwayat</a>
<a href="#/sambungan">${GARIS('<path d="M9.500 14.500l5-5M8 11l-2.500 2.500a3.500 3.500 0 0 0 5 5L13 16M16 13l2.500-2.500a3.500 3.500 0 0 0-5-5L11 8"/>').replaceAll('.500', '.5')}Sambungan</a></nav>
<h2>Situs</h2><nav aria-label="Situs" id="daftar-situs"></nav>
<div class="bawah"><button type="button" data-aksi="keluar">${GARIS('<path d="M14 5h4a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-4M10 8l-4 4 4 4M6 12h9"/>')}Keluar</button></div></aside>
<main id="isi"><noscript>Portal ini membutuhkan JavaScript.</noscript></main>
</div>
<div id="kabar" role="status" hidden></div>
<script src="/aset/portal.js" defer></script></body></html>`;
}

export const halamanPesan = (teks) => `${kepala('AISIGN')}<body class="pesan"><div><p>${String(teks).replace(/[<>&]/g, '')}</p><p><a class="tombol" href="/portal">Kembali ke portal</a></p></div></body></html>`;
