import { test, expect, freshSeed, laneRunAsync as query } from './fresh-seed';
import { createHmac } from 'node:crypto';
import { appOrigin } from './lane.mjs';
import { signIn } from './sign-in';
import { seededPassword } from './sign-in';

// #3672, ADR 0069: a page checks who is signed in with the database, not the auth server. The app reads who the session's
// token names and asks public.session_person() with it, beside its first reads; the database's API refuses a token not
// signed with the install's secret or past its expiry, and the function refuses a session a sign-out ended, a closed
// account and another audience's token. Each is proved here against the real stack: a page asked with the session's
// cookie is drawn, or sent to sign in. A Member taken off a board loses it on their next read, and one taken off the
// Company loses its page and its page reads (public.company_page_reads, which reads as them): access stays row-level.
const home = '/c/rs-learning/home', addon = '/c/rs-learning/plan/addon';
const people = { manager: '20000000-0000-0000-0000-000000000002', viewer: '20000000-0000-0000-0000-000000000004' };
// The local stack's JWT secret (supabase status, scripts/proxy-stack.sh): the spec signs tokens with it to change one
// claim at a time. The app never holds it (#446).
const secret = 'super-secret-jwt-token-with-at-least-32-characters-long';
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
type Session = { access_token: string, refresh_token: string, expires_at: number, [key: string]: unknown };

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => { freshSeed(testInfo); });

