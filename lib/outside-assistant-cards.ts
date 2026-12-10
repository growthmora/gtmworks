import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { routePermission } from '@/lib/route-permissions.mjs';
import { seenAgents } from '@/lib/engine/handle.mjs';
import { readCompanyBoard } from '@/lib/company-board.mjs';
import { readCompanyCard } from '@/lib/company-card.mjs';
import { makeCompanyCard } from '@/lib/company-board-cards.mjs';
import { changeCompanyCard } from '@/lib/company-card-edit.mjs';
import { commentOnCard, continueCard, reach, stopCard } from '@/lib/company-card-talk.mjs';
import { passCard, sendBackCard } from '@/lib/company-card-review.mjs';
import { commentLimit } from '@/lib/card-comment-limit.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { companyNotFound, companyOf, failure, text, type PersonDb } from '@/lib/outside-assistant-tool';

// The Card tools of an Outside assistant (ADR 0051 item 6.4, #2138): read the Kanban board and one Card, make a Card, move
// it, change its title, description or Business line, comment, stop and continue it, pass it in review or send it back.
// Each is a thin door onto the module the browser's own route calls, with that route's own Role entry
// (lib/route-permissions.mjs, asked by the route's file and method), so the Role and create-permission rules are one thing
// in two places. The board is Hermes's own, for Agents only (ADR 0050): a Card has no Member Assignee and no publishing
// date, so these tools set neither. A comment, a pass and a return carry the person's name, written by the same module.
// Every act that writes also writes one Activity log row, naming the person, the Card, its Agent and the assistant
// (`via`), never the Card's words; a row that could not be written never undoes the act, and its cause is a server line.
//
// What an answer names is what the browser's answer names: no profile, no Engine address, no key.

type Who = { db: PersonDb; person: string };
type Act = 'made' | 'moved' | 'changed' | 'commented' | 'stopped' | 'continued' | 'passed' | 'sent_back';
type Gate = { file: string; method: string };

// The browser's own routes, by what they do: the Role each needs is the entry the route is held to.
const reads: Gate = { file: 'app/api/board/route.ts', method: 'GET' };
const make: Gate = { file: 'app/api/board/cards/route.ts', method: 'POST' };
const edit: Gate = { file: 'app/api/board/card/edit/route.ts', method: 'PATCH' };
const comment: Gate = { file: 'app/api/board/card/comments/route.ts', method: 'POST' };
const run: Gate = { file: 'app/api/board/card/run/route.ts', method: 'POST' };
const review: Gate = { file: 'app/api/board/card/review/route.ts', method: 'POST' };

const roleNames: Record<string, string> = { owner: 'Administrator', manager: 'Manager', contributor: 'Contributor', viewer: 'Viewer' };
const taskId = z.string().min(1).max(64).describe('The Card id read_board or make_card answered.');
const companySlug = z.string().min(1).describe('The Company slug from list_companies.');

const notFound = 'That Card was not found, or is not one this person may see.';
const unreachable = 'The agent engine could not be reached. Try again.';
// What a refusal of the browser's modules says to the assistant, in plain words it repeats to its person.
const reasons: Record<string, string> = {
 invalid: 'That request is not valid: check the Card id and the words sent.',
 tooLong: `A Card's text can be up to ${commentLimit.toLocaleString('en-US')} characters. Shorten it and send again.`,
 missing: notFound,
 stale: 'That Card changed since it was read. Read it again and send the change again.',
 assigneeInvalid: 'That Agent was not found, or is not picked for this person.',
 lineInvalid: 'That Business line is not one of the Company\'s lines. read_board lists them.',
 idle: 'No Agent is working that Card now, so there is nothing to stop.',
 notStopped: 'That Card is not stopped, so there is nothing to continue.',
 notInReview: 'That Card is not waiting on a review.',
 waits: 'That Card waits for a Card that is not done yet, so it cannot move there.',
 link: 'The agent engine refused that link between Cards.',
 engine: 'The agent engine does not take that move from the Card\'s column. read_card lists the columns it may go to.',
 noEngine: 'This Company has no agent engine to hold its Cards yet.',
 unreachable,
 failed: unreachable,
 notKept: 'The Card was made, but who made it could not be kept. Read the board again.',
};
const refusalOf = (state: string, why?: string) => failure(reasons[state === 'refused' ? why || 'engine' : state] || unreachable);

