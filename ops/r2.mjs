/** R2 bucket aisign-data lewat REST API Cloudflare, dengan bentuk yang sama seperti binding STORE di Worker. */
const E = process.env;
const dasar = `https://api.cloudflare.com/client/v4/accounts/${E.CLOUDFLARE_ACCOUNT_ID}/r2/buckets/aisign-data/objects`;
const H = { 'X-Auth-Email': E.CLOUDFLARE_EMAIL ?? '', 'X-Auth-Key': E.CLOUDFLARE_API_KEY ?? '' };
const jalur = (k) => k.split('/').map(encodeURIComponent).join('/');
async function minta(url, o = {}) {
  for (let i = 0; ; i += 1) {
    const r = await fetch(url, { ...o, headers: { ...H, ...o.headers }, signal: AbortSignal.timeout(60_000) }).catch((e) => e);
    if (r instanceof Response && r.status !== 429 && r.status < 500) return r;
    if (i >= 3) throw new Error(`R2 ${o.method ?? 'GET'}: ${r instanceof Response ? r.status : r.message}`);
    await new Promise((s) => setTimeout(s, 1500 * 2 ** i));
  }
}
export const STORE = {
  async get(key) {
    const r = await minta(`${dasar}/${jalur(key)}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`R2 get ${r.status}`);
    const t = await r.text();
    return { etag: r.headers.get('etag') ?? '', text: async () => t, json: async () => JSON.parse(t) };
  },
  async put(key, isi, o = {}) {
    // REST API tidak mengenal If-None-Match: keberadaannya diperiksa dulu (kunci uji selalu unik)
    if (o.onlyIf?.etagDoesNotMatch === '*' && (await STORE.get(key))) return null;
    const r = await minta(`${dasar}/${jalur(key)}`, { method: 'PUT', headers: { 'content-type': o.httpMetadata?.contentType ?? 'application/json' }, body: isi });
    if (!r.ok) throw new Error(`R2 put ${r.status}`);
    return {};
  },
  async delete(key) { for (const k of [].concat(key)) await minta(`${dasar}/${jalur(k)}`, { method: 'DELETE' }); },
  async list({ prefix = '', cursor, startAfter, limit = 1000 } = {}) {
    const q = new URLSearchParams({ prefix, per_page: String(Math.min(limit, 1000)), ...(cursor ? { cursor } : {}), ...(startAfter ? { start_after: startAfter } : {}) });
    const r = await minta(`${dasar}?${q}`);
    const j = await r.json();
    if (!j.success) throw new Error(`R2 list ${r.status}`);
    return { objects: (j.result ?? []).map((x) => ({ key: x.key })), truncated: Boolean(j.result_info?.is_truncated), cursor: j.result_info?.cursor };
  },
};
