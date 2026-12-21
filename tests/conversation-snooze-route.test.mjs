import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// #3909: a person's snooze of a Conversation until a time is their own, per Company. The real route runs with only its
// I/O replaced (as conversation-labels-route.test.mjs does): the database holds each Conversation's owner and snooze
// columns, and each browser is its own request.
const company = 'c3909000-0000-4000-8000-000000000001';
const other = 'c3909000-0000-4000-8000-000000000002';
const omar = 'a3909000-0000-4000-8000-000000000001', sara = 'a3909000-0000-4000-8000-000000000002', nour = 'a3909000-0000-4000-8000-000000000003';
const omarChat = 'b3909000-0000-4000-8000-000000000001', saraChat = 'b3909000-0000-4000-8000-000000000002';
const require = createRequire(import.meta.url);
function load(file, imports) {
 const exports = {};
 const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ESNext, esModuleInterop: true } });
 runInNewContext(outputText, { exports, require: name => imports[name] ?? require(name.replace(/^@\//, '../')), URL, URLSearchParams, Error, Response, Request, Headers, process });
 return exports;
}

// The server: owners and snoozes by Conversation, `members` the Companies each person is a Member of, `failing` an RPC
// that errs, `permission` what the route's gate answers.
function server({ members = { [omar]: [company], [sara]: [company] }, failing = null, permission = null } = {}) {
 const owners = new Map([[omarChat, omar], [saraChat, sara]]);
 const snoozes = new Map();
 const calls = [];
 const client = person => ({ auth: { getUser: async () => ({ data: { user: person ? { id: person } : null } }) },
  rpc: async (name, args) => {
   calls.push([name, args]);
   if (failing === name) return { data: null, error: { message: 'down' } };
   if (name !== 'snooze_conversations') return { data: null, error: null };
   const done = [];
   if (!(members[person] ?? []).includes(args.c)) return { data: [], error: null };
   for (const id of args.chats) {
    if (owners.get(id) !== person) continue;
    if (args.until === null) snoozes.delete(id);
    else snoozes.set(id, { until: new Date(args.until).toISOString(), at: '2026-12-21T10:00:00.000Z' });
    done.push(id);
   }
   return { data: done, error: null };
  } });
 const browser = (person, drawnFor = person) => {
  const { NextRequest } = require('next/server');
  const route = load('app/api/conversation-snooze/route.ts', {
   '@/lib/supabase': { supabase: async () => client(person) },
   '@/lib/route-permissions.mjs': {
    routePermission: async (db, file, method, asked, who) => {
     assert.equal(file, 'app/api/conversation-snooze/route.ts');
     assert.equal(method, 'POST');
     if (permission) return permission;
     return (members[who] ?? []).includes(asked) ? 'allowed' : 'refused';
    },
   },
  });
  const post = async (body, at = company) => {
   const json = body === null ? null : { company: at, person: drawnFor, ...body };
   const answer = await route.POST(new NextRequest('http://app.test/api/conversation-snooze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json) }));
   return { status: answer.status, body: await answer.json() };
  };
  return { post };
 };
 return { browser, snoozes, calls };
}

test('a person snoozes and unsnoozes only their own Conversations, and the time is kept on their row (#3909)', async () => {
 const { browser, snoozes } = server();
 const omarPage = browser(omar), saraPage = browser(sara);
 const snoozed = await omarPage.post({ chats: [omarChat, saraChat], until: '2026-12-22T12:00:00+02:00' });
 assert.equal(snoozed.status, 200);
 assert.deepEqual(snoozed.body, { done: [omarChat] }, 'the other person\'s Conversation is refused');
 assert.deepEqual(snoozes.get(omarChat), { until: '2026-12-22T10:00:00.000Z', at: '2026-12-21T10:00:00.000Z' });
 assert.equal(snoozes.has(saraChat), false, 'nothing is kept on another person\'s row');
 // Sara snoozes her own independently.
 const hers = await saraPage.post({ chats: [saraChat], until: '2026-12-23T09:00:00.000Z' });
 assert.deepEqual(hers.body, { done: [saraChat] });
 assert.equal(snoozes.get(saraChat).until, '2026-12-23T09:00:00.000Z');
 // Unsnoozing clears only the signed-in person's own row.
 const unsnoozed = await omarPage.post({ chats: [omarChat, saraChat], until: null });
 assert.deepEqual(unsnoozed.body, { done: [omarChat] });
 assert.equal(snoozes.has(omarChat), false);
 assert.equal(snoozes.has(saraChat), true, 'Sara\'s snooze stays');
});

test('a page drawn for another person, an outsider, a bad body and a database that cannot answer say so (#3909)', async () => {
 const { browser, calls } = server({ members: { [omar]: [company], [sara]: [company], [nour]: [other] } });
 const stale = browser(sara, omar);
 assert.deepEqual(await stale.post({ chats: [omarChat], until: '2026-12-22T10:00:00Z' }), { status: 409, body: { error: 'readerChanged' } });
 const outsider = browser(nour);
 assert.equal((await outsider.post({ chats: [omarChat], until: '2026-12-22T10:00:00Z' })).status, 404);
 assert.equal((await browser(null).post({ chats: [omarChat], until: '2026-12-22T10:00:00Z' })).status, 401);
 assert.equal((await browser(omar).post({ chats: [omarChat], until: '2026-12-22T10:00:00Z' }, 'not-a-company')).status, 400);
 for (const body of [{}, { chats: [] }, { chats: 'one' }, { chats: ['not-a-chat'] }, { chats: [omarChat], until: 'soon' }, { chats: [omarChat], until: 12 }])
  assert.equal((await browser(omar).post(body)).status, 400, JSON.stringify(body));
 assert.equal(calls.length, 0, 'refused requests never reached the database');
 assert.deepEqual(await server({ failing: 'snooze_conversations' }).browser(omar).post({ chats: [omarChat], until: '2026-12-22T10:00:00Z' }), { status: 503, body: { error: 'conversationSnoozeUnavailable' } });
 assert.deepEqual(await server({ permission: 'failed' }).browser(omar).post({ chats: [omarChat], until: '2026-12-22T10:00:00Z' }), { status: 503, body: { error: 'conversationSnoozeUnavailable' } });
});
