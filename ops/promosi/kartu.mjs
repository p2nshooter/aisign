/**
 * Kartu gambar promosi 1080 × 1350 (4:5): ukuran terbesar yang diterima Instagram dan nyaman di Pinterest, Facebook, Threads,
 * LinkedIn dan Bluesky. Setiap situs memakai warna dan huruf situsnya sendiri. Dirender Chrome di runner GitHub, gratis.
 */
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { ambil } from './sumber.mjs';

const HURUF = {
  axto: ['cinzel/500', 'cormorant-garamond/600', 'inter/400', 'inter/500'],
  rubiy: ['cinzel/600', 'cormorant-garamond/600', 'inter/400', 'inter/500'],
  luaja: ['fraunces/500', 'fraunces/600', 'fraunces/500-italic', 'plus-jakarta-sans/500', 'plus-jakarta-sans/600', 'plus-jakarta-sans/700', 'noto-sans-jp/500', 'noto-sans-jp/700'],
  dev: ['playfair-display/700', 'inter/400', 'inter/500', 'inter/600', 'ibm-plex-mono/400', 'ibm-plex-mono/500'],
  xaa: ['playfair-display/700', 'playfair-display/800', 'inter/400', 'inter/500', 'inter/600'],
};
const LOGO = { luaja: 'https://luaja.com/assets/icon-192.png', dev: 'https://axto.dev/icon-512.png', xaa: 'https://xaa.es/brand/xaa-mark-192.png' };
const e = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Judul: kata bertanda hubung pendek (e-mail, on-prem) tidak dipotong di ujung baris. */
const jd = (s) => e(s).replace(/(?<![\w&;])[\p{L}\d]+(?:-[\p{L}\d]+)+/gu, (w) => (w.length < 14 ? `<span style="white-space:nowrap">${w}</span>` : w));

