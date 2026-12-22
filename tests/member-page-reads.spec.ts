import { test, expect } from './offline-browser';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// #3672: a Member's page is drawn within the pair handoff's blind limit when the candidate drawing it freezes, only if
// its whole render, on the candidate and again on A, fits beside the time to see the freeze. A Company page's reads were
// asked in four rounds, one after another: the proxy's sign-in check, the page's own beside the reader's Companies,
// their Role, then the sidebar's and the page's reads, which waited for the Role though they need only the Company; four of
// them were asked twice, and two more asked the database what the Role already said. Under the install's load each
// round is a wait on the database or the auth server (a sign-in check took 40 to 125 ms there, and 265 to 423 ms while a
// frozen candidate was retired) and each read a share of the web process's one thread, so the page took 600 ms and more
// on A after a frozen candidate held it. The sign-in is now the database's answer, asked beside the first reads (ADR 0069).
// The proxy still refreshes a session whose access has run out, where the browser's cookie can be written, and the
// page still refuses a session the database says is no one's: both are proved here too. What the database checks (the
// token's signature, a session ended elsewhere, a closed account) is proved against the real one in
// tests/page-sign-in-check.spec.ts.
// The app's own production build is served here against a stand-in for Supabase that holds every answer `hold` ms and
// notes when each read arrives: reads asked together arrive together, and a round that waits for another arrives `hold`
// later. The Company, the reader and their Role are the stand-in's; nothing is read from the lane.
const hold = 400;
const company = '10000000-0000-0000-0000-0000000000aa', person = '20000000-0000-0000-0000-0000000000bb', sessionId = '30000000-0000-0000-0000-0000000000cc';
type Read = { at: number, method: string, path: string, query: string, body: string, member: boolean };

const table: Record<string, unknown> = {
 companies: [{ id: company, slug: 'pair-reads', name: 'Pair reads', work_mode: 'team' }],
 people: { language: 'en', theme: 'device', name: 'Mona', photo: null },
 members: [{ person_id: person, role: 'contributor', people: { id: person, name: 'Mona', photo: null } }],
};
const functions: Record<string, unknown> = { can_manage_company: false, conversation_can_write: true, is_install_owner: false, sidebar_view_kept: null,
 // What Today draws (lab, public.today_read): a Company with no Brand, post or figure yet.
 today_read: { company, brand: { version: 0, kit: {} }, posts: { stamp: '0:0', posts: [] }, results: null } };
// The Company's page reads (public.company_page_reads), as the database answers them for the Member: the same rows the
// reads they fold would give. `pageReads` false answers them as failed, so each part is read on its own.
let pageReads = true;
const pageReadsAnswer = () => ({ company, person, members: table.members, install_owner: false, agents: [], looks: [], faces: [], conversations: [], seen: [], team_opened: [], addons_on: [], sidebar_view: null, waiting: [], done: [] });
// The stand-in's own address, which the app takes as the public one, names the issuer of its tokens.
let issuer = '';

