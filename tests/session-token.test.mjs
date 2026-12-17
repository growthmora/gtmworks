import { test } from 'node:test';
import assert from 'node:assert/strict';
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
