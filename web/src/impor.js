/**
 * One-way data import for the move of aisign.my.id to its own Cloudflare account (Master AXTO v2, Phase 1.5).
 *
 * The old data lives in the old account's R2. A workflow of the public repository p2nshooter/axto reads it with that
 * repository's own secrets and POSTs it here over HTTPS. No secret is shared between the two repositories: the sender
 * proves who it is with a GitHub Actions OIDC token (signed by GitHub), which this Worker checks against GitHub's public
 * keys — issuer, audience, repository and expiry. Only keys under the prefixes below are accepted, and an object that
 * already exists here is never overwritten, so a repeated import cannot replace newer data.
 */
const ISSUER = 'https://token.actions.githubusercontent.com';
export const AUDIENCE = 'https://aisign.my.id/api/impor';
export const SENDER_REPO = 'p2nshooter/axto';
export const PREFIXES = ['aisign/', 'private/aisign-2fa.json', 'private/oauth/', 'private/social-credentials.json'];
const MAX_OBJECTS = 2000;

const b64uBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const b64uJson = (s) => JSON.parse(new TextDecoder().decode(b64uBytes(s)));

export const allowedKey = (k) => typeof k === 'string' && k.length < 300 && !k.includes('..') && PREFIXES.some((p) => (p.endsWith('/') ? k.startsWith(p) : k === p));

/** Verifies a GitHub Actions OIDC token; returns its claims or throws. */
export async function verifyOidc(token, fetchImpl = fetch, now = Date.now()) {
  const [h, p, sig] = String(token ?? '').split('.');
  if (!h || !p || !sig) throw new Error('token');
  const head = b64uJson(h);
  const claims = b64uJson(p);
  if (head.alg !== 'RS256' || !head.kid) throw new Error('alg');
  if (claims.iss !== ISSUER) throw new Error('iss');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(AUDIENCE)) throw new Error('aud');
  if (claims.repository !== SENDER_REPO) throw new Error('repository');
  if (!(claims.exp * 1000 > now) || !(claims.iat * 1000 <= now + 60_000)) throw new Error('exp');
  const conf = await (await fetchImpl(`${ISSUER}/.well-known/jwks`)).json();
  const jwk = (conf.keys ?? []).find((k) => k.kid === head.kid);
  if (!jwk) throw new Error('kid');
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64uBytes(sig), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new Error('sig');
  return claims;
}

/** POST /api/impor — body { objects: [{ key, b64, type }] }. Answers counts only, never content. */
export async function impor(request, env, fetchImpl = fetch) {
  const auth = request.headers.get('authorization') ?? '';
  let claims;
  try { claims = await verifyOidc(auth.replace(/^Bearer\s+/i, ''), fetchImpl); } catch (e) { return { status: 401, body: { error: 'auth', reason: e.message } }; }
  const b = await request.json().catch(() => null);
  const list = Array.isArray(b?.objects) ? b.objects : null;
  if (!list || list.length > MAX_OBJECTS) return { status: 400, body: { error: 'objects' } };
  let written = 0, kept = 0, refused = 0;
  for (const o of list) {
    if (!allowedKey(o?.key) || typeof o.b64 !== 'string') { refused += 1; continue; }
    if (await env.STORE.head(o.key)) { kept += 1; continue; }
    const bytes = b64uBytes(o.b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    await env.STORE.put(o.key, bytes, { httpMetadata: { contentType: typeof o.type === 'string' ? o.type : 'application/json' } }).catch(() => null);
    written += 1;
  }
  console.log(`impor from ${claims.repository}@${claims.ref}: written ${written}, kept ${kept}, refused ${refused}`);
  return { status: 200, body: { ok: true, written, kept, refused } };
}
