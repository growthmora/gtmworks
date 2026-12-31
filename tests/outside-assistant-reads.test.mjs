import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import * as references from '../lib/conversation-references.mjs';
import * as marks from '../lib/outside-assistant.mjs';
import * as permissions from '../lib/route-permissions.mjs';
import * as cookies from '../lib/cookie-session.mjs';

// A read that failed says nothing of what it asked. The door's own route, gate and MCP server run here with only the
// database, Auth and the Engine's modules replaced, so what an Outside assistant is told is what a client would read.
const company = 'c4550000-0000-4000-8000-000000000001', person = 'a4550000-0000-4000-8000-000000000001', agent = 'b4550000-0000-4000-8000-000000000001';
const conversation = 'd4550000-0000-4000-8000-000000000001', client = 'e4550000-0000-4000-8000-000000000001';
const token = `x.${Buffer.from(JSON.stringify({ client_id: client })).toString('base64url')}.y`;
const require = createRequire(import.meta.url);
function load(file, imports) {
 const made = { exports: {} };
 const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ESNext, esModuleInterop: true } });
 new Function('exports', 'module', 'require', outputText)(made.exports, made, name => { if (!(name in imports)) throw new Error(`no stand-in for ${name}`); return imports[name]; });
 return made.exports;
}

/** The door over a database whose reads named in `broken` fail, and a send the Engine's module answers with `sent`. */
function door({ broken = [], sent = { state: 'started', run: 'r1', queued: false }, unread = false, refusing = false } = {}) {
 const rows = { companies: { id: company, name: 'Alder', slug: 'alder' }, members: { role: 'contributor' }, hermes_agents: { id: agent, name: 'Lead' },
  conversations: { id: conversation, company_id: company, agent_id: agent, agent_name: 'Lead', hermes_session_id: 's', lead_opening: false, person_id: person, created_at: '' } };
 const calls = { conversation_can_write: true, outside_assistant_started: new Date().toISOString(), permission_choices: [] };
 const answer = (name, data) => broken.includes(name) ? { data: null, error: { message: 'connection lost' } } : { data, error: null };
 const db = {
  from: name => { const query = { select: () => query, eq: () => query, is: () => query, order: async () => answer(name, [rows[name]]), maybeSingle: async () => answer(name, rows[name]), upsert: async () => ({ error: null }) }; return query; },
  rpc: async name => refusing ? { data: null, error: { code: '42501', message: 'permission denied' }, status: 401 } : { status: 200, ...answer(name, calls[name] ?? null) },
 };
 const nothing = new Proxy({}, { get: () => () => { throw new Error('not in this test'); } });
 const settled = { ...marks, outsideAssistantName: async () => 'Claude' };
 const gate = load('lib/outside-assistant-gate.ts', { 'server-only': {}, '@supabase/supabase-js': { createClient: () => ({ rpc: async () => ({ data: 'key', error: null }) }) },
  './cookie-session.mjs': { personOf: async (_token, _headers, failed) => unread ? failed : { db, person } }, './supabase-config': { supabaseConfig: {} }, './uuid.mjs': require('../lib/uuid.mjs'),
  './outside-assistant.mjs': settled, './route-permissions.mjs': permissions });
 const route = load('app/mcp/route.ts', {
  'node:crypto': require('node:crypto'), 'next/server': {}, zod: require('zod'),
  '@modelcontextprotocol/sdk/server/mcp.js': { McpServer }, '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js': { WebStandardStreamableHTTPServerTransport },
  '@/lib/route-permissions.mjs': permissions, '@/lib/outside-assistant.mjs': settled, '@/lib/outside-assistant-gate': gate,
  '@/lib/conversation-messages': nothing, '@/lib/conversation-list': nothing, '@/lib/conversation-send': { sendToEngine: async () => sent }, '@/lib/conversation-session-marks': { bringBack: () => {} },
  '@/lib/team-chat': nothing, '@/lib/diagnostics.mjs': nothing, '@/lib/agent-about.mjs': nothing, '@/lib/message-length.mjs': require('../lib/message-length.mjs'),
  '@/lib/conversation-references.mjs': references, '@/lib/i18n.mjs': require('../lib/i18n.mjs'), '@/lib/arabic-search.mjs': require('../lib/arabic-search.mjs'), '@/lib/outside-assistant-turn-tools': { registerTurnTools: () => {} },
  '@/lib/outside-assistant-cards': { registerCardTools: () => {} }, '@/lib/outside-assistant-questions': { registerQuestionTools: () => {} }, '@/lib/outside-assistant-notes': { registerNoteTools: () => {} },
  '@/lib/activity-log.mjs': { parseBefore: () => null, parseWho: () => null }, '@/lib/activity-log-line': nothing, '@/lib/activity-log-read': nothing,
 });
 const post = body => route.POST(new Request('https://app.test/mcp', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...body }) }));
 return { post, tool: async (name, args) => { const reply = await post({ method: 'tools/call', params: { name, arguments: args } }); const { result } = await reply.json(); return { refused: result.isError === true, words: result.content[0].text }; } };
}

