/* Portal AISIGN. Semua data dari /api/pusat (tanpa kunci); alamatnya #/, #/situs/<id>, #/riwayat, #/sambungan. */
const $ = (s, d = document) => d.querySelector(s);
const $$ = (s, d = document) => [...d.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const isi = $('#isi');
let data = null, pilah = 'semua';
const buka = {}, konten = {};

const GAMBAR = {
  instagram: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="12" cy="12" r="3.6"/><path d="M16.8 7.2h.01"/></svg>',
  facebook: 'f', threads: '@', pinterest: 'P', linkedin: 'in', x: 'X', tiktok: '♪', reddit: 'r',
  bluesky: '<svg viewBox="0 0 24 24"><path d="M12 11.2C10.8 8.6 7.9 5.2 5.4 4.2 3.8 3.6 3 4.2 3 6.1c0 1 .5 5 .9 5.7.9 1.6 2.700 2 4.400 1.700-2.800.5-3.500 2-2 3.700 2.900 3.100 4.300-.8 5.700-3 1.400 2.200 2.800 6.100 5.700 3 1.500-1.700.8-3.200-2-3.700 1.700.3 3.500-.1 4.400-1.700.4-.7.9-4.700.9-5.700 0-1.900-.8-2.500-2.400-1.900-2.500 1-5.400 4.400-6.600 7z" fill="#fff" stroke="none"/></svg>',
  telegram: '<svg viewBox="0 0 24 24"><path d="m20.5 4-8.5 16-2.5-6.5L3 11z"/></svg>',
  youtube: '<svg viewBox="0 0 24 24"><path d="m9.5 7.5 7 4.5-7 4.5z" fill="#fff"/></svg>',
  ayrshare: '<svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="2.4"/><circle cx="17.5" cy="6" r="2.4"/><circle cx="17.5" cy="18" r="2.4"/><path d="m8.2 10.9 7.1-3.7M8.2 13.1l7.1 3.7"/></svg>',
};
const NAMA = { linkedin: 'LinkedIn', threads: 'Threads', pinterest: 'Pinterest', facebook: 'Facebook', instagram: 'Instagram', bluesky: 'Bluesky', tiktok: 'TikTok', reddit: 'Reddit', gmb: 'Google Business', snapchat: 'Snapchat', youtube: 'YouTube', twitter: 'X' };
const ikon = (p, k = '') => `<span class="ikon ${p} ${k}" aria-hidden="true">${GAMBAR[p] || '·'}</span>`;

/* ── keadaan kanal ── */
const siap = (k) => k.adaptor && !k.masalah;
/** Kanal yang belum punya akun sendiri tetapi platformnya sudah dikirimi lewat Ayrshare di situs itu. */
const lewatAyrshare = (b, k) => b.kanal.some((x) => x.platform === 'ayrshare' && siap(x) && nyala(b, x) && (x.tujuan || []).includes(k.platform) && (data.ayrshare?.tujuan || []).some((t) => t.id === k.platform));
const akunnya = (k) => (k.platform === 'ayrshare' ? `${(k.tujuan || []).length} akun` : k.sambungan?.akun || k.nama);
const nyala = (b, k) => b.aktif && k.aktif;
const status = (b, k) => (nyala(b, k) ? ['ok', 'Menyala'] : ['', 'Dimatikan']);

/* ── waktu (WIB) ── */
const menitKini = () => Math.floor(Date.now() / 60000 + 420) % 1440;
const menit = (j) => Number(j.slice(0, 2)) * 60 + Number(j.slice(3));
const jam = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}.${String(Math.floor(m % 60)).padStart(2, '0')}`;
const waktu = (x) => new Date(x).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
function slotBerikut(k) {
  if (!k.jatah) return null;
  const a = menit(k.mulai), jarak = (menit(k.selesai) - a) / k.jatah, kini = menitKini();
  for (let n = 0; n < k.jatah; n += 1) if (a + n * jarak > kini) return { t: a + n * jarak, besok: false };
  return { t: a, besok: true };
}

/* ── server ── */
function kabar(html, lama = 6000) { const k = $('#kabar'); k.innerHTML = html; k.hidden = false; clearTimeout(kabar.t); kabar.t = setTimeout(() => { k.hidden = true; }, lama); }
async function api(jalur, badan) {
  const henti = new AbortController(), w = setTimeout(() => henti.abort(), jalur === '/api/kirim' ? 95000 : 30000);
  try {
    const r = await fetch(jalur, { signal: henti.signal, cache: 'no-store', ...(badan ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(badan) } : {}) });
    if (r.status === 401) { location.href = '/masuk'; throw new Error('Sesi habis. Masuk lagi.'); }
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) throw new Error((j && (j.detail || j.error)) || `Server menjawab ${r.status}.`);
    return j;
  } catch (e) { throw e.name === 'AbortError' ? new Error('Server terlalu lama menjawab. Coba lagi.') : e; } finally { clearTimeout(w); }
}
async function muat() {
  if (!data) isi.innerHTML = '<p class="kecil">Memuat…</p>';
  try { data = await api('/api/pusat'); gambar(); } catch (e) {
    if (data) kabar(esc(e.message));
    else isi.innerHTML = `<div class="panel"><div class="isi-panel aksi" style="align-items:center"><span>${esc(e.message)}</span><button class="tombol" type="button" data-aksi="muat">Coba lagi</button></div></div>`;
  }
}

/* ── menu samping ── */
const situsAktif = () => data.bisnis.filter((b) => b.kanal.length);
function menuSamping(rute) {
  $$('.sisi nav a').forEach((a) => (a.getAttribute('href') === rute ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  $('#daftar-situs').innerHTML = situsAktif().map((b) => { const c = b.kanal.some((k) => siap(k) && nyala(b, k)) ? 'ok' : ''; const h = `#/situs/${b.id}`; return `<a href="${h}"${h === rute ? ' aria-current="page"' : ''}><span class="titik ${c}"></span><span class="nama">${esc(b.nama)}</span></a>`; }).join('');
}