export function registerCardTools(server: McpServer, { db, person }: Who) {
 /** The Company a slug names for this person, when their Role there allows the act the browser's route allows; or the
  * refusal to give: no such Company, or the Role in plain words. */
 async function gate(slug: string, gated: Gate, doing: string) {
  const place = await companyOf(db, slug);
  if (!place) return { refusal: failure(companyNotFound) };
  const allowed = await routePermission(db, gated.file, gated.method, place.id, person);
  if (allowed === 'allowed') return { place };
  if (allowed === 'failed') return { refusal: failure('This person\'s Role could not be read. Try again.') };
  const { data } = await db.from('members').select('role').eq('company_id', place.id).eq('person_id', person).is('removed_at', null).maybeSingle();
  const role = roleNames[String(data?.role)] || 'Member';
  return { refusal: failure(`This person is ${/^[AEIOU]/.test(role) ? 'an' : 'a'} ${role} in that Company, and the Role may not ${doing}.`) };
 }

 /** One row of the Activity log for an act that went through, naming the Assistant the token was issued to. */
 async function logged(company: string, card: string, act: Act, agent: string | null) {
  const { error } = await db.rpc('log_outside_assistant_card', { c: company, card, act, agent });
  if (error) console.error(`MCP: the assistant's Card act was not logged: ${error.message || 'unknown error'}`);
 }

 /** The Card as this person may reach it, and the Agent it is given to, as the id the Activity log keeps; or the refusal. */
 async function reached(company: string, card: string) {
  const found = await reach(db, company, card, person);
  if ('state' in found) return { refusal: refusalOf(found.state) };
  const seen = found.task.assignee ? await seenAgents(db, company) : [];
  if (!seen) return { refusal: refusalOf('failed') };
  const agent = found.task.assignee ? seen.find(row => row.profile === found.task.assignee)?.agent ?? null : null;
  return { task: found.task, agent };
 }

 server.registerTool('read_board', {
  description: 'Read one Company\'s Kanban board: every Card this person may see, each with its id, title, column, Agent, Business line and symbol, the board\'s columns in order, and the Company\'s Business lines. The ids name a Card in the other Card tools.',
  inputSchema: { company: companySlug },
 }, async ({ company }) => {
  const gated = await gate(company, reads, 'read the board');
  if (gated.refusal) return gated.refusal;
  const read = await readCompanyBoard(db, { company: gated.place.id, me: person });
  if (read.state !== 'found') return failure(read.state === 'noEngine' ? reasons.noEngine : unreachable);
  return text({
   cards: read.cards,
   columns: read.columns.map(({ key, label }: { key: string; label: string }) => ({ key, label })),
   lines: read.lines,
  });
 });

 server.registerTool('read_card', {
  description: 'Read one Card whole: its description, comments, review, runs, activity and files, and the columns the Engine lets it move to.',
  inputSchema: { company: companySlug, card: taskId },
 }, async ({ company, card }) => {
  const gated = await gate(company, reads, 'read a Card');
  if (gated.refusal) return gated.refusal;
  const read = await readCompanyCard(db, { company: gated.place.id, card, me: person });
  if (read.state === 'found') return text({ card: read.card, columns: read.columns.map(({ key, label }: { key: string; label: string }) => ({ key, label })), manual: read.manual });
  return refusalOf(read.state === 'refused' ? 'unreachable' : read.state);
 });

 server.registerTool('make_card', {
  description: 'Make a Card on the Kanban board, given to one Agent picked for this person (from list_agents) so it starts, or to nobody. A Card has no Member Assignee and no publishing date. Answers the new Card\'s id.',
  inputSchema: {
   company: companySlug,
   title: z.string().min(1).max(500).describe('The Card\'s title.'),
   description: z.string().max(20000).optional().describe('What the Agent should do, in words.'),
   agent: z.string().optional().describe('The Agent id from list_agents; leave it out to give the Card to nobody.'),
   line: z.string().nullable().optional().describe('The Business line\'s slug from read_board; null or absent for the whole Company.'),
  },
 }, async ({ company, title, description, agent, line }) => {
  const gated = await gate(company, make, 'make a Card');
  if (gated.refusal) return gated.refusal;
  if (agent !== undefined && !isUuid(agent)) return refusalOf('assigneeInvalid');
  const made = await makeCompanyCard(db, { company: gated.place.id, person, key: randomUUID(), title, description: description ?? '', assignee: agent ? `agent:${agent}` : null, line: line ?? null });
  if (made.state === 'made') {
   await logged(gated.place.id, made.id, 'made', agent ?? null);
   return text({ card: made.id });
  }
  return refusalOf(made.state);
 });

 server.registerTool('move_card', {
  description: 'Move a Card to another column of the Kanban board, by the column key read_board lists. The agent engine decides which moves a person may make; a move it refuses says so.',
  inputSchema: { company: companySlug, card: taskId, column: z.string().min(1).describe('The column key from read_board.') },
 }, async ({ company, card, column }) => {
  const gated = await gate(company, edit, 'move a Card');
  if (gated.refusal) return gated.refusal;
  const found = await reached(gated.place.id, card);
  if (found.refusal) return found.refusal;
  const changed = await changeCompanyCard(db, { company: gated.place.id, person, card, change: { column } });
  if (changed.state !== 'changed') return refusalOf(changed.state, 'why' in changed ? changed.why : undefined);
  await logged(gated.place.id, card, 'moved', found.agent);
  return text({ card, column });
 });

 server.registerTool('change_card', {
  description: 'Change a Card\'s title, description or Business line, whichever are sent. A Card has no publishing date.',
  inputSchema: {
   company: companySlug,
   card: taskId,
   title: z.string().min(1).max(500).optional().describe('The new title.'),
   description: z.string().max(20000).optional().describe('The new description, whole.'),
   line: z.string().nullable().optional().describe('The Business line\'s slug from read_board; null for the whole Company.'),
  },
 }, async ({ company, card, title, description, line }) => {
  if (title === undefined && description === undefined && line === undefined) return failure('Send at least one of title, description or line to change.');
  const gated = await gate(company, edit, 'change a Card');
  if (gated.refusal) return gated.refusal;
  const found = await reached(gated.place.id, card);
  if (found.refusal) return found.refusal;
  // Each field is its own change on the Engine, made from what the Card read as now, so another person's edit of a field
  // not sent here is never written over.
  const changes = [
   ...(title === undefined ? [] : [{ title, was: found.task.title }]),
   ...(description === undefined ? [] : [{ description, was: found.task.body }]),
   ...(line === undefined ? [] : [{ line }]),
  ];
  for (const change of changes) {
   const changed = await changeCompanyCard(db, { company: gated.place.id, person, card, change });
   if (changed.state !== 'changed') return refusalOf(changed.state, 'why' in changed ? changed.why : undefined);
  }
  await logged(gated.place.id, card, 'changed', found.agent);
  return text({ card, changed: Object.entries({ title, description, line }).filter(([, value]) => value !== undefined).map(([field]) => field) });
 });

 server.registerTool('comment_card', {
  description: 'Comment on a Card under this person\'s name, so its Agent reads the note on its next run.',
  inputSchema: { company: companySlug, card: taskId, comment: z.string().min(1).describe('The comment.') },
 }, async ({ company, card, comment: body }) => {
  const gated = await gate(company, comment, 'comment on a Card');
  if (gated.refusal) return gated.refusal;
  const found = await reached(gated.place.id, card);
  if (found.refusal) return found.refusal;
  const done = await commentOnCard(db, { company: gated.place.id, person, card, body });
  if (done.state !== 'commented') return refusalOf(done.state);
  await logged(gated.place.id, card, 'commented', found.agent);
  return text({ card });
 });

 server.registerTool('stop_card', {
  description: 'Stop the Agent working a Card now. The Card stays held until continue_card lets it go on.',
  inputSchema: { company: companySlug, card: taskId },
 }, async ({ company, card }) => {
  const gated = await gate(company, run, 'stop a Card');
  if (gated.refusal) return gated.refusal;
  const found = await reached(gated.place.id, card);
  if (found.refusal) return found.refusal;
  const done = await stopCard(db, { company: gated.place.id, person, card });
  if (done.state !== 'stopped') return refusalOf(done.state);
  await logged(gated.place.id, card, 'stopped', found.agent);
  return text({ card });
 });

 server.registerTool('continue_card', {
  description: 'Let a Card that stopped (after two failures, or stopped by a person) go on: the Agent tries it again now.',
  inputSchema: { company: companySlug, card: taskId },
 }, async ({ company, card }) => {
  const gated = await gate(company, run, 'continue a Card');
  if (gated.refusal) return gated.refusal;
  const found = await reached(gated.place.id, card);
  if (found.refusal) return found.refusal;
  const done = await continueCard(db, { company: gated.place.id, person, card });
  if (done.state !== 'continued') return refusalOf(done.state);
  await logged(gated.place.id, card, 'continued', found.agent);
  return text({ card });
 });

 server.registerTool('pass_card', {
  description: 'Pass a Card that waits on a review: it is done, with its Agent\'s summary and a line naming this person. For an Administrator or a Manager.',
  inputSchema: { company: companySlug, card: taskId },
 }, async ({ company, card }) => {
  const gated = await gate(company, review, 'pass a Card in review');
  if (gated.refusal) return gated.refusal;
  const found = await reached(gated.place.id, card);
  if (found.refusal) return found.refusal;
  const done = await passCard(db, { company: gated.place.id, person, card });
  if (done.state !== 'passed') return refusalOf(done.state);
  await logged(gated.place.id, card, 'passed', found.agent);
  return text({ card });
 });

 server.registerTool('send_back_card', {
  description: 'Send a Card that waits on a review back to its Agent with the reason, which is a comment under this person\'s name the Agent reads at once. For an Administrator or a Manager.',
  inputSchema: { company: companySlug, card: taskId, reason: z.string().min(1).describe('What should change.') },
 }, async ({ company, card, reason }) => {
  const gated = await gate(company, review, 'send a Card back from review');
  if (gated.refusal) return gated.refusal;
  const found = await reached(gated.place.id, card);
  if (found.refusal) return found.refusal;
  const done = await sendBackCard(db, { company: gated.place.id, person, card, reason });
  if (done.state !== 'sentBack') return refusalOf(done.state);
  await logged(gated.place.id, card, 'sent_back', found.agent);
  return text({ card });
 });
}
