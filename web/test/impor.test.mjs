import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedKey, verifyOidc, impor, AUDIENCE, SENDER_REPO } from '../src/impor.js';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
async function signer() {
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1' };
  const fetchImpl = async () => ({ json: async () => ({ keys: [jwk] }) });
  const token = async (claims) => {
    const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1' }));
    const p = b64u(JSON.stringify(claims));
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(`${h}.${p}`));
    return `${h}.${p}.${b64u(sig)}`;
  };
  return { fetchImpl, token };
}
const now = Math.floor(Date.now() / 1000);
const good = { iss: 'https://token.actions.githubusercontent.com', aud: AUDIENCE, repository: SENDER_REPO, ref: 'refs/heads/x', iat: now, exp: now + 300 };

test('only the aisign prefixes are importable', () => {
  assert.ok(allowedKey('aisign/riwayat/x/2026-12-01.json'));
  assert.ok(allowedKey('private/aisign-2fa.json'));
  assert.ok(allowedKey('private/oauth/threads.json'));
  assert.ok(!allowedKey('private/admin-key.txt'));
  assert.ok(!allowedKey('aisign/../private/x'));
  assert.ok(!allowedKey('works/a.json'));
});

test('OIDC: a valid token passes, wrong repository / audience / expiry / signature fail', async () => {
  const { fetchImpl, token } = await signer();
  assert.equal((await verifyOidc(await token(good), fetchImpl)).repository, SENDER_REPO);
  await assert.rejects(verifyOidc(await token({ ...good, repository: 'evil/axto' }), fetchImpl), /repository/);
  await assert.rejects(verifyOidc(await token({ ...good, aud: 'x' }), fetchImpl), /aud/);
  await assert.rejects(verifyOidc(await token({ ...good, exp: now - 10 }), fetchImpl), /exp/);
  const other = await signer();
  await assert.rejects(verifyOidc(await other.token(good), fetchImpl), /sig/);
});

test('import writes new objects, never overwrites, refuses foreign keys', async () => {
  const { fetchImpl, token } = await signer();
  const store = new Map([['aisign/cfg/jeda.json', 'old']]);
  const env = { STORE: { head: async (k) => (store.has(k) ? {} : null), put: async (k, v) => { store.set(k, Buffer.from(v).toString()); } } };
  const body = { objects: [
    { key: 'private/aisign-2fa.json', b64: Buffer.from('{"totp":"X"}').toString('base64') },
    { key: 'aisign/cfg/jeda.json', b64: Buffer.from('new').toString('base64') },
    { key: 'private/admin-key.txt', b64: Buffer.from('no').toString('base64') },
  ] };
  const req = new Request('https://aisign.my.id/api/impor', { method: 'POST', headers: { authorization: `Bearer ${await token(good)}` }, body: JSON.stringify(body) });
  const r = await impor(req, env, fetchImpl);
  assert.deepEqual(r.body, { ok: true, written: 1, kept: 1, refused: 1 });
  assert.equal(store.get('private/aisign-2fa.json'), '{"totp":"X"}');
  assert.equal(store.get('aisign/cfg/jeda.json'), 'old');
  const bad = new Request('https://aisign.my.id/api/impor', { method: 'POST', headers: { authorization: 'Bearer x.y.z' }, body: '{}' });
  assert.equal((await impor(bad, env, fetchImpl)).status, 401);
});