const DASAR = `*{box-sizing:border-box;margin:0;padding:0}html,body{width:1080px;height:1350px;overflow:hidden}body{position:relative;font-family:Inter,sans-serif;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}p,li{overflow-wrap:break-word}h1{overflow-wrap:normal;text-wrap:balance}p{text-wrap:pretty}[lang=ja]{word-break:auto-phrase}ul{list-style:none}`;
const GAYA = {
  axto: `body{background:radial-gradient(85% 58% at 50% 0,#1b2a55 0,#0a1228 46%,#050a18 100%);color:#ece5d3}
.dinding{position:absolute;inset:0 0 262px;display:grid;place-items:center;padding-top:34px}
.bingkai{padding:17px;background:linear-gradient(135deg,#f6dd92 0,#b5852a 24%,#f3d47c 47%,#a37424 70%,#ecca6c 100%);box-shadow:0 2px 0 rgba(255,255,255,.35) inset,0 46px 80px -18px rgba(0,0,0,.85),0 10px 26px rgba(0,0,0,.5)}
.bingkai img{display:block;max-width:890px;max-height:890px;outline:3px solid rgba(20,12,0,.55)}
.foto .bingkai{padding:9px}.foto .mat{background:#f4f1e9;padding:40px}.foto .bingkai img{max-width:826px;max-height:826px;outline:1px solid rgba(0,0,0,.25)}
footer{position:absolute;left:78px;right:78px;bottom:64px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:44px;align-items:end}
h1{font:600 60px/1.04 'Cormorant Garamond',serif;color:#f5ecd6;letter-spacing:.002em}footer p{margin-top:14px;font-size:25px;line-height:1.4;color:#b8a878}
.nama{text-align:right}.nama b{display:block;font:500 45px/1 Cinzel,serif;letter-spacing:.16em;margin-right:-.16em;color:#e3bf5f}.nama span{display:block;margin-top:13px;font-size:25px;color:#b8a878}`,
  rubiy: `body{background:#14110f;color:#efe7d8}
.dinding{position:absolute;inset:0 0 236px;display:grid;place-items:center;background:linear-gradient(102deg,#f3eee4 0,#e6dfd1 48%,#cfc5b4 100%)}
.dinding:after{content:'';position:absolute;inset:0;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.7' numOctaves='3'/%3E%3CfeColorMatrix values='0 0 0 0 .35 0 0 0 0 .3 0 0 0 0 .22 0 0 0 .11 0'/%3E%3C/filter%3E%3Crect width='300' height='300' filter='url(%23n)'/%3E%3C/svg%3E")}
.kanvas{position:relative;z-index:1;box-shadow:SISI,26px 40px 60px 2px rgba(52,40,24,.42),8px 14px 20px rgba(52,40,24,.3)}
.kanvas img{display:block;max-width:850px;max-height:900px}
footer{position:absolute;left:0;right:0;bottom:0;height:236px;padding:0 74px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:44px;align-items:center;border-top:7px solid #9b1b30}
h1{font:600 57px/1.06 'Cormorant Garamond',serif;color:#f6efe1}footer p{margin-top:12px;font-size:25px;line-height:1.4;color:#b8aa92}
.nama{text-align:right}.nama b{display:block;font:600 47px/1 Cinzel,serif;letter-spacing:.14em;margin-right:-.14em}.nama span{display:block;margin-top:13px;font-size:25px;color:#c8a45d}`,
  luaja: `body{font-family:'Plus Jakarta Sans','Noto Sans JP',sans-serif;background:#fffdf9;color:#13204a}
.atas{position:absolute;inset:0 0 520px;padding:78px 78px 66px;display:flex;flex-direction:column;background:#0b1f4d;color:#fff}.en .atas{background:#1746b8}.ja .atas{background:#f5b301;color:#0b1f4d}
.jalur{display:flex;align-items:center;gap:18px;font-size:34px;font-weight:600}.jalur b{padding:9px 20px 10px;border-radius:10px;background:#f5b301;color:#0b1f4d;font-weight:700;font-size:30px}.ja .jalur b{background:#0b1f4d;color:#fff}
.atas h1{margin-top:auto;font-family:Fraunces,'Noto Sans JP',serif;font-weight:600;line-height:1.1;letter-spacing:-.012em}.ja .atas h1{font-family:'Noto Sans JP',sans-serif;font-weight:700;line-height:1.28;letter-spacing:0;overflow-wrap:anywhere}
.baca{margin-top:22px;font-size:37px;font-weight:500;opacity:.85}
.bawah{position:absolute;left:78px;right:78px;top:830px;height:520px;padding-top:52px}
.arti{font:600 50px/1.18 Fraunces,'Noto Sans JP',serif;color:#0b1f4d}.contoh{margin-top:30px;font-size:33px;line-height:1.46;font-weight:600;color:#24325f}.contoh+p{margin-top:8px;font-size:29px;line-height:1.45;color:#5d6785}
.kaki{position:absolute;left:78px;right:78px;bottom:58px;display:flex;align-items:center;gap:18px;font-size:29px;font-weight:700;color:#0b1f4d}.kaki img{width:58px;height:58px;border-radius:13px}.kaki span{margin-left:auto;font-weight:600;color:#5d6785}
.buku{padding:84px 78px 0 128px}.buku:before{content:'';position:absolute;left:0;top:0;bottom:0;width:50px;background:#0b1f4d}.buku.en:before{background:#1746b8}.buku.ja:before{background:#f5b301}
.buku .jalur{color:#13204a}.buku h1{margin-top:44px;font:600 78px/1.06 Fraunces,'Noto Sans JP',serif;letter-spacing:-.014em;color:#0b1f4d}.buku.ja h1{font-family:'Noto Sans JP',sans-serif;font-weight:700;line-height:1.2}
.penulis{margin-top:18px;font-size:35px;color:#5d6785}.petikan{position:absolute;left:128px;right:78px;bottom:196px}.kutip{font:500 italic 84px/1.26 Fraunces,'Noto Sans JP',serif;letter-spacing:-.008em;color:#13204a}.buku.ja .kutip{font-family:'Noto Sans JP',sans-serif;font-style:normal;font-weight:700;line-height:1.5;letter-spacing:0}.terjemah{margin-top:34px;font-size:31px;line-height:1.5;color:#5d6785}.buku .kaki{left:128px}
.info{padding:92px 78px 0;background:#0b1f4d;color:#fff}.info h1{font:600 108px/1.06 Fraunces,serif;letter-spacing:-.018em}.info ul{position:absolute;left:78px;right:78px;bottom:190px}.info li{padding:27px 0 28px;border-top:2px solid rgba(255,255,255,.2);font-size:41px;font-weight:600;line-height:1.3}.info li:last-child{border-bottom:2px solid rgba(255,255,255,.2)}
.info.banyak ul{display:grid;grid-template-columns:1fr 1fr;column-gap:52px}.info.banyak li:nth-last-child(2){border-bottom:2px solid rgba(255,255,255,.2)}.info .kaki{color:#fff}.info .kaki span{color:#f5b301}`,
  dev: `body{background:radial-gradient(70% 46% at 92% 4%,#24407f 0,rgba(36,64,127,0) 100%),radial-gradient(60% 40% at 0 100%,#1d2450 0,rgba(29,36,80,0) 100%),#0a1120;color:#e8eefb;padding:92px 80px 0}
h1{font:700 88px/1.1 'Playfair Display',serif;letter-spacing:-.012em;color:#fff}.sub{margin-top:34px;font-size:36px;line-height:1.5;color:#b9c5dc}
.panel{position:absolute;left:80px;right:80px;bottom:208px;border:2px solid #2a3a5c;border-radius:22px;background:#101a2f;overflow:hidden;box-shadow:0 34px 70px -24px rgba(0,0,0,.7)}
.panel h2{padding:26px 36px 25px;font:600 30px/1.3 Inter,sans-serif;color:#9db9ff;background:#15223d;border-bottom:2px solid #2a3a5c}
.panel li{display:grid;grid-template-columns:minmax(0,11fr) minmax(0,13fr);gap:26px;padding:24px 36px 25px;font:400 30px/1.4 'IBM Plex Mono',monospace;color:#d5deef}.panel li+li{border-top:1px solid #22304e}.panel li span+span{color:#f0c869}.panel li.satu{grid-template-columns:1fr}
.kutip{position:absolute;left:80px;right:80px;bottom:224px;padding-left:36px;border-left:6px solid #d9ae4a;font-size:41px;line-height:1.5;color:#cfd9ec}
.kaki{position:absolute;left:80px;right:80px;bottom:76px;display:flex;align-items:center;gap:20px;font-size:32px;font-weight:600}.kaki img{width:64px;height:64px;border-radius:14px}.kaki span{margin-left:auto;font-weight:400;color:#9fb0cf}`,
  xaa: `body{background:#fffdf8;color:#14182b;padding:100px 80px 0}
h1{font:800 96px/1.07 'Playfair Display',serif;letter-spacing:-.016em}
ul{position:absolute;left:80px;right:80px;bottom:266px}li{display:grid;grid-template-columns:minmax(0,10fr) minmax(0,13fr);gap:30px;padding:29px 0 30px;border-top:2px solid #dcc78f;font-size:37px;line-height:1.36}li:last-child{border-bottom:2px solid #dcc78f}li b{font-weight:600}li span{color:#4d5268}.angka li{grid-template-columns:150px minmax(0,1fr);align-items:baseline}.angka li b{font:700 58px/1 'Playfair Display',serif;color:#8a6a1f}
.kaki{position:absolute;left:0;right:0;bottom:0;height:176px;padding:0 80px;display:flex;align-items:center;gap:24px;background:#0b1533;color:#fff;font-size:35px;font-weight:600}.kaki img{width:86px;height:86px;border-radius:50%}.kaki span{margin-left:auto;font-weight:400;font-size:29px;color:#d9c48d}`,
};
const kaki = (nama, kanan) => `<div class="kaki"><img src="/logo" alt=""><div>${nama}</div><span>${e(kanan)}</span></div>`;
const jalur = (k) => `<div class="jalur"><b>${e(k.lv)}</b>${e(k.nama)}</div>`;
const SISI_KANVAS = Array.from({ length: 13 }, (_, i) => `${i + 1}px ${i + 1}px 0 ${i % 2 ? '#a99d89' : '#b2a692'}`).join(',');