const could = { refused: true, words: marks.assistantReadFailed };

test('a check that could not be read is told as that, never as a missing Company, Agent or Conversation or a Viewer', async () => {
 const start = ['start_conversation', { company: 'alder', agent, message: 'Hello' }], send = ['send_message', { conversation, message: 'Hello' }];
 for (const [broken, [name, args]] of [['companies', start], ['conversation_can_write', start], ['hermes_agents', start], ['conversations', send], ['conversation_can_write', send], ['members', ['read_activity_log', { company: 'alder' }]]])
  assert.deepEqual(await door({ broken: [broken] }).tool(name, args), could, `${name} with ${broken} unread`);
 assert.equal((await door().tool(...start)).refused, false, 'with every read answered the message goes');
});

test('the server\'s own trouble never makes a person sign their assistant in again', async () => {
 for (const trouble of [{ broken: ['outside_assistant_started'] }, { unread: true }]) {
  const reply = await door(trouble).post({ method: 'tools/list' });
  assert.equal(reply.status, 503); assert.equal(reply.headers.get('www-authenticate'), null);
 }
});

test('a token the database refuses, as it does an ID token, is asked to sign in again', async () => {
 const reply = await door({ refusing: true }).post({ method: 'tools/list' });
 assert.equal(reply.status, 401); assert.match(reply.headers.get('www-authenticate'), /invalid_token/);
});

test('Auth out of reach is told apart from a token that is no longer good', async () => {
 const real = globalThis.fetch;
 process.env.SUPABASE_URL ||= 'http://127.0.0.1:1'; process.env.SUPABASE_ANON_KEY ||= 'anon';
 try {
  globalThis.fetch = async () => new Response('{}', { status: 503 });
  assert.equal(await cookies.personOf(token, {}, 'unread'), 'unread');
  await assert.rejects(marks.outsideAssistantName(token, client), { message: marks.assistantReadFailed });
  globalThis.fetch = async () => Response.json({ msg: 'invalid' }, { status: 403 });
  assert.equal(await cookies.personOf(token, {}, 'unread'), null);
  assert.equal(await marks.outsideAssistantName(token, client), null);
 } finally { globalThis.fetch = real; }
});

test('a message the Engine never saw is refused with its own reason, not as an Engine out of reach', async () => {
 const said = async error => (await door({ sent: { state: 'refused', error, status: 400 } }).tool('send_message', { conversation, message: '@diff' })).words;
 assert.equal(await said('conversationReferenceLocked'), '@git, @diff and @staged aren’t open in gtmworks yet. Nothing was sent.');
 assert.equal(await said('conversationReferenceMissing'), 'A file or folder added with @ is no longer in the agent’s work folder. Nothing was sent.');
 assert.match(await said('conversationEngineBusy'), /already working on as many replies as it takes/);
 assert.equal(await said('conversationAgentMissing'), 'That Agent is missing on the agent engine, so nothing was sent.');
 assert.equal(await said('conversationHermesFailed'), 'The message could not be sent. The agent engine may be unreachable; try again.');
});
