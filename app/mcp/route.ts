import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { routePermission } from '@/lib/route-permissions.mjs';
import { clientIdOf, outsideAssistantName, publicOrigin, assistantMarkName } from '@/lib/outside-assistant.mjs';
import { conversationMessagesPage } from '@/lib/conversation-messages';
import { personConversations } from '@/lib/conversation-list';
import { sendToEngine, type EngineSend } from '@/lib/conversation-send';
import { bringBack } from '@/lib/conversation-session-marks';
import { recordTeamChatWriter, sendTeamChat, teamChatPage } from '@/lib/team-chat';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { readAgentAbouts } from '@/lib/agent-about.mjs';
import { messageTooLong } from '@/lib/message-length.mjs';
import { referenceRefusals } from '@/lib/conversation-references.mjs';
import { i18n } from '@/lib/i18n.mjs';
import { compareNames } from '@/lib/arabic-search.mjs';
import { agentNotPicked, assistantPerson, assistantUnread, companyNotFound, companyOf, conversationNotFound, failure, mayWrite, memberOf, ownConversation, pickedAgent, service, text, tooLong, viewerReason } from '@/lib/outside-assistant-gate';
import { asRead, registerTurnTools, withFileAddresses } from '@/lib/outside-assistant-turn-tools';
import { registerCardTools } from '@/lib/outside-assistant-cards';
import { registerNoteTools } from '@/lib/outside-assistant-notes';
import { registerQuestionTools } from '@/lib/outside-assistant-questions';
import { parseBefore, parseWho } from '@/lib/activity-log.mjs';
import { entryLine, whoOf } from '@/lib/activity-log-line';
import { logPeople, readLogPage } from '@/lib/activity-log-read';

// The Outside assistant's door (ADR 0051, #2134 to #2136): a Streamable HTTP MCP server in the web server process. A client
// reaches it with the bearer token Supabase Auth issued it; the token names the person, and every tool reads with that
// person's own database client, so membership, Role and row-level security apply as they do in the browser. A revoked
// grant has its session deleted by Supabase Auth, so the next call is refused with the OAuth error that makes a client
// sign in again. Every act goes through the browser's own Conversation modules; nothing of what a person writes is kept
// here, except the Activity log's row naming who wrote and through which assistant, never the words. A Team chat's tools
// (#2137) go through the browser's own Team chat module, which owns the Engine's Bot Chat and the head a message is written under.
// The Card tools are in lib/outside-assistant-cards.ts (#2138), registered here beside these,
// as are those of the questions it leaves its person (#5561, lib/outside-assistant-questions.ts).
const file = 'app/mcp/route.ts';

export const GET = handle;
export const POST = handle;
export const DELETE = handle;

