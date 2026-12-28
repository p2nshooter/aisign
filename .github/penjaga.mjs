// Penjaga mesin (pemilik, 28 Des 2026: „full otomatis tanpa pengendali … pastikan tidak pernah mati“). Gratis: GitHub Actions saja.
// Tiap 6 jam:
//  1. mesin yang jalan terakhirnya gagal, atau yang jadwalnya dilewati GitHub, dijalankan lagi (paling banyak sekali per putaran);
//  2. token Google (bila repo ini punya) diperiksa: diterima, izinnya lengkap, umurnya tidak dibatasi 7 hari;
//  3. seminggu sekali catatan kerja mesin ditulis ke LAPORAN-MESIN.md;
//  4. hal yang hanya bisa dikerjakan pemilik ditulis di satu Issue, dan ditutup sendiri setelah beres.
// Tidak ada kunci, dompet, saldo, atau nama akun yang ditulis ke log, berkas, atau Issue.
const REPO = process.env.GITHUB_REPOSITORY, CABANG = process.env.CABANG, T = process.env.GH_TOKEN;
const MESIN = (process.env.MESIN || '').split(/\s+/).filter(Boolean).map((x) => { const [berkas, jam] = x.split('='); return { berkas, jam: Number(jam) || 24 }; });
const JUDUL = 'Mesin membutuhkan pemilik';
const gh = async (m, jalur, isi) => {
  const r = await fetch(`https://api.github.com/repos/${REPO}/${jalur}`, { method: m, headers: { authorization: `Bearer ${T}`, accept: 'application/vnd.github+json', 'content-type': 'application/json' }, body: isi ? JSON.stringify(isi) : undefined });
  const t = await r.text();
  if (!r.ok && r.status !== 404) throw new Error(`github ${m} ${jalur.split('?')[0]}: ${r.status}`);
  return r.status === 404 ? null : t ? JSON.parse(t) : {};
};
const umur = (t) => (Date.now() - Date.parse(t)) / 36e5;
const perlu = [], baris = [];

