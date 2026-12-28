// The film list of this channel, written from the channel itself after every run: film/DAFTAR-FILM.md (public facts only:
// title, date, length, views, link). Owner, 28 Dec 2026: „berapa film yang dibuat di setiap channel“.
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import C from './config.mjs';
import { accessToken, youtubeReady } from './youtube.mjs';

if (!youtubeReady()) { console.log('film list: no YouTube credentials here'); process.exit(0); }
const get = async (path) => {
  const r = await fetch(`https://www.googleapis.com/youtube/v3${path}`, { headers: { authorization: `Bearer ${await accessToken()}` } });
  if (!r.ok) throw new Error(`youtube ${path.split('?')[0]}: ${r.status}`);
  return r.json();
};
const ch = (await get('/channels?part=snippet,contentDetails,statistics&mine=true')).items?.[0];
if (!ch) { console.log('film list: this token has no channel'); process.exit(0); }
const ids = [];
for (let page = ''; ;) {
  const j = await get(`/playlistItems?part=contentDetails&maxResults=50&playlistId=${ch.contentDetails.relatedPlaylists.uploads}${page && `&pageToken=${page}`}`);
  ids.push(...(j.items || []).map((i) => i.contentDetails.videoId));
  if (!j.nextPageToken) break;
  page = j.nextPageToken;
}
const v = [];
for (let i = 0; i < ids.length; i += 50) v.push(...((await get(`/videos?part=snippet,contentDetails,statistics,status&id=${ids.slice(i, i + 50).join(',')}`)).items || []));
const secs = (d) => { const m = /P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(d) || []; return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0); };
const film = v.filter((x) => x.status.privacyStatus === 'public').map((x) => ({ id: x.id, t: x.snippet.title.replace(/\|/g, '/'), d: x.snippet.publishedAt.slice(0, 10), s: secs(x.contentDetails.duration), n: Number(x.statistics.viewCount || 0) })).sort((a, b) => (a.d < b.d ? 1 : -1));
const jam = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const long = film.filter((f) => f.s >= 480).length;
const sum = film.reduce((a, f) => a + f.s, 0);
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'DAFTAR-FILM.md'), [
  `# Daftar film — ${ch.snippet.title} (${C.label})`, '',
  `- Film publik: **${film.length}** (${long} film panjang 8 menit ke atas), total ${Math.round(sum / 60)} menit`,
  `- Tayangan: ${ch.statistics.viewCount} · pelanggan: ${ch.statistics.subscriberCount}`,
  `- Diperbarui otomatis oleh mesin film: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, '',
  '| Tanggal | Judul | Panjang | Tayangan | Tautan |', '|---|---|---|---|---|',
  ...film.map((f) => `| ${f.d} | ${f.t} | ${jam(f.s)} | ${f.n} | https://youtu.be/${f.id} |`), ''].join('\n'));
const day = {}; for (const f of film) day[f.d] = (day[f.d] || 0) + 1;
console.log(`film list: ${ch.snippet.title}: ${film.length} public (${long} long), ${v.length - film.length} not public, per day ${JSON.stringify(day)}`);