/* ── potongan tampilan ── */
const panel = (judul, badan, ujung = '') => `<section class="panel"><header><h2>${judul}</h2>${ujung}</header>${badan}</section>`;
function pos(x, denganSitus) {
  const r = x.rincian || [], gagal = x.status === 'gagal';
  const tautan = r.length ? r.map((y) => (y.url ? `<a href="${esc(y.url)}" target="_blank" rel="noopener">${esc(namaPlatform(y.platform))}</a>` : `${esc(namaPlatform(y.platform))}${y.putus ? ' terputus' : `: ${esc(y.galat || 'gagal')}`}`)).join(' · ') : '';
  return `<div class="baris">${ikon(x.platform)}<div><b>${esc(x.judul || x.konten || 'Posting')}</b><div class="kecil">${waktu(x.at)}${denganSitus ? ` · ${esc(x.situs)}` : ''}${tautan ? ` · ${tautan}` : ''}</div>${x.galat ? `<div class="kecil" style="color:var(--merah)">${esc(x.galat)}</div>` : ''}</div>${x.status === 'terbit' && x.url && !r.length ? `<a class="tombol" href="${esc(x.url)}" target="_blank" rel="noopener">Lihat</a>` : `<span class="st ${gagal ? 'salah' : x.status === 'terbit' ? 'ok' : ''}">${gagal ? 'Gagal' : x.status === 'terbit' ? 'Terbit' : esc(x.status)}</span>`}</div>`;
}
const namaPlatform = (p) => NAMA[p] || data.platform?.[p]?.nama || p;
const riwayatSemua = () => data.bisnis.flatMap((b) => b.riwayat.map((x) => ({ ...x, situs: b.nama }))).sort((a, b) => (a.at < b.at ? 1 : -1));
/** Semua akun yang dipakai, dengan situs-situs yang mengirim ke sana. */
function akunDipakai() {
  const m = new Map(), tambah = (platform, akun, lewat, situs, putus) => { const x = m.get(`${platform}/${akun}`) || { platform, akun, lewat, putus, situs: [] }; if (!x.situs.includes(situs)) x.situs.push(situs); m.set(`${platform}/${akun}`, x); };
  for (const b of situsAktif()) for (const k of b.kanal) {
    if (!siap(k) || !nyala(b, k)) continue;
    if (k.platform !== 'ayrshare') tambah(k.platform, k.sambungan.akun || k.nama, k.sambungan.lewat || '', b.nama);
    else for (const t of data.ayrshare?.tujuan || []) if ((k.tujuan || []).includes(t.id)) tambah(t.id, t.nama.replace(/^\S+ /, ''), 'Ayrshare', b.nama, t.putus);
  }
  return [...m.values()];
}
const barisAkun = (x) => `<div class="baris">${ikon(x.platform)}<div><b>${esc(x.akun)}</b><div class="kecil">${esc(x.situs.length > 3 ? `${x.situs.length} situs` : x.situs.join(', '))}</div></div><span class="st ${x.putus ? 'salah">Terputus' : 'ok">Tersambung'}</span></div>`;
/** Akun yang sambungannya kedaluwarsa di Ayrshare: hanya pemiliknya yang bisa masuk dan menyambungkannya lagi. */
function perluDisambung(P) {
  const L = P.filter((x) => x.putus).map((x) => namaPlatform(x.platform));
  return L.length ? panel(`${L.length} akun terputus`, `<div class="isi-panel"><p style="margin-top:0">${esc(new Intl.ListFormat('id').format(L))} meminta Anda masuk lagi. Sambungkan ulang di Ayrshare; promosinya lalu terkirim ke sana dengan sendirinya.</p><div class="aksi"><a class="tombol utama" href="https://app.ayrshare.com/social-accounts" target="_blank" rel="noopener">Buka Ayrshare</a></div></div>`) : '';
}