// Perintah harian pusat komando (ulyah.com, pusat/perintah.json): target dan batas jam mesin repo ini. Hanya mesin yang terdaftar
// di MESIN yang diikuti; bila pusat tidak terbaca atau perintahnya lebih tua dari 3 hari, batas bawaan yang dipakai.
const pusat = await fetch('https://raw.githubusercontent.com/p2nshooter/ulyah.com/main/pusat/perintah.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
const tugas = new Map((pusat && umur(pusat.dibuat) < 72 ? pusat.mesin?.[REPO.split('/')[1]] || [] : []).map((x) => [x.alur, x]));
for (const m of MESIN) { const t = tugas.get(m.berkas); if (t) { m.jam = Math.min(168, Math.max(4, Number(t.jam) || m.jam)); if (t.target > 0) m.target = `${Number(t.target)} ${String(t.satuan).replace(/[^\w ]/g, '')} per hari`; } }
console.log(tugas.size ? `perintah pusat ${pusat.hari}: ${tugas.size} mesin repo ini` : 'perintah pusat belum ada, memakai batas bawaan');

for (const m of MESIN) {
  const w = await gh('GET', `actions/workflows/${m.berkas}`);
  if (!w) { console.log(`${m.berkas}: tidak ada di cabang utama`); continue; }
  if (w.state === 'disabled_manually') { console.log(`${m.berkas}: dimatikan pemilik, dibiarkan`); continue; }
  // jadwal yang dicabut dari berkas alurnya berarti mesin itu sengaja dihentikan: tidak dijalankan lagi
  const alur = await gh('GET', `contents/.github/workflows/${m.berkas}?ref=${encodeURIComponent(CABANG)}`);
  if (alur?.content && !/^\s+schedule:/m.test(Buffer.from(alur.content, 'base64').toString('utf8'))) { console.log(`${m.berkas}: jadwalnya sudah dicabut, dibiarkan berhenti`); continue; }
  const semua = (await gh('GET', `actions/workflows/${m.berkas}/runs?per_page=100`)).workflow_runs || [];
  const jalan = semua.filter((r) => r.head_branch === CABANG);
  const aktif = jalan.find((r) => r.status !== 'completed');
  const beres = jalan.find((r) => r.conclusion === 'success');
  const tua = beres ? umur(beres.updated_at) : Infinity;
  const minggu = jalan.filter((r) => umur(r.created_at) < 168 && r.status === 'completed');
  baris.push(`| ${w.name} | ${minggu.filter((r) => r.conclusion === 'success').length} | ${minggu.filter((r) => r.conclusion !== 'success').length} | ${beres ? beres.updated_at.slice(0, 16).replace('T', ' ') : '-'} |`);
  let ket = aktif ? 'sedang jalan' : tua <= m.jam ? 'sehat' : 'terlambat atau gagal';
  if (!aktif && tua > m.jam) {
    await gh('POST', `actions/workflows/${m.berkas}/dispatches`, { ref: CABANG });
    ket += ' → dijalankan lagi';
  }
  if (tua > Math.max(48, m.jam * 4)) perlu.push(`Mesin \`${m.berkas}\` belum berhasil sejak ${beres ? beres.updated_at.slice(0, 16).replace('T', ' ') + ' UTC' : 'dipasang'} walaupun sudah dijalankan ulang otomatis. Log: https://github.com/${REPO}/actions/workflows/${m.berkas}`);
  console.log(`${m.berkas}: ${ket} · berhasil terakhir ${beres ? `${tua.toFixed(1)} jam lalu` : 'belum ada'} (batas ${m.jam} jam)${m.target ? ` · target ${m.target}` : ''}`);
}

for (const p of ['YOUTUBE', 'COLAB']) {
  const [id, rahasia, segar] = ['CLIENT_ID', 'CLIENT_SECRET', 'REFRESH_TOKEN'].map((k) => (process.env[`${p}_${k}`] || '').trim());
  if (!id || !rahasia || !segar) continue;
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: rahasia, refresh_token: segar, grant_type: 'refresh_token' }) });
  const j = await r.json().catch(() => ({}));
  if (j.access_token) console.log(`::add-mask::${j.access_token}`);
  const izin = String(j.scope || '');
  if (!j.access_token) {
    if (j.error === 'invalid_grant') perlu.push(`Google menolak \`${p}_REFRESH_TOKEN\` (dicabut atau kedaluwarsa). Buat refresh token baru dengan izin YouTube dan Colab, lalu simpan di Settings → Secrets → Actions.`);
    console.log(`token ${p}: ditolak (${j.error || r.status})`);
  } else {
    const kurang = [['youtube', 'YouTube'], ['colaboratory', 'Colab']].filter(([k]) => !izin.includes(k)).map(([, n]) => n);
    if (j.refresh_token_expires_in) perlu.push(`\`${p}_REFRESH_TOKEN\` hanya berlaku ${Math.round(j.refresh_token_expires_in / 86400)} hari lagi karena aplikasi Google masih berstatus Testing. Buka Google Cloud Console → Google Auth Platform → Audience → Publish app (In production), lalu buat refresh token baru.`);
    if (kurang.length) perlu.push(`\`${p}_REFRESH_TOKEN\` belum punya izin ${kurang.join(' dan ')}.`);
    console.log(`token ${p}: diterima · ${j.refresh_token_expires_in ? `dibatasi ${Math.round(j.refresh_token_expires_in / 86400)} hari` : 'tidak dibatasi waktu'}${kurang.length ? ` · izin kurang: ${kurang.join(', ')}` : ''}`);
  }
}

const lama = await gh('GET', `contents/LAPORAN-MESIN.md?ref=${encodeURIComponent(CABANG)}`);
const isiLama = lama ? Buffer.from(lama.content, 'base64').toString('utf8') : '';
const tgl = /Diperbarui: (\S+ \S+)/.exec(isiLama)?.[1];
if (baris.length && (!tgl || umur(`${tgl.replace(' ', 'T')}:00Z`) >= 164)) {
  const isi = ['# Laporan mesin mingguan', '', `Diperbarui: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC, otomatis oleh penjaga mesin (.github/workflows/penjaga.yml).`, '',
    '| Mesin | Berhasil (7 hari) | Gagal atau dihentikan (7 hari) | Berhasil terakhir (UTC) |', '|---|---|---|---|', ...baris, ''].join('\n');
  await gh('PUT', 'contents/LAPORAN-MESIN.md', { message: 'Laporan mesin mingguan [skip ci]', branch: CABANG, sha: lama?.sha, content: Buffer.from(isi).toString('base64') });
  console.log('laporan mingguan ditulis');
}

const terbuka = ((await gh('GET', 'issues?state=open&per_page=100')) || []).find((i) => i.title === JUDUL && !i.pull_request);
const badan = perlu.length ? `${perlu.map((x) => `- ${x}`).join('\n')}\n\nMesin lain tetap jalan. Issue ini ditutup otomatis setelah beres.` : '';
if (perlu.length && !terbuka) await gh('POST', 'issues', { title: JUDUL, body: badan });
else if (perlu.length && terbuka.body !== badan) await gh('PATCH', `issues/${terbuka.number}`, { body: badan });
else if (!perlu.length && terbuka) await gh('PATCH', `issues/${terbuka.number}`, { state: 'closed', state_reason: 'completed' });
console.log(perlu.length ? `perlu pemilik: ${perlu.length} hal (lihat Issue)` : 'semua sehat, tidak ada yang perlu dikerjakan pemilik');