/** @param {NextRequest} request */
async function handle(request: NextRequest) {
 const token = bearer(request);
 if (!token) return challenge(request);
 const signer = await assistantPerson(token);
 if (signer === 'unread') return unavailable();
 if (!signer) return challenge(request, true);
 const clientId = clientIdOf(token);
 if (!clientId) return challenge(request, true);
 const allowed = await routePermission(signer.db, file, request.method, undefined, signer.person);
 if (allowed === 'failed') return unavailable();
 if (allowed !== 'allowed') return challenge(request, true);
 // The connection lives 30 days from its OAuth session's start (ADR 0051): an older session signs in again, as a revoked
 // one does. Auth keeps the session and its start; gtmworks reads it as the person, with no OAuth data of its own.
 const started = await signer.db.rpc('outside_assistant_started');
 const began = Date.parse(String(started.data ?? ''));
 // The database refuses a token Auth reads but that is no access token (an ID token): the token's fault, not the server's.
 if (started.error) return [401, 403].includes(started.status) ? challenge(request, true) : unavailable();
 if (!Number.isFinite(began) || Date.now() - began > 30 * 24 * 60 * 60 * 1000) return challenge(request, true);
 // When this assistant last acted, for the person's account page. A failed write never refuses the call.
 const { error: useError } = await signer.db.from('outside_assistant_uses')
  .upsert({ person_id: signer.person, client_id: clientId, last_used_at: new Date().toISOString() }, { onConflict: 'person_id,client_id' });
 if (useError) console.error('MCP: the assistant\'s last use was not kept:', useError.message || 'unknown error');
 const server = new McpServer({ name: 'gtmworks', version: process.env.GTMWORKS_VERSION || 'source' });
 server.registerTool('list_companies', {
  description: 'List the Companies this person belongs to in gtmworks, each with the slug other tools name.',
  inputSchema: {},
 }, async () => {
  const { data, error } = await signer.db.from('companies').select('slug,name').order('name');
  if (error) return failure('The Companies could not be read. Try again.');
  return text({ companies: (data || []).sort((one, other) => compareNames(one.name, other.name)) });
 });
 server.registerTool('list_agents', {
  description: 'List the Agents this person can see in one Company, each with its id, name and About (the description of its Engine profile, empty when the Engine cannot be read). The id names it in start_conversation and list_conversations.',
  inputSchema: { company: z.string().min(1).describe('The Company slug from list_companies.') },
 }, async ({ company }) => {
  const place = await companyOf(signer.db, company);
  if (!place) return failure(companyNotFound);
  if (!await memberOf(signer.db, place.id, signer.person)) return failure('This person is not a Member of that Company.');
  const { data, error } = await signer.db.from('hermes_agents').select('id,name').eq('company_id', place.id).order('name');
  if (error) return failure('The Agents could not be read. Try again.');
  // The About is the Engine's own description of each profile (#2104), read in one call; gtmworks keeps no copy of it.
  const { abouts } = await readAgentAbouts(signer.db, { company: place.id });
  return text({ agents: (data || []).sort((one, other) => compareNames(one.name, other.name)).map(agent => ({ ...agent, about: abouts[agent.id] ?? '' })) });
 });
 server.registerTool('start_conversation', {
  description: 'Start a private Conversation with one Agent picked for this person, with its first message. Answers the Conversation id that send_message and read_messages name.',
  inputSchema: {
   company: z.string().min(1).describe('The Company slug from list_companies.'),
   agent: z.string().min(1).describe('The Agent id from list_agents.'),
   message: z.string().min(1).describe('The first message to the Agent.'),
  },
 }, async ({ company, agent, message }) => {
  const place = await companyOf(signer.db, company);
  if (!place) return failure(companyNotFound);
  if (!await mayWrite(signer.db, place.id)) return failure(viewerReason);
  const picked = await pickedAgent(signer.db, place.id, agent);
  if (!picked) return failure(agentNotPicked);
  if (!message.trim()) return failure('The message is empty.');
  if (messageTooLong(message)) return failure(tooLong);
  const via = await outsideAssistantName(token, clientId);
  if (!via) return failure(assistantUnread);
  const assistant = assistantMarkName(via);
  const conversation = randomUUID();
  const sent = await sendToEngine(signer.db, service(), { company: place.id, person: signer.person, conversation, agent: picked, message, sendKey: randomUUID(), via: assistant });
  return sent.state === 'started' ? text({ conversation, ...(sent.run ? { run: sent.run } : {}), queued: sent.queued }) : refused(sent);
 });
 server.registerTool('send_message', {
  description: 'Send a message in one of this person\'s private Conversations. Answers the Turn it started, which read_messages shows.',
  inputSchema: {
   conversation: z.string().min(1).describe('The Conversation id start_conversation or list_conversations answered.'),
   message: z.string().min(1).describe('The message to the Agent.'),
  },
 }, async ({ conversation, message }) => {
  const found = await ownConversation(signer.db, signer.person, conversation);
  if (!found) return failure(conversationNotFound);
  if (!await mayWrite(signer.db, found.company_id)) return failure(viewerReason);
  const picked = await pickedAgent(signer.db, found.company_id, found.agent_id);
  if (!picked) return failure(agentNotPicked);
  if (!message.trim()) return failure('The message is empty.');
  if (messageTooLong(message)) return failure(tooLong);
  const via = await outsideAssistantName(token, clientId);
  if (!via) return failure(assistantUnread);
  const assistant = assistantMarkName(via);
  const sent = await sendToEngine(signer.db, service(), { company: found.company_id, person: signer.person, conversation, agent: picked, message, sendKey: randomUUID(), via: assistant });
  // Writing in an archived Conversation brings it back (#4217), as the person's own message does.
  if (sent.state === 'started') void bringBack(signer.db, found.company_id, conversation, signer.person);
  return sent.state === 'started' ? text({ conversation, ...(sent.run ? { run: sent.run } : {}), queued: sent.queued }) : refused(sent);
 });
 server.registerTool('list_conversations', {
  description: 'List this person\'s Conversations with one Agent in a Company, newest activity first, each with the id read_messages and send_message name.',
  inputSchema: {
   company: z.string().min(1).describe('The Company slug from list_companies.'),
   agent: z.string().min(1).describe('The Agent id from list_agents.'),
  },
 }, async ({ company, agent }) => {
  const place = await companyOf(signer.db, company);
  if (!place) return failure(companyNotFound);
  const picked = await pickedAgent(signer.db, place.id, agent);
  if (!picked) return failure(agentNotPicked);
  const { t } = i18n();
  const all = await personConversations(signer.db, place.id, t, { person: signer.person }).catch(() => null);
  if (!all) return failure('The Conversations could not be read. Try again.');
  const conversations = all.filter(row => row.agent === picked)
   .map(({ id, agentName, title, line, at, created, archived, unread, pinned }) => ({ id, agentName, title, line, at, created, archived, unread, pinned }));
  return text({ conversations });
 });
 server.registerTool('read_messages', {
  description: 'Read one page of a private Conversation\'s messages with the Steps each Turn made, newest page first: the last 50 when it opens, then the 50 before each offset. A person\'s message sent through an Outside assistant carries `via`, its name.',
  inputSchema: {
   conversation: z.string().min(1).describe('The Conversation id start_conversation or list_conversations answered.'),
   offset: z.number().int().min(0).optional().describe('How many older messages to skip: 0 or absent for the newest page.'),
   limit: z.number().int().min(1).max(50).optional().describe('How many messages to read, at most 50.'),
  },
 }, async ({ conversation, offset, limit }) => {
  const found = await ownConversation(signer.db, signer.person, conversation);
  if (!found) return failure(conversationNotFound);
  const read = await conversationMessagesPage(signer.db, found.company_id, found, { offset: offset ?? 0, limit: limit ?? 50 }).catch(() => null);
  if (!read) return failure('The Conversation could not be read. Try again.');
  if (read.state === 'found') return text({ messages: read.messages.map(withFileAddresses(conversation)).map(asRead), nextOffset: read.nextOffset, hasMore: read.hasMore });
  if (read.state === 'none') return text({ messages: [], nextOffset: 0, hasMore: false });
  if (read.state === 'notSeen' || read.state === 'missing') return failure(conversationNotFound);
  if (read.state === 'agentMissing') return failure('That Agent is missing on the agent engine.');
  return failure('The agent engine could not be read. Try again.');
 });
 server.registerTool('read_team_chat', {
  description: 'Read one page of an Agent\'s Team chat, the chat every Member who may see that Agent reads: newest page first, the last 50 messages when it opens, then 50 or more before each offset. A message a Member wrote through an Outside assistant carries `via`, its name. An Agent\'s message names the files it handed over in `files`, which open on the Team chat\'s page in gtmworks, and in `missed` those it could not attach. `writing` is true while the Agent is still writing a reply.',
  inputSchema: {
   company: z.string().min(1).describe('The Company slug from list_companies.'),
   agent: z.string().min(1).describe('The Agent id from list_agents.'),
   offset: z.number().int().min(0).optional().describe('How many older messages to skip: 0 or absent for the newest page; the nextOffset of the page before.'),
  },
 }, async ({ company, agent, offset }) => {
  const place = await companyOf(signer.db, company);
  if (!place) return failure(companyNotFound);
  const picked = await pickedAgent(signer.db, place.id, agent);
  if (!picked) return failure(agentNotPicked);
  const page = await teamChatPage(signer.db, { company: place.id, agent: picked, offset: offset ?? 0 }).catch(() => null);
  if (!page || page.state === 'failed' || page.state === 'unread') return failure('The Team chat could not be read. The agent engine may be unreachable; try again.');
  if (page.state === 'missing') return failure(agentNotPicked);
  // The Steps above a reply are the screen's (#4530): the assistant is told what was written.
  const messages = page.record.messages.map(({ steps: _steps, ...message }) => asRead(message));
  return text({ agent: page.agent, messages, writing: page.writing, more: page.more, nextOffset: page.nextOffset });
 });
 server.registerTool('send_team_chat', {
  description: 'Write in an Agent\'s Team chat under this person\'s name, marked as sent from this Outside assistant. Every Member who may see the Agent reads it. Answers the Run the Agent starts; read_team_chat shows its reply once it lands.',
  inputSchema: {
   company: z.string().min(1).describe('The Company slug from list_companies.'),
   agent: z.string().min(1).describe('The Agent id from list_agents.'),
   message: z.string().min(1).describe('The message to the Agent, for the whole team to read.'),
  },
 }, async ({ company, agent, message }) => {
  const place = await companyOf(signer.db, company);
  if (!place) return failure(companyNotFound);
  if (!await mayWrite(signer.db, place.id)) return failure(viewerReason);
  const picked = await pickedAgent(signer.db, place.id, agent);
  if (!picked) return failure(agentNotPicked);
  if (!message.trim()) return failure('The message is empty.');
  if (messageTooLong(message)) return failure(tooLong);
  const via = await outsideAssistantName(token, clientId);
  if (!via) return failure(assistantUnread);
  const sent = await sendTeamChat(signer.db, { company: place.id, agent: picked, person: signer.person, message, sendKey: randomUUID(), via: assistantMarkName(via) });
  if (sent.state === 'notFound') return failure(agentNotPicked);
  if (sent.state === 'notAllowed') return failure(viewerReason);
  // Its answer lost, the message may be in the chat (#4214): sent again as told, it would be there twice.
  if (sent.state === 'unresolved') return failure('The message may have been sent already: the agent engine did not answer. Read the team chat before you send it again.');
  if (sent.state !== 'started') return failure('The message could not be sent. The agent engine may be unreachable; try again.');
  // The Member's name over the message is written once the Engine answers its delivery id, after this answer (the browser's
  // route does it in `after`; this server process outlives the request, and the person's client holds its own token). A row
  // never written shows the message as a Member's, with no name; its cause is one structured server line.
  if (sent.engine) void recordTeamChatWriter(signer.db, sent.engine, { company: place.id, agent: picked, run: sent.run })
   .catch(error => logActionFailure('conversation', new Error(`Outside assistant's Team chat writer not recorded: ${error?.message || 'unknown error'}`)));
  const { error } = await signer.db.rpc('log_outside_assistant_team_chat_message', { c: place.id, agent: picked });
  if (error) logActionFailure('conversation', new Error(`Outside assistant's Team chat message not logged: ${error.message || 'unknown error'}`));
  return text({ run: sent.run });
 });
 registerTurnTools(server, { db: signer.db, person: signer.person, token, clientId });
 registerCardTools(server, { db: signer.db, person: signer.person, assistant: () => outsideAssistantName(token, clientId) });
 registerQuestionTools(server, { db: signer.db });
 registerNoteTools(server, { db: signer.db, person: signer.person });
 server.registerTool('read_activity_log', {
  description: 'Read one page of a Company\'s Activity log as the browser\'s screen does: newest first, 50 rows at a time, only the rows this person may see, each with the words the screen shows for it (an answered question reads as the question and the answer). An act made through an Outside assistant carries `via`, its name. Answers `next`, the cursor that reads the 50 older rows when `hasMore` is true.',
  inputSchema: {
   company: z.string().min(1).describe('The Company slug from list_companies.'),
   who: z.string().optional().describe('The screen\'s filter: `p:<person id>` for one person\'s acts, `a:<agent id>` for the acts that Agent made, `t:<agent id>` for every act about that Agent (its own and what anyone did to it), `s` for gtmworks\'s own, or absent for everyone.'),
   before: z.string().optional().describe('The `next` an earlier call answered, to read the 50 rows older than the ones it showed.'),
  },
 }, async ({ company, who, before }) => {
  const place = await companyOf(signer.db, company);
  if (!place) return failure(companyNotFound);
  if (!await memberOf(signer.db, place.id, signer.person)) return failure('This person is not a Member of that Company.');
  const cursor = parseBefore(before);
  if (before !== undefined && !cursor) return failure('That cursor is not one this tool answered. Read the newest page again.');
  const { t } = i18n();
  const [read, people] = await Promise.all([
   readLogPage(signer.db, place.id, parseWho(who), cursor).catch(() => null),
   logPeople(signer.db, place.id).catch(() => null),
  ]);
  if (!read || read.error || !people) return failure('The Activity log could not be read. Try again.');
  const entries = read.entries.map(row => {
   const line = entryLine(row, people, t);
   const by = whoOf(row, people, t);
   return {
    id: row.id, at: row.created_at, who: { kind: by.kind, id: by.id, name: by.name }, via: row.via ?? null,
    act: line.act, ...(line.obj ? { object: line.obj } : {}), ...(line.from != null ? { from: line.from } : {}), ...(line.to != null ? { to: line.to } : {}),
    ...(line.note ? { note: line.note } : {}),
   };
  });
  return text({ entries, count: read.count, hasMore: read.older, next: read.next });
 });
 const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
 await server.connect(transport);
 return transport.handleRequest(request);
}