/* ── Ringkasan ── */
function ringkasan() {
  const S = situsAktif(), K = S.flatMap((b) => b.kanal.map((k) => [b, k])), q = data.ayrshare?.kuota;
  const hariIni = S.reduce((n, b) => n + b.hariIni, 0), P = akunDipakai();
  const jadwal = K.filter(([b, k]) => siap(k) && nyala(b, k) && !b.berita).map(([b, k]) => ({ b, k, s: slotBerikut(k) })).filter((x) => x.s).sort((x, y) => (x.s.besok - y.s.besok) || x.s.t - y.s.t);
  const berita = K.filter(([b, k]) => siap(k) && nyala(b, k) && b.berita);
  const tgl = new Date().toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return `<div class="kepala"><div><h1>Ringkasan</h1><p class="kecil">${tgl}, ${jam(menitKini())} WIB</p></div></div>
<div class="angka"><div><b>${hariIni}</b><span class="kecil">Terbit hari ini</span></div><div><b>${K.filter(([b, k]) => siap(k) && nyala(b, k)).length}</b><span class="kecil">Kanal menyala</span></div><div><b>${P.filter((x) => !x.putus).length}</b><span class="kecil">Akun tersambung</span></div><div><b>${q ? `${q.terpakai}/${q.batas}` : '–'}</b><span class="kecil">Kuota Ayrshare bulan ini</span></div></div>
${perluDisambung(P)}<div class="dua">${panel('Jadwal berikutnya', jadwal.length || berita.length ? jadwal.slice(0, 7).map(({ b, k, s }) => `<a class="baris" href="#/situs/${b.id}">${ikon(k.platform)}<div><b>${esc(k.berikutnya || 'Belum ada promosi')}</b><div class="kecil">${esc(b.nama)} · ${esc(akunnya(k))}</div></div><span class="jamnya">${s.besok ? '<span class="kecil">besok </span>' : ''}${jam(s.t)}</span></a>`).join('') + berita.map(([b, k]) => `<a class="baris" href="#/situs/${b.id}">${ikon(k.platform)}<div><b>Setiap berita baru</b><div class="kecil">${esc(b.nama)} · ${esc(k.sambungan.akun || k.nama)}</div></div><span class="st ok">Otomatis</span></a>`).join('') : '<p class="kosong">Belum ada kanal yang menyala.</p>')}
${panel('Akun tersambung', P.slice(0, 7).map(barisAkun).join('') || '<p class="kosong">Belum ada akun.</p>', '<a class="kecil" href="#/sambungan">Semua akun</a>')}</div>
${panel('Situs', S.map((b) => `<div class="baris"><span class="huruf" aria-hidden="true">${esc(b.nama[0].toUpperCase())}</span><div><a href="#/situs/${b.id}" style="color:inherit;text-decoration:none"><b>${esc(b.nama)}</b></a><div class="kanal-mini" style="margin-top:5px">${b.kanal.map((k) => ikon(k.platform, `kecilan ${siap(k) && nyala(b, k) ? '' : 'mati'}`)).join('')}</div></div>${saklar(b)}</div>`).join(''))}
${panel('Posting terakhir', riwayatSemua().slice(0, 8).map((x) => pos(x, true)).join('') || '<p class="kosong">Belum ada posting minggu ini.</p>', '<a class="kecil" href="#/riwayat">Semua riwayat</a>')}`;
}
const saklar = (b) => `<label class="saklar"><input type="checkbox" data-situs="${b.id}"${b.aktif ? ' checked' : ''} aria-label="Autopost ${esc(b.nama)}"><span></span></label>`;

