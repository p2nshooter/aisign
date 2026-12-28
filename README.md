# aisign

Repository for aisign.my.id (Master AXTO Final Gabungan v2, Phase 1.5). It uses its own Cloudflare account and its own
secrets only (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_KEY`, `CLOUDFLARE_EMAIL`). Storage: R2 only.

| Path | What |
|---|---|
| `web/` | the Worker: admin sign-in with 2FA, portal, OAuth, and the one-way import used for the move (`web/src/impor.js`) |
| `.github/workflows/deploy.yml` | tests, daily rebuild of the public journal from the museum's public catalogue, deploy, smoke test |
| `web/src/linkedin.js`, `web/src/linkedin-pustaka.js` | LinkedIn otomatis: satu posting per hari untuk axto.dev dan satu untuk xaa.es (cron 10 menit), dipindah dari guardian-ai pada 28 Des 2026; bawaan mati sampai pemilik menyalakannya di portal |
| `promosi/linkedin/` | kartu gambar posting (dibuat saat deploy ke `web/public/promosi/linkedin/`) |
| `.github/workflows/audit.yml` | read-only audit of this repository's Cloudflare account |

Moved from the axto repository (`aisign/web`) as it was; the only changes are the storage bucket (`aisign-data` in this
account), the domain routes and the import endpoint. The old Worker and its data in the old account stay untouched until
the new one is proven.
