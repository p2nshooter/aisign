# aisign

Repository for aisign.my.id (Master AXTO Final Gabungan v2, Phase 1.5). It uses its own Cloudflare account and its own
secrets only (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_KEY`, `CLOUDFLARE_EMAIL`). Storage: R2 only.

| Path | What |
|---|---|
| `web/` | the Worker: admin sign-in with 2FA, portal, OAuth, and the one-way import used for the move (`web/src/impor.js`) |
| `.github/workflows/deploy.yml` | tests, daily rebuild of the public journal from the museum's public catalogue, deploy, smoke test |
| `web/src/bisnis.js` | pusat autopost: setiap bisnis di github.com/p2nshooter dengan kanal media sosialnya dan jatah posting per platform (pemilik, 28 Des 2026) |
| `web/src/pusat.js` | penjadwal per bisnis (cron 10 menit): pengaturan, konten dan riwayat tiap bisnis terpisah di R2 `aisign/bisnis/<id>/`; semua mati sampai dinyalakan di portal |
| `web/src/linkedin.js` | adaptor LinkedIn (dari guardian-ai) |
| `web/src/threads.js`, `web/src/pinterest.js` | adaptor Threads dan Pinterest (dari mesin sosial lama di repo axto): kunci aplikasi diisi di portal dan disimpan di R2 privat, token diperbarui sendiri; adaptor X, Telegram dan YouTube belum dipindah |
| `web/src/instagram.js`, `web/src/facebook.js`, `web/src/meta.js` | adaptor Instagram (wajib bergambar, 50 posting API per 24 jam) dan Halaman Facebook. Kunci Meta dibaca dari secret GitHub Actions yang dipasang workflow deploy sebagai secret Worker: `THREADS_APP_ID`, `THREADS_APP_SECRET`, `INSTAGRAM_ACCESS_TOKEN`, `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `INSTAGRAM_USER_ID` (boleh kosong), `FACEBOOK_PAGE_ACCESS_TOKEN`, `FACEBOOK_PAGE_ID`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`. Setelah mengisi secret, jalankan ulang workflow Deploy. |
| `.github/workflows/audit.yml` | read-only audit of this repository's Cloudflare account |

Moved from the axto repository (`aisign/web`) as it was; the only changes are the storage bucket (`aisign-data` in this
account), the domain routes and the import endpoint. The old Worker and its data in the old account stay untouched until
the new one is proven.