/* ── satu situs ── */
function situs(id) {
  const b = data.bisnis.find((x) => x.id === id);
  if (!b) return '<div class="kepala"><h1>Situs tidak ditemukan</h1></div><p><a href="#/">Kembali ke ringkasan</a></p>';
  const A = b.kanal.filter(siap), L = b.kanal.filter((k) => !siap(k));
  return `<div class="kepala"><div><h1>${esc(b.nama)}</h1><p class="kecil">${b.situs[0] ? `<a href="https://${b.situs[0]}" target="_blank" rel="noopener">${esc(b.situs[0])}</a> · ` : ''}${b.hariIni} terbit hari ini</p></div><div class="aksi" style="align-items:center"><span class="kecil">${b.aktif ? 'Autopost menyala' : 'Autopost dimatikan'}</span>${saklar(b)}</div></div>
${panel('Kanal', A.map((k) => kanal(b, k)).join('') + (L.length ? `<details class="sisa"><summary>Kanal lain <span class="kecil">${L.length}</span></summary>${L.map((k) => `<div class="baris">${ikon(k.platform)}<div><b>${esc(k.nama)}</b>${k.akunNama !== k.nama ? ` <span class="kecil">${esc(k.akunNama)}</span>` : ''}<div class="kecil">${esc(lewatAyrshare(b, k) ? 'Dikirim lewat Ayrshare' : k.catatan || 'Belum ada akunnya')}</div></div></div>`).join('')}</details>` : ''))}
${panel(b.berita ? 'Berita terbaru' : 'Promosi berikutnya', `<div id="pustaka" data-situs-konten="${b.id}">${pustaka(b)}</div>`, `<span class="kecil">${b.konten} ${b.berita ? 'berita' : 'siap kirim'}</span>`)}
${panel('Posting terakhir', b.riwayat.map((x) => pos(x)).join('') || '<p class="kosong">Belum ada posting minggu ini.</p>')}`;
}
function pustaka(b) {
  const K = konten[b.id];
  if (!K) return '<p class="kosong">Memuat…</p>';
  if (!K.length) return `<p class="kosong">${b.berita ? 'Menunggu berita baru dari situsnya.' : 'Promosi untuk situs ini belum dibuat.'}</p>`;
  const dipakai = new Set(b.riwayat.map((r) => r.konten));
  const urut = b.berita ? [...K].reverse() : [...K.filter((x) => !dipakai.has(x.id)), ...K.filter((x) => dipakai.has(x.id))];
  return `<div class="pustaka">${urut.slice(0, 12).map((x) => `<article>${x.gambar ? `<img loading="lazy" src="${esc(x.gambar)}" alt="${esc(x.alt)}">` : '<div class="tanpa"></div>'}<b>${esc(x.judul)}</b><p>${esc(x.teks.replace(x.judul, '').trim())}</p>${x.tautan ? `<a class="kecil" href="${esc(x.tautan)}" target="_blank" rel="noopener">Buka halamannya</a>` : ''}</article>`).join('')}</div>`;
}
function kanal(b, k) {
  const s = k.sambungan, id = `${b.id}/${k.id}`, [c, t] = status(b, k);
  return `<div class="baris">${ikon(k.platform)}<div><b>${esc(k.nama)}</b>${k.platform === 'ayrshare' ? '' : `<div class="kecil">${esc(s.akun)}${s.lewat ? ` · lewat ${esc(s.lewat)}` : ''}</div>`}</div><span class="st ${c}">${t}</span>${k.platform === 'ayrshare' ? `<div class="lebar kecil">${esc(s.akun)}</div>` : ''}
<div class="lebar kecil">${b.berita ? 'Setiap berita baru' : `${k.jatah} per hari`}, ${k.mulai.replace(':', '.')}–${k.selesai.replace(':', '.')} WIB${s.kuota ? ` · kuota bulan ini ${s.kuota.terpakai}/${s.kuota.batas}` : ''}</div>
<div class="lebar aksi" style="margin-top:6px"><button class="tombol" type="button" data-aksi="coba" data-id="${id}">Kirim sekarang</button><button class="tombol" type="button" data-aksi="atur" data-id="${id}" aria-expanded="${buka[id] === 'atur'}">Atur</button></div>${laci(b, k)}</div>`;
}