/** Isi kartu → [gaya, HTML badan, kelas badan, { pemilih: ukuran huruf terkecil } untuk teks yang menyesuaikan]. */
const ISI = {
  axto: (k) => ['axto', `<div class="dinding"><div class="bingkai"><div class="mat"><img src="/karya" alt=""></div></div></div><footer><div><h1>${jd(k.judul)}</h1><p>${e(k.aula)}${k.foto ? ', original photograph' : ''}</p></div><div class="nama"><b>AXTO</b><span>axto.io</span></div></footer>`, k.foto ? 'foto' : '', [['h1', 40, 130]]],
  rubiy: (k) => ['rubiy', `<div class="dinding"><div class="kanvas"><img src="/karya" alt=""></div></div><footer><div><h1>${jd(k.judul)}</h1><p>${e(k.aula)}</p></div><div class="nama"><b>RUBIY</b><span>rubiy.de</span></div></footer>`, '', [['h1', 38, 124]]],
  frasa: (k) => ['luaja', `<div class="atas">${jalur(k)}<h1 lang="${k.b}" style="font-size:${k.b === 'ja' ? 116 : 132}px">${jd(k.f)}</h1>${k.baca ? `<p class="baca">${e(k.baca)}</p>` : ''}</div><div class="bawah"><p class="arti">${e(k.arti)}</p><p class="contoh" lang="${k.b}">${e(k.contoh)}</p>${k.contohArti ? `<p>${e(k.contohArti)}</p>` : ''}</div>${kaki('LUAJA', 'luaja.com')}`, k.b, [['.atas h1', 54, k.baca ? 440 : 500], ['.arti', 34, 122], ['.contoh', 25, 150]]],
  buku: (k) => ['luaja', `${jalur(k)}<h1 lang="${k.b}">${jd(k.judul)}</h1><p class="penulis">${e(k.penulis)}</p><div class="petikan"><p class="kutip" lang="${k.b}">${e(k.b === 'ja' ? `「${k.kutip}」` : `“${k.kutip}”`)}</p>${k.arti ? `<p class="terjemah">${e(k.arti)}</p>` : ''}</div>${kaki('LUAJA', 'luaja.com')}`, `buku ${k.b}`, [['h1', 52, 250], ['.kutip', 40, k.arti ? 430 : 520]]],
  info: (k) => ['luaja', `<h1>${jd(k.judul)}</h1><ul>${k.baris.map((x) => `<li>${e(x)}</li>`).join('')}</ul>${kaki('LUAJA', 'luaja.com')}`, `info${k.baris.length > 6 ? ' banyak' : ''}`, [['h1', 64, k.baris.length > 4 ? 250 : 480]]],
  dev: (k) => ['dev', `<h1>${jd(k.judul)}</h1>${k.sub ? `<p class="sub">${e(k.sub)}</p>` : ''}${k.panel ? `<div class="panel"><h2>${e(k.panel[0])}</h2><ul>${k.panel[1].map(([a, b]) => (b ? `<li><span>${e(a)}</span><span>${e(b)}</span></li>` : `<li class="satu"><span>${e(a)}</span></li>`)).join('')}</ul></div>` : ''}${k.kutip ? `<p class="kutip">${e(k.kutip)}</p>` : ''}${kaki('AXTO', k.menit ? `axto.dev, ${k.menit} min read` : 'axto.dev')}`, '', [['h1', 52, k.panel && k.panel[1].length > 4 ? 300 : 420], ['.sub', 28, 190]]],
  xaa: (k) => ['xaa', `<h1>${jd(k.judul)}</h1><ul>${k.daftar.map(([a, b]) => `<li><b>${e(a)}</b><span>${e(b)}</span></li>`).join('')}</ul>${kaki('XAA', 'xaa.es')}`, k.daftar.every(([a]) => /^\d+%?$/.test(a)) ? 'angka' : '', [['h1', 58, k.daftar.length > 4 ? 330 : 440]]],
};
const jenisGambar = (b) => (b[0] === 0x89 ? 'image/png' : b[0] === 0xff ? 'image/jpeg' : b.subarray(4, 8).toString() === 'ftyp' ? 'image/avif' : 'image/webp');

