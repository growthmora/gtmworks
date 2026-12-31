import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { tokenClaims } from '../lib/session-token.mjs';

// #3672, ADR 0069: a page's sign-in check reads who the session's token names before it asks the database whether the
// session is live; a token that could never pass is refused here, with no read sent. The signature is the database's
// API's to check (the app holds no JWT secret, #446), so these tokens carry none that is valid.
const issuer = 'https://gtm.example/auth/v1', now = Date.UTC(2026, 11, 17, 12);
const person = '20000000-0000-0000-0000-0000000000bb', session = '30000000-0000-0000-0000-0000000000cc';
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = (claims = {}) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: person, session_id: session, aud: 'authenticated', role: 'authenticated', iss: issuer, exp: now / 1000 + 600, email: 'mona@example.com', ...claims })}.signature`;
const read = (value, at = now) => tokenClaims(value, { issuer, now: at });

test('a signed-in person\'s token names its person, session and email (#3672)', () => {
  assert.deepEqual(read(token()), { sub: person, session_id: session, email: 'mona@example.com' });
  assert.deepEqual(read(token({ email: undefined })), { sub: person, session_id: session });
});

test('a token past its expiry, or at it, is refused (#3672)', () => {
  assert.equal(read(token({ exp: now / 1000 - 1 })), null);
  assert.equal(read(token({ exp: now / 1000 })), null);
  assert.equal(read(token({ exp: undefined })), null);
  assert.equal(read(token({ exp: String(now / 1000 + 600) })), null);
});

test('a token for another audience or role, or from another issuer, is refused (#3672)', () => {
  assert.equal(read(token({ aud: 'anon' })), null);
  assert.equal(read(token({ aud: ['authenticated'] })), null);
  assert.equal(read(token({ role: 'service_role' })), null);
  assert.equal(read(token({ role: 'anon' })), null);
  assert.equal(read(token({ iss: 'https://elsewhere.example/auth/v1' })), null);
  assert.equal(read(token({ iss: undefined })), null);
});

test('a token naming no person or no session, or not a token, is refused (#3672)', () => {
  assert.equal(read(token({ sub: 'mona' })), null);
  assert.equal(read(token({ session_id: undefined })), null);
  assert.equal(read(token({ session_id: '' })), null);
  for (const value of [undefined, null, '', 'a.b', `${b64({})}.${b64({})}.`, 'x.not-json.y', 42]) assert.equal(read(value), null, String(value));
});

// The page's check itself (lib/supabase signedInUserWith), run with only the database replaced.
function checkOf(answer) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync('lib/supabase.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ESNext } });
  class ReadFailed extends Error {}
  const imports = { react: { cache: read => read }, './session-token.mjs': { tokenClaims: () => ({ sub: person }) }, './read-failed': { mustRead: () => { throw new ReadFailed(); } } };
  runInNewContext(outputText, { exports, require: name => imports[name] ?? {} });
  const db = { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) }, rpc: async () => answer };
  return { asked: () => exports.signedInUserWith(db), ReadFailed };
}

test('a database that did not answer the check is a read that failed, never a person signed out; a refusal and no one are signed out', async () => {
  for (const status of [0, 408, 429, 500, 503, 504]) {
    const { asked, ReadFailed } = checkOf({ data: null, error: { code: '', message: 'no answer' }, status });
    await assert.rejects(asked(), ReadFailed, `status ${status}`);
  }
  for (const answer of [{ data: null, error: null, status: 200 }, { data: null, error: { code: 'PGRST303' }, status: 401 }, { data: null, error: { code: '42501' }, status: 403 }, { data: { id: 'another' }, error: null, status: 200 }])
    assert.equal(JSON.stringify(await checkOf(answer).asked()), '{"data":{"user":null}}');
});