/* ── laci: pengaturan kanal, atau tulis posting ── */
const dipakaiOleh = (b, k, org) => { for (const x of data.bisnis) for (const y of x.kanal) if (x.id !== b.id && y.platform === k.platform && y.org === org) return x.nama; return ''; };
function laci(b, k) {
  const id = `${b.id}/${k.id}`;
  return buka[id] === 'atur' ? `<div class="laci">${atur(b, k)}</div>` : buka[id] === 'coba' ? `<div class="laci">${tulis(b, k)}</div>` : '';
}
function atur(b, k) {
  const s = k.sambungan || {};
  let akun = '';
  if (k.platform === 'ayrshare') akun = `<fieldset style="border:0;padding:0;margin:0"><legend style="font-size:14px;font-weight:600;padding:0">Akun tujuan</legend>${(s.tujuan || []).map((t) => `<label class="centang"><input type="checkbox" data-t="${t.id}"${(k.tujuan || []).includes(t.id) ? ' checked' : ''}>${esc(t.nama)}</label>`).join('')}</fieldset>`;
  else if (s.pilihan && (s.pilihan.length || k.platform !== 'pinterest')) akun = `<label class="isian">${{ pinterest: 'Papan Pinterest', instagram: 'Akun Instagram', facebook: 'Halaman Facebook' }[k.platform] || 'Akun'}<select data-f="org"><option value="">${s.akun && !k.org && k.platform !== 'pinterest' ? `Otomatis: ${esc(s.akun)}` : 'Otomatis'}</option>${s.pilihan.map((x) => { const d = dipakaiOleh(b, k, x.id); return `<option value="${esc(x.id)}"${x.id === k.org ? ' selected' : ''}>${esc(x.nama)}${d ? ` · dipakai ${esc(d)}` : ''}</option>`; }).join('')}</select></label>`;
  else if (k.platform === 'linkedin') akun = `<label class="isian">ID halaman perusahaan<input data-f="org" inputmode="numeric" value="${esc(k.org)}" placeholder="Kosong = profil Anda"></label>`;
  return `<form data-form="${b.id}/${k.id}" style="display:grid;gap:14px"><label class="centang"><input type="checkbox" data-f="aktif"${k.aktif ? ' checked' : ''}>Autopost di kanal ini</label><div class="kisi"><label class="isian">Paling banyak per hari<input type="number" min="0" max="${k.maks}" data-f="jatah" value="${k.jatah}"></label><label class="isian">Mulai (WIB)<input type="time" data-f="mulai" value="${k.mulai}"></label><label class="isian">Selesai (WIB)<input type="time" data-f="selesai" value="${k.selesai}"></label></div>${akun}<div class="aksi"><button class="tombol utama">Simpan</button><button class="tombol" type="button" data-aksi="tutup" data-id="${b.id}/${k.id}">Tutup</button></div></form>`;
}
function kontenBerikut(b, k) {
  const sudah = new Set(b.riwayat.filter((r) => r.kanal === k.id && r.status === 'terbit').map((r) => r.konten));
  const cocok = (konten[b.id] || []).filter((q) => (!q.platform?.length || q.platform.includes(k.platform)) && (q.gambar || !['instagram', 'pinterest'].includes(k.platform)));
  return cocok.find((q) => !sudah.has(q.id)) || cocok[0] || {};
}
function tulis(b, k) {
  if (!konten[b.id]) return '<p class="kecil">Memuat…</p>';
  const x = kontenBerikut(b, k);
  return `<form data-kirim="${b.id}/${k.id}" data-konten="${esc(x.id || '')}" style="display:grid;gap:14px"><label class="isian">Teks<textarea name="teks" required>${esc(x.teks || '')}</textarea></label><label class="isian">Hashtag<input name="tagar" value="${esc((x.tagar || []).join(' '))}"></label><label class="isian">Tautan<input name="tautan" type="url" value="${esc(x.tautan || '')}" placeholder="https://"></label><label class="isian">Gambar<input name="gambar" type="url" value="${esc(x.gambar || '')}" placeholder="https://"${{ instagram: 1, pinterest: 1 }[k.platform] ? ' required' : ''}></label>${x.gambar ? `<img src="${esc(x.gambar)}" alt="">` : ''}<div class="aksi"><button class="tombol utama">Kirim ke ${esc(akunnya(k))}</button><button class="tombol" type="button" data-aksi="tutup" data-id="${b.id}/${k.id}">Batal</button></div></form>`;
}