/** Buka Chrome sekali untuk banyak kartu. `gambar(kartu)` → JPEG. */
export async function studio() {
  const lokal = ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
  const chrome = await chromium.launch({ executablePath: process.env.CHROME || lokal, args: ['--no-sandbox', '--force-color-profile=srgb'] });
  const konteks = await chrome.newContext({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
  const logo = {};
  const akar = new URL('./node_modules/@fontsource/', import.meta.url);
  async function gambar(k) {
    const [gaya, html, kelas, muat] = ISI[k.jenis](k);
    const karya = k.karya ? await ambil(k.karya, 'biner') : null;
    if (k.karya && !karya) throw new Error('gambar karyanya tidak ada');
    if (LOGO[gaya]) logo[gaya] ??= await ambil(LOGO[gaya], 'biner');
    const p = await konteks.newPage();
    try {
      await p.route('**/*', async (r) => {
        const j = new URL(r.request().url()).pathname;
        if (j === '/') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8">${HURUF[gaya].map((h) => `<link rel="stylesheet" href="/huruf/${h}.css">`).join('')}<style>${DASAR}${GAYA[gaya].replace('SISI', SISI_KANVAS)}</style><body class="${kelas}">${html}</body></html>` });
        if (j === '/karya') return r.fulfill({ contentType: jenisGambar(karya), body: karya });
        if (j === '/logo') return r.fulfill({ contentType: 'image/png', body: logo[gaya] });
        if (j.startsWith('/huruf/')) return r.fulfill({ contentType: j.endsWith('.css') ? 'text/css' : 'font/woff2', body: await readFile(new URL(`.${j.slice(6)}`, akar)) });
        return r.abort();
      });
      await p.goto('http://kartu.lokal/', { waitUntil: 'load' });
      const lebih = await p.evaluate(async (atur) => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((i) => i.decode()));
        // huruf diperkecil sampai teksnya muat di ruangnya
        for (const [s, min, tinggi] of atur) for (const el of document.querySelectorAll(s)) {
          let u = parseFloat(getComputedStyle(el).fontSize);
          const lh = parseFloat(getComputedStyle(el).lineHeight) / u;
          while (u > min && (el.getBoundingClientRect().height > tinggi || el.scrollWidth > el.clientWidth + 1)) { u -= 2; el.style.fontSize = `${u}px`; el.style.lineHeight = String(lh); }
        }
        await document.fonts.ready;
        // tidak boleh ada teks yang keluar kartu atau menimpa teks lain
        const kotak = [...document.querySelectorAll('h1,h2,p,li,.kaki,.nama,.jalur')].map((x) => [x, x.getBoundingClientRect()]);
        const keluar = kotak.filter(([, r]) => r.left < 0 || r.top < 0 || r.right > 1080.5 || r.bottom > 1350.5).map(([x]) => x.textContent.slice(0, 40));
        const tabrak = kotak.flatMap(([a, r], i) => kotak.slice(i + 1).filter(([b, q]) => !a.contains(b) && !b.contains(a) && r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1).map(([b]) => `${a.textContent.slice(0, 24)} × ${b.textContent.slice(0, 24)}`));
        return [...keluar, ...tabrak];
      }, muat);
      if (lebih.length) throw new Error(`kartu tidak muat: ${lebih[0]}`);
      return await p.screenshot({ type: 'jpeg', quality: 88 });
    } finally { await p.close(); }
  }
  return { gambar, tutup: () => chrome.close() };
}
