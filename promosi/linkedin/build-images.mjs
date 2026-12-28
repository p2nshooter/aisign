// Gambar kartu 1200×627 untuk pustaka posting LinkedIn (web/src/linkedin-pustaka.js), ditulis ke
// web/public/promosi/linkedin/<merek>/<id>.jpg — Worker aisign membacanya saat mengunggah gambar ke LinkedIn.
// Desain sama dengan templates.mjs (dari guardian-ai/docs/linkedin). Jalankan sekali setiap pustaka berubah:
//   node promosi/linkedin/build-images.mjs   (butuh Playwright + Chromium)
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { card } from "./templates.mjs";
import { LIBRARY, BRAND_SITES } from "../../web/src/linkedin-pustaka.js";

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")); } catch { ({ chromium } = require("/opt/node-tools/node_modules/playwright")); }

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "../../web/public/promosi/linkedin");

const browser = await chromium.launch();
const page = await (await browser.newContext({ deviceScaleFactor: 1 })).newPage();
await page.setViewportSize({ width: 1200, height: 627 });
const keep = new Set();
let bytes = 0;
for (const p of LIBRARY) {
  const dir = join(OUT, p.brand);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${p.id}.jpg`);
  const cta = `${BRAND_SITES[p.brand].replace(/^https:\/\//, "")}${p.path === "/" ? "" : p.path}`;
  await page.setContent(card(p.brand, { ...p.image, cta, large: true, mark: !p.image.big, titleSize: p.image.title.replace(/<[^>]+>/g, "").length > 40 ? 50 : 58 }), { waitUntil: "load" });
  await page.waitForTimeout(80);
  await page.screenshot({ path: file, type: "jpeg", quality: 86, clip: { x: 0, y: 0, width: 1200, height: 627 } });
  keep.add(file);
  bytes += statSync(file).size;
}
await browser.close();
for (const b of readdirSync(OUT)) for (const f of readdirSync(join(OUT, b))) if (!keep.has(join(OUT, b, f))) rmSync(join(OUT, b, f));
console.log(`${keep.size} gambar, ${(bytes / 1048576).toFixed(1)} MB → ${OUT}`);