/* ── riwayat dan sambungan ── */
function riwayat() {
  const R = riwayatSemua(), F = { semua: R, terbit: R.filter((x) => x.status === 'terbit'), gagal: R.filter((x) => x.status === 'gagal') };
  return `<div class="kepala"><div><h1>Riwayat</h1><p class="kecil">Tujuh hari terakhir, semua situs</p></div></div><div class="pilah">${[['semua', 'Semua'], ['terbit', 'Terbit'], ['gagal', 'Gagal']].map(([k, t]) => `<button class="tombol" type="button" data-aksi="pilah" data-id="${k}" aria-pressed="${pilah === k}">${t} ${F[k].length}</button>`).join('')}</div><section class="panel daftar">${F[pilah].map((x) => pos(x, true)).join('') || '<p class="kosong">Belum ada posting di sini.</p>'}</section>`;
}
const PANDUAN = [
  ['facebook', 'Halaman Facebook', ['Di developers.facebook.com, buka aplikasi aisign → Facebook Login → Settings, lalu tempel alamat di bawah ke Valid OAuth Redirect URIs.', 'Tekan Sambungkan, lalu centang Halamannya.'], [['Alamat pengalihan', '/oauth/facebook/callback'], ['Pencabutan izin', '/oauth/facebook/uninstall'], ['Penghapusan data', '/oauth/facebook/delete']]],
  ['threads', 'Threads', ['Di aplikasi aisign → Akses API Threads → Pengaturan, tempel ketiga alamat di bawah.', 'Peran aplikasi → Tambahkan Orang → Threads Tester. Terima undangannya di Threads: Pengaturan akun → Izin situs web.', 'Tekan Sambungkan.'], [['Alamat pengalihan', '/oauth/threads/callback'], ['Pencabutan izin', '/oauth/threads/uninstall'], ['Penghapusan data', '/oauth/threads/hapus']]],
  ['instagram', 'Instagram', ['Akunnya dibaca dari token System User „aisign“. Akun baru: tugaskan ke System User itu di Meta Business.'], []],
  ['pinterest', 'Pinterest', ['Secret GitHub di repository aisign: PINTEREST_APP_ID_<SITUS> dan PINTEREST_APP_SECRET_<SITUS>.', 'Nyalakan verifikasi dua langkah di akun Pinterest pemilik aplikasinya. AISIGN lalu tersambung sendiri paling lama 30 menit.', 'Aplikasi dengan Trial access hanya menampilkan pin kepada akun Anda sendiri. Minta Standard access di developers.pinterest.com → My apps supaya tampil untuk umum.'], [['Redirect URI', 'https://xaa.es/pinterest/callback']]],
  ['linkedin', 'LinkedIn', ['Secret GitHub: LINKEDIN_CLIENT_ID_<SITUS> dan LINKEDIN_SECRET_ID_<SITUS>.', 'Di linkedin.com/developers → aplikasi Anda → Auth, tambahkan alamat di bawah ke Authorized redirect URLs.', 'Tekan Sambungkan.'], [['Redirect URL', '/oauth/linkedin/callback']]],
  ['ayrshare', 'Ayrshare', ['Akun media sosialnya diatur di app.ayrshare.com. Satu konten ke beberapa akun dihitung satu.'], []],
];
/** Situs yang dipakai saat menyambungkan lewat aplikasi milik sendiri. */
const LEWAT = { facebook: ['mediabahari'], threads: ['axto-io'], linkedin: ['axto-dev', 'xaa'], pinterest: ['rubiy', 'luaja'] };
function sambungan() {
  const lain = data.bisnis.filter((b) => !b.kanal.length), B = data.buffer || {}, nama = (id) => data.bisnis.find((b) => b.id === id).nama;
  const alamat = ([t, u]) => { const h = u[0] === '/' ? location.origin + u : u; return `<div class="alamat"><span class="kecil">${t}</span><code>${h}</code><button class="tombol" type="button" data-aksi="salin" data-id="${h}">Salin</button></div>`; };
  const buffer = `<div class="isi-panel"><p style="margin-top:0">${B.kunci ? (B.akun.length ? `Kunci Buffer terpasang: ${B.akun.map((a) => esc(a.nama)).join(', ')}.` : 'Kunci Buffer terpasang. Sambungkan akunnya di Buffer; AISIGN membacanya sendiri paling lama 30 menit kemudian.') : 'Satu kunci Buffer membuka Halaman Media Bahari, Threads, dan Pinterest sekaligus.'}</p>${B.kunci ? '' : `<ol><li>Di Buffer, sambungkan Halaman Media Bahari, lalu Threads dan Pinterest.</li><li>Di Buffer, buka Settings → API dan buat satu kunci.</li><li>Simpan kunci itu sebagai secret GitHub <code>BUFFER_API_KEY</code>.</li></ol>`}<div class="aksi"><a class="tombol${B.kunci && B.akun.length ? '' : ' utama'}" href="https://publish.buffer.com/channels/connect" target="_blank" rel="noopener">Buka Buffer</a>${B.kunci ? '' : '<a class="tombol" href="https://publish.buffer.com/settings/api" target="_blank" rel="noopener">Buat kunci</a><a class="tombol" href="https://github.com/p2nshooter/aisign/settings/secrets/actions/new" target="_blank" rel="noopener">Simpan di GitHub</a>'}</div></div>`;
  return `<div class="kepala"><div><h1>Sambungan</h1><p class="kecil">AISIGN memilih sendiri akun yang cocok untuk setiap promosi</p></div></div>
${perluDisambung(akunDipakai())}
${panel('Akun tersambung', akunDipakai().map(barisAkun).join('') || '<p class="kosong">Belum ada akun.</p>')}
${panel('Facebook, Threads, dan Pinterest', buffer)}
<section class="panel panduan"><details><summary>Aplikasi milik sendiri</summary>${PANDUAN.map(([p, n, l, a]) => `<h3>${ikon(p, 'kecilan')}${n}</h3><ol>${l.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>${a.map(alamat).join('')}${(LEWAT[p] || []).map((id) => `<a class="tombol" href="/oauth/${p}/mulai?bisnis=${id}">Sambungkan ${esc(nama(id))}</a>`).join('')}`).join('')}</details></section>${lain.length ? panel('Situs tanpa media sosial', `<p class="kosong">${lain.map((b) => esc(b.nama)).join(', ')}</p>`) : ''}`;
}

/* ── gambar ulang ── */
async function ambilKonten(id) {
  if (konten[id]) return;
  try { konten[id] = (await api(`/api/konten?bisnis=${id}`)).konten; } catch (e) { konten[id] = []; kabar(esc(e.message)); }
  gambar();
}
function gambar() {
  if (!data) return;
  const rute = location.hash || '#/', m = /^#\/situs\/([\w-]+)$/.exec(rute), y = scrollY;
  isi.innerHTML = m ? situs(m[1]) : rute === '#/riwayat' ? riwayat() : rute === '#/sambungan' ? sambungan() : ringkasan();
  menuSamping(rute);
  if (m && data.bisnis.some((b) => b.id === m[1])) ambilKonten(m[1]);
  scrollTo(0, y);
}
const cari = (id) => { const [x, y] = id.split('/'), b = data.bisnis.find((q) => q.id === x); return [b, b.kanal.find((q) => q.id === y)]; };
const menuBuka = (v) => document.body.classList.toggle('menu-buka', v);

document.addEventListener('click', async (e) => {
  if (e.target.closest('.sisi a')) menuBuka(false);
  const t = e.target.closest('[data-aksi]');
  if (!t) return;
  const { aksi, id } = t.dataset;
  if (aksi === 'menu') menuBuka(!document.body.classList.contains('menu-buka'));
  else if (aksi === 'muat') { await muat(); }
  else if (aksi === 'pilah') { pilah = id; gambar(); }
  else if (aksi === 'tutup') { delete buka[id]; gambar(); }
  else if (aksi === 'atur' || aksi === 'coba') { buka[id] = buka[id] === aksi ? '' : aksi; gambar(); if (buka[id] === 'coba') ambilKonten(id.split('/')[0]); }
  else if (aksi === 'keluar') { await fetch('/api/keluar', { method: 'POST' }).catch(() => null); location.href = '/masuk'; }
  else if (aksi === 'salin') { try { await navigator.clipboard.writeText(id); t.textContent = 'Tersalin'; } catch { getSelection().selectAllChildren(t.previousElementSibling); t.textContent = 'Terpilih'; } setTimeout(() => { t.textContent = 'Salin'; }, 2500); }
});
document.addEventListener('change', async (e) => {
  const id = e.target.dataset.situs;
  if (!id) return;
  try { await api('/api/bisnis', { id, cfg: { aktif: e.target.checked } }); kabar(e.target.checked ? 'Autopost situs ini menyala.' : 'Autopost situs ini dimatikan.'); } catch (x) { kabar(esc(x.message)); }
  muat();
});
document.addEventListener('submit', async (e) => {
  const f = e.target;
  if (!f.dataset.form && !f.dataset.kirim) return;
  e.preventDefault();
  const id = f.dataset.form || f.dataset.kirim, [b, k] = cari(id), t = f.querySelector('button'), label = t.textContent;
  t.disabled = true;
  try {
    if (f.dataset.form) {
      const o = {};
      $$('[data-f]', f).forEach((i) => { o[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.type === 'number' ? Number(i.value) : i.value; });
      if ($('[data-t]', f)) o.tujuan = $$('[data-t]', f).filter((i) => i.checked).map((i) => i.dataset.t);
      await api('/api/bisnis', { id: b.id, cfg: { kanal: { [k.id]: o } } });
      kabar('Tersimpan.');
    } else {
      t.textContent = 'Mengirim…';
      const x = kontenBerikut(b, k), v = { teks: f.teks.value, tautan: f.tautan.value, gambar: f.gambar.value };
      const ubah = ['teks', 'tautan', 'gambar'].some((n) => v[n] !== (x[n] || ''));
      const r = await api('/api/kirim', { bisnis: b.id, kanal: k.id, item: { ...x, ...v, id: ubah ? '' : x.id, tagar: f.tagar.value } });
      if (r.status !== 'terbit') throw new Error(r.galat || r.status);
      kabar(`Terbit.${r.url ? ` <a href="${esc(r.url)}" target="_blank" rel="noopener">Lihat posting</a>` : ''}`, 15000);
    }
    delete buka[id];
    await muat();
  } catch (x) { t.disabled = false; t.textContent = label; kabar(esc(x.message), 12000); }
});
addEventListener('hashchange', () => { gambar(); scrollTo(0, 0); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') menuBuka(false); });

const u = new URLSearchParams(location.search), baru = u.get('tersambung');
if (NAMA[baru]) { kabar(`${NAMA[baru]} tersambung.`); history.replaceState(null, '', `/portal#/situs/${(u.get('bisnis') || '').replace(/[^\w-]/g, '')}`); }
muat();