let supabase: Server, app: ChildProcess, origin = '', asked: Read[] = [], from = 0, ended = false, answeredFor = person;
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const expires = Math.floor(Date.now() / 1000) + 3600;
/** A token as Auth signs one for the Member, its claims changed by `with`; the stand-in signs nothing. */
const tokenWith = (claims: Record<string, unknown>) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: person, session_id: sessionId, aud: 'authenticated', role: 'authenticated', iss: issuer, exp: expires, ...claims })}.stand-in`;
const session = (access: string, at: number) => `sb-gtmworks-auth-token=base64-${b64({ access_token: access, refresh_token: 'stand-in', token_type: 'bearer', expires_in: 3600, expires_at: at, user: { id: person } })}`;
const cookie = () => session(tokenWith({}), expires);
// A session whose access token has run out, and the one the auth server gives for its refresh token.
const lapsed = Math.floor(Date.now() / 1000) - 60;
const stale = () => session(tokenWith({ exp: lapsed }), lapsed);
const fresh = () => tokenWith({ fresh: true });
const portOf = (server: Server) => (server.address() as AddressInfo).port;

test.beforeAll(async () => {
 supabase = createServer((request, answer) => {
  let body = '';
  request.on('data', chunk => { body += chunk; });
  request.on('end', () => {
   const url = new URL(request.url ?? '/', 'http://stand-in');
   // A read with the Member's own token, not the server's key.
   const member = /^Bearer ey/.test(request.headers.authorization ?? '');
   asked.push({ at: performance.now() - from, method: request.method ?? '', path: url.pathname, query: url.search, body, member });
   setTimeout(() => {
    answer.setHeader('content-type', 'application/json');
    const user = { id: person, aud: 'authenticated', role: 'authenticated', email: 'mona@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
    if (url.pathname === '/auth/v1/token') return answer.end(JSON.stringify({ access_token: fresh(), refresh_token: 'stand-in-next', token_type: 'bearer', expires_in: 3600, expires_at: expires, user }));
    const name = url.pathname.replace(/^\/rest\/v1\//, '');
    // The database's answer whose live session the token names: no one for a session ended elsewhere, and whoever the
    // stand-in is told to name when the token it was sent was another's.
    if (name === 'rpc/session_person') return answer.end(JSON.stringify(ended ? null : { id: answeredFor, email: 'mona@example.com' }));
    if (name === 'rpc/company_page_reads') {
     if (!pageReads) { answer.statusCode = 500; return answer.end(JSON.stringify({ message: 'stand-in failure' })); }
     return answer.end(JSON.stringify(pageReadsAnswer()));
    }
    // Today's own read fails with the page's: the page draws without it, and the browser reads the posts again.
    if (name === 'rpc/today_read' && !pageReads) { answer.statusCode = 500; return answer.end(JSON.stringify({ message: 'stand-in failure' })); }
    if (name.startsWith('rpc/')) return answer.end(JSON.stringify(Object.hasOwn(functions, name.slice(4)) ? functions[name.slice(4)] : []));
    const rows = table[name] ?? [];
    const one = /vnd\.pgrst\.object/.test(request.headers.accept ?? '');
    answer.end(JSON.stringify(one ? (Array.isArray(rows) ? rows[0] ?? null : rows) : Array.isArray(rows) ? rows : [rows]));
   }, hold);
  });
 });
 await new Promise<void>(done => supabase.listen(0, '127.0.0.1', done));
 const free = createServer();
 await new Promise<void>(done => free.listen(0, '127.0.0.1', done));
 const port = portOf(free);
 await new Promise(done => free.close(done));
 origin = `http://127.0.0.1:${port}`;
 const address = `http://127.0.0.1:${portOf(supabase)}`;
 issuer = `${address}/auth/v1`;
 app = spawn('node', ['scripts/web-server.mjs'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PORT: String(port), NEXT_PUBLIC_SUPABASE_URL: address, SUPABASE_PUBLIC_URL: address,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'stand-in', SUPABASE_SERVICE_ROLE_KEY: 'stand-in', WEBHOOK_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', APP_ORIGIN: origin,
  GTMWORKS_SELF_HOSTED: 'true', BUNDLED_HERMES_URL: 'http://127.0.0.1:9', HERMES_API_KEY: 'stand-in', GTMWORKS_WEB_ROLE: '' } });
 let said = '';
 // Ready when it says it is listening; one that exits first has failed to start.
 await new Promise<void>(done => {
  const heard = (chunk: Buffer) => { said += chunk; if (/listening/.test(said)) done(); };
  app.stdout?.on('data', heard);
  app.stderr?.on('data', heard);
  app.on('exit', () => done());
 });
 expect(said, 'the built app starts').toMatch(/listening/);
});
test.afterAll(async () => {
 app?.kill('SIGTERM');
 await new Promise(done => supabase?.close(done));
});

/** The Company's home asked once as the Member: the page, and every read it asked, in the order they arrived. */
async function home(sent = cookie()) {
 asked = [];
 from = performance.now();
 const answer = await fetch(`${origin}/c/pair-reads/home`, { headers: { cookie: sent }, redirect: 'manual' });
 return { status: answer.status, location: answer.headers.get('location'), cookies: answer.headers.getSetCookie(), text: await answer.text(), reads: [...asked].sort((a, b) => a.at - b.at) };
}

/** When each read arrived and the list of them, for an assertion's message. */
const listOf = (reads: Read[]) => reads.map(read => `${Math.round(read.at)} ${read.member ? 'member' : 'server'} ${read.method} ${read.path}${read.query} ${read.body}`).join('\n');
// The reads the Company's page reads fold (public.company_page_reads): none is asked on its own while that answers.
const folded = /^\/rest\/v1\/(members|hermes_agents|agent_looks|conversations|rpc\/(is_install_owner|agent_face_states|company_app_agents|team_chat_opened|addons_on|sidebar_view_kept|waiting_list))$/;