/** The server's own trouble, never the token's: the client asks again and its person need not sign in again. */
const unavailable = () => Response.json({ error: 'temporarily_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });

/** The refusals whose own words are true outside the message box too: what an "@" names, and an Engine too old. */
const toldAsIs = new Set([...Object.values(referenceRefusals).filter(key => key !== 'conversationHermesFailed'), 'agentsOlder']);

/** A send the browser's modules refused, in the plain words the assistant repeats to its person. */
function refused(sent: EngineSend) {
 if (sent.state === 'nothing') return failure('That message is no longer the Conversation\'s last. Read it again.');
 if (sent.state === 'started') return failure('The message could not be sent. Try again.');
 if (sent.error === 'imageMarker') return failure('The message ends with a line that reads as an attached image. Remove that line and send again.');
 if (sent.code === '42501' || sent.error === 'conversationNotAllowed') return failure(viewerReason);
 if (sent.code === 'P0002' || sent.error === 'conversationNotFound') return failure(conversationNotFound);
 if (sent.error === 'conversationAgentMissing') return failure('That Agent is missing on the agent engine, so nothing was sent.');
 if (sent.error === 'conversationModelGone') return failure('No switched-on model serves that Agent\'s Conversation. A Manager or the Administrator must fix the Agent\'s model first.');
 if (sent.error === 'conversationTooLong') return failure(tooLong);
 if (sent.error === 'conversationUnread') return failure(`${i18n().t(sent.error)} Nothing was sent. Try again.`);
 if (sent.error === 'conversationEngineBusy') return failure('The message was not sent: the agent engine is already working on as many replies as it takes. Try again in a moment.');
 if (sent.error === 'conversationOthersTurn') return failure('The message was not sent: the Agent is still answering someone else\'s message in this Conversation. Try again when that reply has ended.');
 if (sent.error === 'conversationImageStray') return failure('The message was not sent: an image from an earlier message may still be waiting with the Agent. Try again.');
 if (sent.error && toldAsIs.has(sent.error)) return failure(`${i18n().t(sent.error)} Nothing was sent.`);
 return failure('The message could not be sent. The agent engine may be unreachable; try again.');
}

/** @param {NextRequest} request @returns {string|null} */
function bearer(request: NextRequest) {
 const match = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') || '');
 return match?.[1]?.trim() || null;
}

/** The OAuth refusal a client reads to sign in again: RFC 9728's metadata names where the sign-in lives. */
function challenge(request: NextRequest, invalid = false) {
 const metadata = `${publicOrigin()}/.well-known/oauth-protected-resource`;
 const value = `Bearer ${invalid ? 'error="invalid_token", ' : ''}resource_metadata="${metadata}"`;
 return new Response(JSON.stringify({ error: invalid ? 'invalid_token' : 'unauthorized' }), {
  status: 401,
  headers: { 'WWW-Authenticate': value, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
 });
}
