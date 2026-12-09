import { createHash, createHmac, randomBytes } from 'node:crypto';
import pg from 'pg';

// #2140 (ADR 0051): how one Member's Outside assistant grant is listed and ended on the pinned Supabase Auth
// (gotrue v2.197.0). Run by run.sh, which starts the throwaway Auth and gives these three values; each line below is an
// answer the note keeps, compared with the answer the note records. Nothing here depends on a machine or a moment, so
// two runs print the same lines.
const { GOTRUE_URL: base, DATABASE_URL: database, JWT_SECRET: secret } = process.env;
if (!base || !database || !secret) throw new Error('run through run.sh: GOTRUE_URL, DATABASE_URL and JWT_SECRET are set there');
const redirect = 'http://127.0.0.1:9/oauth/callback';

/** A JWT the auth server signs with the same secret; service_role is its admin role (GOTRUE_JWT_ADMIN_ROLES). */
function jwt(payload) {
 const part = (/** @type {object} */ value) => Buffer.from(JSON.stringify(value)).toString('base64url');
 const head = part({ alg: 'HS256', typ: 'JWT' }), body = part({ iss: 'supabase', aud: 'authenticated', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, ...payload });
 return `${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`;
}
const service = jwt({ role: 'service_role' });

/** @param {string} path @param {RequestInit} [init] */
const call = (path, init) => fetch(`${base}${path}`, init);

/** @param {string} path @param {Record<string,string>} form */
const form = (path, body, headers = {}) => call(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(body) });