/** A fresh session for one seeded person, signed in through Auth as the sign-in page does. */
async function sessionOf(email: string): Promise<Session> {
 const config = await (await fetch(`${appOrigin}/api/config`)).json();
 const answer = await fetch(`${config.url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: config.anonKey, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: seededPassword }) });
 expect(answer.status, email).toBe(200);
 return await answer.json();
}
const claimsOf = (token: string) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
/** The token with `change` laid over its claims, signed again with the stack's secret. */
const resigned = (token: string, change: Record<string, unknown>) => {
 const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...claimsOf(token), ...change })}`;
 return `${head}.${createHmac('sha256', secret).update(head).digest('base64url')}`;
};
/** A Company page asked with this session in its cookie: where it was answered from, and whether it drew the Member's page. */
async function pageWith(session: Session, access = session.access_token) {
 const value = `base64-${b64({ ...session, access_token: access })}`;
 const chunks = value.match(/.{1,3000}/g) ?? [];
 const cookie = chunks.map((chunk, index) => `sb-gtmworks-auth-token${chunks.length === 1 ? '' : `.${index}`}=${chunk}`).join('; ');
 const answer = await fetch(`${appOrigin}${home}`, { headers: { cookie }, redirect: 'manual' });
 const text = await answer.text();
 return { status: answer.status, signIn: /\/sign-in/.test(answer.headers.get('location') ?? ''), drawn: answer.status === 200 && text.includes('sb-nav') };
}
/** The database's own answer for this token, asked as a page asks it: whose live session it is, null for no one. */
async function live(token: string) {
 const config = await (await fetch(`${appOrigin}/api/config`)).json();
 const answer = await fetch(`${config.url}/rest/v1/rpc/session_person`, { method: 'POST', headers: { apikey: config.anonKey, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}' });
 return { status: answer.status, person: answer.status === 200 ? await answer.json() : undefined };
}

test('a page is drawn for a live session and refused for a token with a bad signature (#3672)', async () => {
 const session = await sessionOf('manager@example.com');
 expect(await pageWith(session)).toMatchObject({ status: 200, drawn: true });
 expect(await live(session.access_token)).toEqual({ status: 200, person: { id: people.manager, email: 'manager@example.com' } });
 // The same claims signed again with the stack's secret pass, so the secret here is the stack's.
 expect(await pageWith(session, resigned(session.access_token, {}))).toMatchObject({ status: 200, drawn: true });
 const [head, body] = session.access_token.split('.');
 const forged = `${head}.${body}.${createHmac('sha256', 'not-the-install-secret-0123456789abcdef').update(`${head}.${body}`).digest('base64url')}`;
 expect(await pageWith(session, forged)).toMatchObject({ drawn: false, signIn: true });
 expect((await live(forged)).status).toBe(401);
});

test('a page refuses a signed token past its expiry and one for another audience (#3672)', async () => {
 const session = await sessionOf('manager@example.com');
 const expired = resigned(session.access_token, { exp: Math.floor(Date.now() / 1000) - 60 });
 expect(await pageWith(session, expired)).toMatchObject({ drawn: false, signIn: true });
 expect((await live(expired)).status).toBe(401);
 const elsewhere = resigned(session.access_token, { aud: 'another-audience' });
 expect(await pageWith(session, elsewhere)).toMatchObject({ drawn: false, signIn: true });
 // The database refuses it too, not only the app's first look at the token.
 expect(await live(elsewhere)).toEqual({ status: 200, person: null });
});

test('a session ended by a sign-out everywhere is refused on the next page, its token not yet expired (#3672)', async () => {
 const kept = await sessionOf('manager@example.com'), other = await sessionOf('manager@example.com');
 expect(await pageWith(kept)).toMatchObject({ status: 200, drawn: true });
 const config = await (await fetch(`${appOrigin}/api/config`)).json();
 const out = await fetch(`${config.url}/auth/v1/logout?scope=global`, { method: 'POST', headers: { apikey: config.anonKey, authorization: `Bearer ${other.access_token}` } });
 expect(out.status).toBe(204);
 expect(claimsOf(kept.access_token).exp * 1000).toBeGreaterThan(Date.now() + 60000);
 expect(await pageWith(kept)).toMatchObject({ drawn: false, signIn: true });
 expect(await live(kept.access_token)).toEqual({ status: 200, person: null });
 // Nor does the database's API read a row for it, though the token itself has most of its hour left (#3672).
 const read = await fetch(`${config.url}/rest/v1/members?select=role&limit=1`, { headers: { apikey: config.anonKey, authorization: `Bearer ${kept.access_token}` } });
 expect(read.status).toBe(401);
 expect((await read.json()).message).toBe('sessionEnded');
});

test('a closed account is refused on the next page, its session still open (#3672)', async () => {
 const session = await sessionOf('viewer@example.com');
 expect(await pageWith(session)).toMatchObject({ status: 200, drawn: true });
 await query(`update auth.users set banned_until=now()+interval '1 day' where id='${people.viewer}'`);
 try {
  expect(await pageWith(session)).toMatchObject({ drawn: false, signIn: true });
  expect(await live(session.access_token)).toEqual({ status: 200, person: null });
 } finally { await query(`update auth.users set banned_until=null where id='${people.viewer}'`); }
 expect(await pageWith(session)).toMatchObject({ status: 200, drawn: true });
});

test('a Member taken off a private board loses it on their next read (#3672)', async ({ browser }) => {
 const admin = await browser.newContext(), member = await browser.newContext();
 try {
  const adminPage = await admin.newPage(), memberPage = await member.newPage();
  await signIn(adminPage, 'reviewer@example.com', home);
  await signIn(memberPage, 'manager@example.com', home);
  const call = async (on: typeof adminPage, method: string, path: string, data?: unknown) => {
   const answer = await on.request.fetch(`${addon}/api/${path}`, { method, ...(data === undefined ? {} : { data }) });
   return { status: answer.status(), body: answer.ok() ? await answer.json().catch(() => null) : null };
  };
  const made = await call(adminPage, 'POST', 'boards', { name: 'Sign-in check', visibility: 'private' });
  expect(made.status).toBe(201);
  const board = made.body.id as string;
  expect((await call(adminPage, 'POST', `boards/${board}/members`, { person: people.manager, role: 'member' })).status).toBeLessThan(300);
  expect((await call(memberPage, 'GET', `boards/${board}`)).status).toBe(200);
  expect((await call(adminPage, 'DELETE', `boards/${board}/members/${people.manager}`)).status).toBeLessThan(300);
  expect((await call(memberPage, 'GET', `boards/${board}`)).status).toBe(404);
 } finally { await admin.close(); await member.close(); }
});

/** The Company's page reads as a page asks them with this token (public.company_page_reads): null for no Member's. */
async function pageReads(token: string) {
 const config = await (await fetch(`${appOrigin}/api/config`)).json();
 const answer = await fetch(`${config.url}/rest/v1/rpc/company_page_reads`, { method: 'POST', headers: { apikey: config.anonKey, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ s: 'rs-learning' }) });
 expect(answer.status).toBe(200);
 return await answer.json() as { company: string, person: string, members: { person_id: string }[] } | null;
}

test('a Member taken off the Company loses its page and its page reads on their next read (#3672)', async () => {
 const session = await sessionOf('viewer@example.com'), manager = await sessionOf('manager@example.com');
 expect(await pageWith(session)).toMatchObject({ status: 200, drawn: true });
 // The page reads run as the reader: theirs, for them, with every Member of the Company.
 expect(await pageReads(session.access_token)).toMatchObject({ person: people.viewer, members: expect.arrayContaining([expect.objectContaining({ person_id: people.viewer })]) });
 await query(`update public.members set removed_at=now() where person_id='${people.viewer}' and company_id=(select id from public.companies where slug='rs-learning')`);
 try {
  expect(await pageWith(session)).toMatchObject({ drawn: false });
  expect(await pageReads(session.access_token)).toBeNull();
  // The Members left read them without the one taken off.
  expect((await pageReads(manager.access_token))?.members.map(member => member.person_id)).not.toContain(people.viewer);
 } finally { await query(`update public.members set removed_at=null where person_id='${people.viewer}' and company_id=(select id from public.companies where slug='rs-learning')`); }
 expect(await pageWith(session)).toMatchObject({ status: 200, drawn: true });
});
