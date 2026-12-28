/* Halaman masuk AISIGN: jadwal siar (hiasan) dan formulir masuk dengan 2FA. */
const $ = (s) => document.querySelector(s);

/* Jadwal siar: setiap kanal, 24 jam, garis kuning = waktu sekarang (WIB) */
(() => {
  const wadah = $('#siar');
  if (!wadah) return;
  const L = [['Instagram', '#ff7eb6', [8, 11.5, 14.5, 18, 20.5]], ['Facebook', '#7fb0ff', [6, 8, 10, 12, 14, 16, 18, 20, 22]], ['Threads', '#e8eef7', [7, 10.5, 13, 16.5, 19.5, 22.5]], ['Pinterest', '#ff8f8f', [9, 12, 15, 17, 19, 21]], ['LinkedIn', '#8fc7ff', [8.5, 13.5]], ['Bluesky', '#9adcff', [11, 17.5, 21.5]]];
  const kini = (((Date.now() / 60000 + 420) % 1440) + 1440) % 1440 / 60;
  const persen = (j) => `${((j / 24) * 100).toFixed(2)}%`;
  wadah.innerHTML = `<div class="judul">Jadwal siar hari ini</div>${L.map(([n, w, J]) => `<div class="lajur"><span>${n}</span><div class="pita">${J.map((j) => `<i class="${j <= kini ? 'sudah' : ''}" style="left:${persen(j)};--w:${w}"></i>`).join('')}<span class="kini" style="left:${persen(kini)}"></span></div></div>`).join('')}<div class="jam"><span></span><div><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div></div>`;
})();

const ALASAN = { email: 'Email ini tidak dikenali.', sandi: 'Kata sandi salah.', kode_2fa: 'Kode 2FA salah atau sudah lewat. Isi 6 angka terbaru dari aplikasi authenticator.', rate_limited: 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.', input: 'Lengkapi email dan kata sandi.' };
const f = $('#f'), galat = $('#galat'), tombol = f.querySelector('button[type=submit]');
$('#lihat').addEventListener('click', (e) => {
  const s = f.password, buka = s.type === 'password';
  s.type = buka ? 'text' : 'password';
  e.currentTarget.textContent = buka ? 'Sembunyikan' : 'Tampilkan';
});
f.code.addEventListener('input', () => { f.code.value = f.code.value.replace(/\D/g, '').slice(0, 6); });
const salah = (t) => { galat.textContent = t; galat.hidden = !t; };

f.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  salah('');
  tombol.disabled = true; tombol.textContent = 'Memeriksa…';
  try {
    const r = await fetch('/api/masuk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(f))) });
    if (r.ok) { location.href = '/portal'; return; }
    const j = await r.json().catch(() => ({}));
    if (j.daftar) pasang(j.daftar); else salah(ALASAN[j.error] || `Belum bisa masuk (${j.error || r.status}). Coba lagi.`);
  } catch { salah('Tidak tersambung ke server. Periksa internet Anda, lalu coba lagi.'); }
  tombol.disabled = false; tombol.textContent = 'Masuk';
});

/* Login pertama: kunci 2FA baru, ditampilkan sekali */
function pasang(d) {
  const p = $('#pasang');
  p.querySelector('code').textContent = d.secret;
  p.querySelector('a').href = d.uri;
  p.hidden = false;
  f.code.value = ''; f.code.focus();
}
$('#salin').addEventListener('click', async (e) => {
  const t = e.currentTarget, c = $('#pasang code');
  try { await navigator.clipboard.writeText(c.textContent); t.textContent = 'Tersalin'; } catch { getSelection().selectAllChildren(c); t.textContent = 'Terpilih, tekan salin'; }
  setTimeout(() => { t.textContent = 'Salin kunci'; }, 2500);
});
