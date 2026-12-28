# aisign

Repository for aisign.my.id (Master AXTO Final Gabungan v2, Phase 1.5). It uses its own Cloudflare account and its own
secrets only (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_KEY`, `CLOUDFLARE_EMAIL`). Storage: R2 only.

| Berkas | Isi |
|---|---|
| `web/src/index.js` | Worker: masuk admin + 2FA (ditutup 15 menit setelah 8 kali gagal), portal, OAuth per situs, gambar promosi `/media/…`, cron 10 menit |
| `web/src/halaman.js`, `web/public/aset/` | tampilan halaman masuk dan portal (gaya, skrip dan huruf = berkas statis) |
| `web/src/bisnis.js` | setiap bisnis di github.com/p2nshooter: kanal media sosial, jatah, jam tayang, kode nama secret. Situs berita (`umpan`) diposting langsung dari umpan situsnya, setiap berita sekali, selalu dengan hashtag |
| `web/src/pusat.js` | penjadwal: pengaturan, konten, jejak dan riwayat setiap bisnis terpisah di R2 `aisign/bisnis/<id>/` |
| `web/src/kunci.js` | tempat kunci per situs: secret GitHub (mis. `PINTEREST_APP_ID_RUBIY`), cadangan dan token di R2 privat |
| `web/src/{instagram,facebook,threads,pinterest,linkedin,ayrshare}.js` | satu adaptor per platform; X, Telegram dan YouTube belum dipindah |
| `.github/workflows/deploy.yml` | uji, deploy, pasang secret (yang kosong dilewati), uji asap. Tambah atau ganti secret → jalankan ulang |
| `ops/cek-kunci.mjs`, `ops/cek-portal.mjs`, `ops/audit.mjs` | pemeriksa baca-saja, lewat workflow-nya masing-masing |

Moved from the axto repository (`aisign/web`) as it was; the only changes are the storage bucket (`aisign-data` in this
account), the domain routes and the import endpoint. The old Worker and its data in the old account stay untouched until
the new one is proven.