test('a Member\'s Company home asks every read of theirs in one round, beside its one sign-in check, none of them twice (#3672)', async () => {
 test.setTimeout(60000);
 // The first ask loads the page's code; the second is the one read.
 await home();
 const { status, text, reads } = await home();
 expect(status).toBe(200);
 expect(text, 'the Shell and Home are drawn').toContain('home-dashboard');
 expect(text).toContain('sb-nav');
 const list = listOf(reads);
 // The sign-in check, the reader's Companies and their own row, and the Company's page reads, named by its address:
 // everything a Member's page reads as them goes out at once, before any of it answers. Only the server's own read of
 // the Company's Engine record (kept by the server once read) may follow.
 const mine = reads.filter(read => read.member);
 const first = mine.filter(read => read.at - mine[0].at <= hold / 2);
 expect(first.map(read => read.path), list).toEqual(expect.arrayContaining(['/rest/v1/rpc/session_person', '/rest/v1/companies', '/rest/v1/people', '/rest/v1/rpc/company_page_reads', '/rest/v1/rpc/today_read']));
 expect(reads.filter(read => read.member && !first.includes(read)), `a Member's read waited for another:\n${list}`).toEqual([]);
 expect(reads.filter(read => read.path === '/rest/v1/rpc/company_page_reads'), list).toHaveLength(1);
 expect(reads.filter(read => folded.test(read.path)), list).toEqual([]);
 // Each read once. The sign-in is checked once, by the page, with the database: the proxy only reads the session from
 // its cookie, to refresh it when it has run out, and the auth server is not asked at all.
 const keys = reads.map(read => `${read.method} ${read.path}${read.query} ${read.body}`);
 expect(keys.filter((key, index) => keys.indexOf(key) !== index), `reads asked twice:\n${list}`).toEqual([]);
 expect(reads.filter(read => read.path === '/rest/v1/people'), list).toHaveLength(1);
 expect(reads.filter(read => read.path === '/rest/v1/companies' && /select=work_mode(&|$)/.test(read.query)), list).toEqual([]);
 expect(reads.filter(read => read.path === '/rest/v1/rpc/session_person'), list).toHaveLength(1);
 expect(reads.filter(read => read.path.startsWith('/auth/v1/')), list).toEqual([]);
 // Whether the reader manages the Company and writes in its chats is their Role's, read with it, never asked again.
 expect(reads.filter(read => /^\/rest\/v1\/rpc\/(can_manage_company|conversation_can_write)$/.test(read.path)), list).toEqual([]);
});

test('when the Company\'s page reads fail, the page still draws, each part read on its own once, in two rounds (#3672)', async () => {
 test.setTimeout(60000);
 pageReads = false;
 try {
  const { status, text, reads } = await home();
  const list = listOf(reads);
  expect(status, list).toBe(200);
  expect(text).toContain('home-dashboard');
  expect(text).toContain('sb-nav');
  // Rounds of the Member's own reads: one that arrives more than half a hold after the one before it waited for an
  // earlier round. The server's own reads (its Engine record, its background loops) are not the page's.
  const mine = reads.filter(read => read.member);
  const rounds = mine.reduce((count, read, index) => index && read.at - mine[index - 1].at <= hold / 2 ? count : count + 1, 0);
  expect(rounds, `the reads arrived in ${rounds} rounds:\n${list}`).toBeLessThanOrEqual(2);
  expect(reads.filter(read => read.path === '/rest/v1/members'), list).toHaveLength(1);
  expect(reads.filter(read => read.path === '/rest/v1/rpc/waiting_list'), list).toHaveLength(1);
  const keys = reads.map(read => `${read.method} ${read.path}${read.query} ${read.body}`);
  expect(keys.filter((key, index) => keys.indexOf(key) !== index), `reads asked twice:\n${list}`).toEqual([]);
 } finally { pageReads = true; }
});

test('a session whose access has run out is still refreshed before the page, and its new tokens are kept (#3672)', async () => {
 test.setTimeout(60000);
 const { status, text, cookies, reads } = await home(stale());
 const list = reads.map(read => `${Math.round(read.at)} ${read.method} ${read.path}${read.query}`).join('\n');
 expect(status, list).toBe(200);
 expect(text).toContain('home-dashboard');
 // Refreshed once, by the proxy, which can write the browser's cookie; the page then reads with the new token.
 expect(reads.filter(read => read.path === '/auth/v1/token'), list).toHaveLength(1);
 const kept = cookies.find(line => line.startsWith('sb-gtmworks-auth-token=base64-'))?.split(';')[0].slice('sb-gtmworks-auth-token=base64-'.length);
 expect(kept && JSON.parse(Buffer.from(kept, 'base64url').toString()).access_token, cookies.join('\n')).toBe(fresh());
});

test('a session the database says is no one\'s draws no Member page, though its cookie still holds tokens (#3672)', async () => {
 test.setTimeout(60000);
 ended = true;
 try {
  const { status, location, text, reads } = await home();
  const list = reads.map(read => `${Math.round(read.at)} ${read.method} ${read.path}${read.query}`).join('\n');
  // The page's own check asks the database, so a session ended elsewhere is refused there.
  expect(reads.filter(read => read.path === '/rest/v1/rpc/session_person'), list).toHaveLength(1);
  expect(text).not.toContain('home-dashboard');
  expect(text).not.toContain('sb-nav');
  expect(`${status} ${location ?? ''}`, list).toMatch(/^30[278] .*\/sign-in/);
 } finally { ended = false; }
});

test('a page draws no one when the database answers for another person than its token named (#3672)', async () => {
 test.setTimeout(60000);
 // The client sends whichever token its session holds when the call goes out (a refresh between the two reads); the
 // person is the database's answer for the token it checked, so an answer for someone else is no one.
 answeredFor = '20000000-0000-0000-0000-0000000000dd';
 try {
  const { status, location, text, reads } = await home();
  const list = reads.map(read => `${Math.round(read.at)} ${read.method} ${read.path}${read.query}`).join('\n');
  expect(text).not.toContain('sb-nav');
  expect(`${status} ${location ?? ''}`, list).toMatch(/^30[278] .*\/sign-in/);
 } finally { answeredFor = person; }
});
