import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// #5250: the read mark an open page makes by itself is a route, whose address an update does not change. The real route
// and the real shared mark run with only their I/O replaced (as conversation-snooze-route.test.mjs does).
const company = 'c5250000-0000-4000-8000-000000000001', other = 'c5250000-0000-4000-8000-000000000002';
const omar = 'a5250000-0000-4000-8000-000000000001', sara = 'a5250000-0000-4000-8000-000000000002', nour = 'a5250000-0000-4000-8000-000000000003';
const omarChat = 'b5250000-0000-4000-8000-000000000001', saraChat = 'b5250000-0000-4000-8000-000000000002';
const require = createRequire(import.meta.url);
function load(file, imports) {
 const exports = {};
 const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ESNext, esModuleInterop: true } });
 runInNewContext(outputText, { exports, require: name => imports[name] ?? require(name.replace(/^@\//, '../').replace(/^\.\//, '../lib/')), URL, Error, Response, Request, Headers, process, Date });
 return exports;
}

function server({ failing = false, permission = null } = {}) {
 const owners = new Map([[omarChat, omar], [saraChat, sara]]), members = { [omar]: [company], [sara]: [company], [nour]: [other] };
 const calls = [], logged = [];
 const { NextRequest } = require('next/server');
 const client = person => ({ auth: { getUser: async () => ({ data: { user: person ? { id: person } : null } }) },
  rpc: async (name, args) => {
   calls.push([name, JSON.parse(JSON.stringify(args))]);
   return failing ? { data: null, error: { message: 'down' } } : { data: args.chats.filter(id => owners.get(id) === person), error: null };
  } });
 const post = async (person, body, drawnFor = person, at = company) => {
  const route = load('app/api/conversation-read/route.ts', {
   '@/lib/supabase': { supabase: async () => client(person) },
   '@/lib/diagnostics.mjs': { logActionFailure: (name, error) => logged.push([name, error.message]) },
   '@/lib/conversation-read': load('lib/conversation-read.ts', {}),
   '@/lib/route-permissions.mjs': { routePermission: async (_db, file, method, asked, who) => {
    assert.deepEqual([file, method], ['app/api/conversation-read/route.ts', 'POST']);
    return permission ?? (members[who]?.includes(asked) ? 'allowed' : 'refused');
   } },
  });
  const answer = await route.POST(new NextRequest('http://app.test/api/conversation-read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body && { company: at, person: drawnFor, ...body }) }));
  return { status: answer.status, body: await answer.json() };
 };
 return { post, calls, logged };
}

test('only the signed-in person\'s own Conversations are marked read, with the time each was shown (#5250)', async () => {
 const { post, calls } = server(); const before = Date.now();
 assert.deepEqual(await post(omar, { chats: [omarChat, saraChat], shown: { [omarChat]: '2026-12-26T03:00:00+02:00', [saraChat]: 'soon' } }), { status: 200, body: { done: [omarChat] } });
 const [[name, { server_now, ...args }]] = calls;
 assert.equal(name, 'read_conversations');
 assert.deepEqual(args, { c: company, chats: [omarChat, saraChat], seen: true, shown: ['2026-12-26T01:00:00.000Z', null] });
 assert.ok(Date.parse(server_now) >= before && Date.parse(server_now) <= Date.now(), 'timed by this server\'s clock');
});

test('a page drawn for another person, an outsider and a bad body mark nothing (#5250)', async () => {
 const { post, calls } = server();
 assert.deepEqual(await post(sara, { chats: [omarChat] }, omar), { status: 409, body: { error: 'readerChanged' } });
 assert.equal((await post(null, { chats: [omarChat] }, omar)).status, 401);
 assert.equal((await post(nour, { chats: [omarChat] })).status, 404);
 assert.equal((await post(omar, { chats: [omarChat] }, omar, 'not-a-company')).status, 400);
 for (const body of [null, {}, { chats: [] }, { chats: 'one' }, { chats: ['not-a-chat'] }, { chats: Array(501).fill(omarChat) }])
  assert.equal((await post(omar, body)).status, 400, JSON.stringify(body)?.slice(0, 80));
 assert.equal(calls.length, 0, 'none reached the database');
});

test('a database that cannot answer says so, and the cause is logged (#5250)', async () => {
 const down = server({ failing: true });
 assert.deepEqual(await down.post(omar, { chats: [omarChat] }), { status: 503, body: { error: 'conversationReadUnavailable' } });
 assert.deepEqual(down.logged, [['conversation-read', 'down']]);
 assert.equal((await server({ permission: 'failed' }).post(omar, { chats: [omarChat] })).status, 503);
});
