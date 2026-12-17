import { test, expect } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// #3672: a Member's page is drawn within the pair handoff's blind limit when the candidate drawing it freezes, only if
// its whole render, on the candidate and again on A, fits beside the time to see the freeze. A Company page's reads were
// asked in four rounds, one after another: the sign-in check, the reader and their Companies, their Role, then the
// sidebar's and the page's reads, which waited for the Role though they need only the Company; four of them were asked
// twice, and two more asked the database what the Role already said. Under the install's load each round is a wait on the database and each read a share of the web process's
// one thread, so the page took 600 ms and more on A after a frozen candidate held it.
// The app's own production build is served here against a stand-in for Supabase that holds every answer `hold` ms and
// notes when each read arrives: reads asked together arrive together, and a round that waits for another arrives `hold`
// later. The Company, the reader and their Role are the stand-in's; nothing is read from the lane.
const hold = 400;
const company = '10000000-0000-0000-0000-0000000000aa', person = '20000000-0000-0000-0000-0000000000bb';
type Read = { at: number, method: string, path: string, query: string, body: string };

const table: Record<string, unknown> = {
 companies: [{ id: company, slug: 'pair-reads', name: 'Pair reads', work_mode: 'team' }],
 people: { language: 'en', theme: 'device', name: 'Mona', photo: null },
 members: [{ person_id: person, role: 'contributor', people: { id: person, name: 'Mona', photo: null } }],
};
const functions: Record<string, unknown> = { can_manage_company: false, conversation_can_write: true, is_install_owner: false, sidebar_view_kept: null };

let supabase: Server, app: ChildProcess, origin = '', asked: Read[] = [], from = 0;
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const expires = Math.floor(Date.now() / 1000) + 3600;
const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: person, role: 'authenticated', exp: expires })}.stand-in`;
const cookie = `sb-gtmworks-auth-token=base64-${b64({ access_token: token, refresh_token: 'stand-in', token_type: 'bearer', expires_in: 3600, expires_at: expires, user: { id: person } })}`;
const portOf = (server: Server) => (server.address() as AddressInfo).port;

test.beforeAll(async () => {
 supabase = createServer((request, answer) => {
  let body = '';
  request.on('data', chunk => { body += chunk; });
  request.on('end', () => {
   const url = new URL(request.url ?? '/', 'http://stand-in');
   asked.push({ at: performance.now() - from, method: request.method ?? '', path: url.pathname, query: url.search, body });
   setTimeout(() => {
    answer.setHeader('content-type', 'application/json');
    if (url.pathname === '/auth/v1/user') return answer.end(JSON.stringify({ id: person, aud: 'authenticated', role: 'authenticated', email: 'mona@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }));
    const name = url.pathname.replace(/^\/rest\/v1\//, '');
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
 app = spawn('node', ['scripts/web-server.mjs'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PORT: String(port), NEXT_PUBLIC_SUPABASE_URL: address, SUPABASE_PUBLIC_URL: address,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'stand-in', SUPABASE_SERVICE_ROLE_KEY: 'stand-in', WEBHOOK_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', APP_ORIGIN: origin,
  GTMWORKS_SELF_HOSTED: 'true', BUNDLED_HERMES_URL: 'http://127.0.0.1:9', HERMES_API_KEY: 'stand-in', GTMWORKS_WEB_ROLE: '' } });
 let said = '';
 app.stdout?.on('data', chunk => { said += chunk; });
 app.stderr?.on('data', chunk => { said += chunk; });
 for (const end = Date.now() + 30000; Date.now() < end && !/listening/.test(said);) await new Promise(done => setTimeout(done, 100));
 expect(said, 'the built app starts').toMatch(/listening/);
});
test.afterAll(async () => {
 app?.kill('SIGTERM');
 await new Promise(done => supabase?.close(done));
});

/** The Company's home asked once as the Member: the page, and every read it asked, in the order they arrived. */
async function home() {
 asked = [];
 from = performance.now();
 const answer = await fetch(`${origin}/c/pair-reads/home`, { headers: { cookie }, redirect: 'manual' });
 return { status: answer.status, text: await answer.text(), reads: [...asked].sort((a, b) => a.at - b.at) };
}

test('a Member\'s Company home asks its reads in two rounds after the sign-in check, and none of them twice (#3672)', async () => {
 test.setTimeout(60000);
 // The first ask loads the page's code; the second is the one read.
 await home();
 const { status, text, reads } = await home();
 expect(status).toBe(200);
 expect(text, 'the Shell and Home are drawn').toContain('home-dashboard');
 expect(text).toContain('sb-nav');
 // Rounds: a read that arrives more than half a hold after the one before it waited for an earlier round.
 const rounds = reads.reduce((count, read, index) => index && read.at - reads[index - 1].at <= hold / 2 ? count : count + 1, 0);
 const list = reads.map(read => `${Math.round(read.at)} ${read.method} ${read.path}${read.query} ${read.body}`).join('\n');
 // The proxy's sign-in check, then the reader, their Companies and their own row, then everything else at once: the
 // sidebar's and the page's reads start once the Company is found, beside the reads of the reader's Role.
 expect(rounds, `the reads arrived in ${rounds} rounds:\n${list}`).toBeLessThanOrEqual(3);
 // Each read once: the person's row gives the page's language and the sidebar's name and photo, the Members read gives
 // the reader's Role and every face, the Company's first-run answer comes with the Company, and the Agents the reader
 // sees are read once for the recent chats and the Team chat marks. The sign-in is checked twice: by the proxy, which
 // refreshes the session, and by the page.
 const keys = reads.filter(read => read.path !== '/auth/v1/user').map(read => `${read.method} ${read.path}${read.query} ${read.body}`);
 expect(keys.filter((key, index) => keys.indexOf(key) !== index), `reads asked twice:\n${list}`).toEqual([]);
 expect(reads.filter(read => read.path === '/rest/v1/people'), list).toHaveLength(1);
 expect(reads.filter(read => read.path === '/rest/v1/members'), list).toHaveLength(1);
 expect(reads.filter(read => read.path === '/rest/v1/companies' && /select=work_mode(&|$)/.test(read.query)), list).toEqual([]);
 expect(reads.filter(read => read.path === '/auth/v1/user'), list).toHaveLength(2);
 // Whether the reader manages the Company and writes in its chats is their Role's, read with it, never asked again.
 expect(reads.filter(read => /^\/rest\/v1\/rpc\/(can_manage_company|conversation_can_write)$/.test(read.path)), list).toEqual([]);
});