/** @param {string} path @param {unknown} body @param {Record<string,string>} headers */
const json = (path, body, headers = {}) => call(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

/** One person created through the admin API, then signed in as the browser does. */
async function member(email) {
 const created = await json('/admin/users', { email, password: 'probe-password', email_confirm: true }, { authorization: `Bearer ${service}` });
 if (created.status !== 200) throw new Error(`admin user ${email}: ${created.status}`);
 const signed = await json('/token?grant_type=password', { email, password: 'probe-password' });
 const tokens = await signed.json();
 if (signed.status !== 200) throw new Error(`password sign-in ${email}: ${signed.status} ${JSON.stringify(tokens)}`);
 return { email, token: tokens.access_token };
}

/** A client registered as an MCP client registers itself. */
async function client(name) {
 const registered = await json('/oauth/clients/register', { client_name: name, redirect_uris: [redirect], token_endpoint_auth_method: 'none' });
 const body = await registered.json();
 if (registered.status !== 201) throw new Error(`register ${name}: ${registered.status} ${JSON.stringify(body)}`);
 return body.client_id;
}

/** The browser leg up to the approved code: authorize, the consent screen's details, Approve. It is not exchanged. */
async function authorizeCode(person, clientId) {
 const verifier = randomBytes(32).toString('base64url');
 const challenge = createHash('sha256').update(verifier).digest('base64url');
 const authorize = `/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', scope: 'email' })}`;
 const sent = await call(authorize, { headers: { authorization: `Bearer ${person.token}` }, redirect: 'manual' });
 const authorization = decodeURIComponent(/authorization_id=([^&\s]+)/.exec(sent.headers.get('location') || '')?.[1] || '');
 if (!authorization) throw new Error(`authorize: ${sent.status} ${sent.headers.get('location')}`);
 const details = await call(`/oauth/authorizations/${authorization}`, { headers: { authorization: `Bearer ${person.token}` } });
 const detailsBody = await details.json();
 // An existing consent that covers the scopes approves here, and the consent screen is skipped.
 const auto = Boolean(detailsBody.redirect_url);
 const consentBody = auto ? detailsBody : await (await json(`/oauth/authorizations/${authorization}/consent`, { action: 'approve' }, { authorization: `Bearer ${person.token}` })).json();
 const redirectURL = consentBody.redirect_url;
 const code = /[?&]code=([^&\s]+)/.exec(redirectURL || '')?.[1];
 if (!code) throw new Error(`consent: ${redirectURL} ${JSON.stringify(consentBody)}`);
 return { code, verifier, auto };
}

/** The token endpoint's answer for one approved code. */
async function exchangeCode(clientId, verifier, code) {
 const response = await form('/oauth/token', { grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: redirect, code_verifier: verifier });
 return { status: response.status, body: await response.json() };
}

/** The whole browser leg, through the token exchange: the grant and its session. */
async function approve(person, clientId) {
 const code = await authorizeCode(person, clientId);
 const exchanged = await exchangeCode(clientId, code.verifier, code.code);
 if (exchanged.status !== 200) throw new Error(`token: ${exchanged.status} ${JSON.stringify(exchanged.body)}`);
 return { token: exchanged.body.access_token, refresh: exchanged.body.refresh_token, auto: code.auto };
}

const db = new pg.Client({ connectionString: database });
await db.connect();
/** @param {string} sql @param {unknown[]} values */
const rows = async (sql, values = []) => (await db.query(sql, values)).rows;
const count = async (sql, values = []) => Number((await rows(sql, values))[0].count);
/** Print one answer and hold it to the note's; a different answer makes the rerun fail. */
const say = (/** @type {string} */ name, /** @type {unknown} */ value, /** @type {unknown} */ expected = true) => {
 console.log(`${name}: ${value}`);
 if (value !== expected) {
  console.error(`probe answer differs: ${name}: expected ${expected}, got ${value}`);
  process.exitCode = 1;
 }
};

try {
 const ana = await member('ana@example.test');
 const bob = await member('bob@example.test');
 const claude = await client('Claude');
 const first = await approve(ana, claude);
 const second = await approve(ana, claude);
 const bobs = await approve(bob, claude);
 say('1 a Member\'s grant is one active auth.oauth_consents row', await count('select count(*) from auth.oauth_consents where user_id=(select id from auth.users where email=$1) and client_id=$2 and revoked_at is null', [ana.email, claude]) === 1);
 say('2 approving a second time reuses that grant, and the consent is not asked again', second.auto && await count('select count(*) from auth.oauth_consents where user_id=(select id from auth.users where email=$1) and client_id=$2', [ana.email, claude]) === 1);
 say('3 its auth.sessions row carries the client its OAuth token was issued for', await count('select count(*) from auth.sessions where user_id=(select id from auth.users where email=$1) and oauth_client_id=$2', [ana.email, claude]) >= 1);
 const active = await call('/user', { headers: { authorization: `Bearer ${first.token}` } });
 say('4 the Member\'s token acts before the grant ends', active.status, 200);
 say('5 both Members list the client in /user/oauth/grants', (await call('/user/oauth/grants', { headers: { authorization: `Bearer ${ana.token}` } })).status === 200 && (await (await call('/user/oauth/grants', { headers: { authorization: `Bearer ${bob.token}` } })).json()).length === 1);

 // Ending one Member's grant through the service role, on the grant's row and its sessions, as the app's security-definer
 // function does: mark the consent revoked, and delete the sessions the client was issued.
 const ended = await rows(`with consent as (
   update auth.oauth_consents set revoked_at=now() where user_id=(select id from auth.users where email=$1) and client_id=$2 and revoked_at is null returning 1
  ), sessions as (
   delete from auth.sessions where user_id=(select id from auth.users where email=$1) and oauth_client_id=$2 returning 1
  ) select (select count(*) from consent)::int as consents, (select count(*) from sessions)::int as sessions`, [ana.email, claude]);
 say('6 ending the grant marked the consent and deleted its sessions', ended[0].consents === 1 && ended[0].sessions >= 1);
 const refused = await call('/user', { headers: { authorization: `Bearer ${first.token}` } });
 const refusedBody = await refused.json();
 say('7 the ended grant\'s token is refused with the session error, not the token\'s expiry', `${refused.status} ${refusedBody.error_code}`, '403 session_not_found');
 const refreshed = await form('/oauth/token', { grant_type: 'refresh_token', refresh_token: first.refresh, client_id: claude });
 say('8 its refresh token is refused too', `${refreshed.status} ${(await refreshed.json()).error_code}`, '400 refresh_token_not_found');
 const again = await approve(ana, claude);
 say('9 the next sign-in asks the consent screen again, and a new grant works', !again.auto && (await call('/user', { headers: { authorization: `Bearer ${again.token}` } })).status === 200);
 say('10 the other Member\'s grant for the same client stands', await count('select count(*) from auth.oauth_consents where user_id=(select id from auth.users where email=$1) and client_id=$2 and revoked_at is null', [bob.email, claude]) === 1 && await count('select count(*) from auth.sessions where user_id=(select id from auth.users where email=$1) and oauth_client_id=$2', [bob.email, claude]) >= 1);

 // Removing the client instead: the admin API's delete, and what it leaves of one Member's grant and session.
 const deleted = await call(`/admin/oauth/clients/${claude}`, { method: 'DELETE', headers: { authorization: `Bearer ${service}` } });
 say('11 deleting the client through the admin API answers', deleted.status, 204);
 say('12 its grant row is not revoked, and its session is not deleted', await count('select count(*) from auth.oauth_consents where user_id=(select id from auth.users where email=$1) and client_id=$2 and revoked_at is null', [bob.email, claude]) === 1 && await count('select count(*) from auth.sessions where user_id=(select id from auth.users where email=$1) and oauth_client_id=$2', [bob.email, claude]) >= 1);
 const bobActs = await call('/user', { headers: { authorization: `Bearer ${bobs.token}` } });
 say('13 the Member\'s existing token still acts after the client is deleted', bobActs.status, 200);
 say('14 and /user/oauth/grants hides the deleted client, so a person can no longer revoke it there', (await call('/user/oauth/grants', { headers: { authorization: `Bearer ${bob.token}` } })).status === 200 && (await (await call('/user/oauth/grants', { headers: { authorization: `Bearer ${bob.token}` } })).json()).length === 0);
 say('15 the service_role Postgres role has no rights on auth, so it cannot write the grant or its sessions', (await rows("select has_schema_privilege('service_role','auth','usage') and has_table_privilege('service_role','auth.oauth_consents','update') and has_table_privilege('service_role','auth.sessions','delete') as ok"))[0].ok, false);

 // An approved code that was never exchanged: the pinned Auth still exchanges it after the consent and sessions are
 // ended, so the app's revoke deletes it too, and leaves a pending authorization alone.
 const codeClient = await client('Probe Code');
 await approve(ana, codeClient);
 const early = await authorizeCode(ana, codeClient);
 await rows(`with consent as (
   update auth.oauth_consents set revoked_at=now() where user_id=(select id from auth.users where email=$1) and client_id=$2 and revoked_at is null returning 1
  ), sessions as (
   delete from auth.sessions where user_id=(select id from auth.users where email=$1) and oauth_client_id=$2 returning 1
  ) select 1`, [ana.email, codeClient]);
 const earlyExchange = await exchangeCode(codeClient, early.verifier, early.code);
 say('16 an approved, unexchanged code still exchanges after the consent and sessions ended', earlyExchange.status === 200 && Boolean(earlyExchange.body.access_token));
 await approve(ana, codeClient);
 const kept = await authorizeCode(ana, codeClient);
 const endedAll = await rows(`with consent as (
   update auth.oauth_consents set revoked_at=now() where user_id=(select id from auth.users where email=$1) and client_id=$2 and revoked_at is null returning 1
  ), sessions as (
   delete from auth.sessions where user_id=(select id from auth.users where email=$1) and oauth_client_id=$2 returning 1
  ), authorizations as (
   delete from auth.oauth_authorizations where user_id=(select id from auth.users where email=$1) and client_id=$2 and status='approved' and authorization_code is not null returning 1
  ) select (select count(*) from authorizations)::int as authorizations`, [ana.email, codeClient]);
 const keptExchange = await exchangeCode(codeClient, kept.verifier, kept.code);
 say('17 the app\'s revoke also deletes the approved, unexchanged code', endedAll[0].authorizations === 1);
 say('18 that code is now refused', `${keptExchange.status} ${keptExchange.body.error}`, '400 invalid_grant');
} finally {
 await db.end();
}
