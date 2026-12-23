import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { routePermission } from '@/lib/route-permissions.mjs';
import { seenAgents } from '@/lib/engine/handle.mjs';
import { readCompanyBoard } from '@/lib/company-board.mjs';
import { readCompanyBoards } from '@/lib/company-boards.mjs';
import { boardSlugOf } from '@/lib/board-slug.mjs';
import { readCompanyCard } from '@/lib/company-card.mjs';
import { makeCompanyCard } from '@/lib/company-board-cards.mjs';
import { changeCompanyCard } from '@/lib/company-card-edit.mjs';
import { commentOnCard, continueCard, reach, stopCard } from '@/lib/company-card-talk.mjs';
import { passCard, sendBackCard } from '@/lib/company-card-review.mjs';
import { commentLimit } from '@/lib/card-comment-limit.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { assistantMarkName } from '@/lib/outside-assistant-mark.mjs';
import { companyNotFound, companyOf, failure, text, type PersonDb } from '@/lib/outside-assistant-gate';

// The Card tools of an Outside assistant (ADR 0051 item 6.4, #2138): list the Company's Kanban boards, read one board and one Card, make a Card, move
// it, change its title, description or Business line, comment, stop and continue it, pass it in review or send it back.
// Each is a thin door onto the module the browser's own route calls, with that route's own Role entry
// (lib/route-permissions.mjs, asked by the route's file and method), so the Role and create-permission rules are one thing
// in two places. The board is Hermes's own, for Agents only (ADR 0050): a Card has no Member Assignee and no publishing
// date, so these tools set neither. A comment, a pass and a return carry the person's name, written by the same module.
// Every act that writes also writes one Activity log row (a make's is the browser's own, which gets the assistant's name), naming the person, the Card, its Agent and the assistant
// (`via`), never the Card's words; a row that could not be written never undoes the act, and its cause is a server line.
//
// Every Task tool takes an optional `board` (#2510, several boards #2162): the id list_boards gives, the default board when
// it is left out, as the browser's own calls do. The modules take it as they do for the browser and no tool checks a Task
// of its own: a Task on another board is missing on this one. The one thing a tool adds is that the Engine's list must
// name the board: the Engine answers an unknown board as unreachable, which the assistant would repeat as "try again", so
// a board it does not list is told as missing instead (no board has a grant of its own: Role is the only check, ADR 0033).
//
// What an answer names is what the browser's answer names: no profile, no Engine address, no key.

type Who = { db: PersonDb; person: string; assistant: () => Promise<string | null> };
type Act = 'moved' | 'changed' | 'commented' | 'stopped' | 'continued' | 'passed' | 'sent_back';
type Gate = { file: string; method: string };

// The browser's own routes, by what they do: the Role each needs is the entry the route is held to.
const listsBoards: Gate = { file: 'app/api/board/boards/route.ts', method: 'GET' };
const reads: Gate = { file: 'app/api/board/route.ts', method: 'GET' };
const readsOne: Gate = { file: 'app/api/board/card/route.ts', method: 'GET' };
const make: Gate = { file: 'app/api/board/cards/route.ts', method: 'POST' };
const edit: Gate = { file: 'app/api/board/card/edit/route.ts', method: 'PATCH' };
const comment: Gate = { file: 'app/api/board/card/comments/route.ts', method: 'POST' };
const run: Gate = { file: 'app/api/board/card/run/route.ts', method: 'POST' };
const review: Gate = { file: 'app/api/board/card/review/route.ts', method: 'POST' };

const roleNames: Record<string, string> = { owner: 'Administrator', manager: 'Manager', contributor: 'Contributor', viewer: 'Viewer' };
const taskId = z.string().min(1).max(64).describe('The Task id read_board or make_card answered.');
const companySlug = z.string().min(1).describe('The Company slug from list_companies.');
const boardId = z.string().max(64).optional().describe('The board\'s id from list_boards; leave it out for the default board. A Task is on one board, so name the board it is on.');

const notFound = 'That Task was not found on that board, or is not one this person may see. If it is on another board, name it in `board` (list_boards lists them).';
const boardsFailure = (state: string) => failure(state === 'noEngine' ? reasons.noEngine : unreachable);
const boardMissing = 'That board was not found, or is not one this person may see. list_boards lists the boards.';
const unreachable = 'The agent engine could not be reached. Try again.';
// What a refusal of the browser's modules says to the assistant, in plain words it repeats to its person.
const reasons: Record<string, string> = {
 // The same line the screens say (lib/messages/areas/agents-older.en.json, #4491).
 older: 'This needs the newer version of your Company’s Agents. It works by itself once they are updated.',
 invalid: 'That request is not valid: check the Task id and the words sent.',
 tooLong: `A Task's text can be up to ${commentLimit.toLocaleString('en-US')} characters. Shorten it and send again.`,
 missing: notFound,
 stale: 'That Task changed since it was read. Read it again and send the change again.',
 assigneeInvalid: 'That Agent was not found, or is not picked for this person.',
 lineInvalid: 'That Business line is not one of the Company\'s lines. read_board lists them.',
 idle: 'No Agent is working that Task now, so there is nothing to stop.',
 notStopped: 'That Task is not stopped, so there is nothing to continue.',
 notInReview: 'That Task is not waiting on a review.',
 waits: 'That Task waits for a Task that is not done yet, so it cannot move there.',
 link: 'The agent engine refused that link between Tasks.',
 engine: 'The agent engine does not take that move from the Task\'s column. read_card lists the columns it may go to.',
 noEngine: 'This Company has no agent engine to hold its Tasks yet.',
 unreachable,
 failed: unreachable,
 alreadyMade: 'A Task was already made with that key and other words. Read the board and change that Task instead.',
 notKept: 'The Task was made, but who made it could not be kept. Read the board again.',
};
const refusalOf = (state: string, why?: string) => failure(reasons[state === 'refused' ? why || 'engine' : state] || unreachable);

export function registerCardTools(server: McpServer, { db, person, assistant }: Who) {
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

 /** The board a tool names in a Company: the default one when it names none, or the Engine's listed board of that id; or
  * the refusal to give. The Engine's list is the boards' one record (ADR 0033), and the Role checks stay the route's own. */
 async function boardIn(company: string, named: string | undefined) {
  if (named === undefined || named === '' || named === 'default') return { board: 'default' };
  const slug = boardSlugOf(named);
  if (!slug) return { refusal: failure(boardMissing) };
  const listed = await readCompanyBoards(db, { company });
  if (listed.state !== 'found' || !listed.boards) return { refusal: boardsFailure(listed.state) };
  if (!listed.boards.some((one: { slug: string }) => one.slug === slug)) return { refusal: failure(boardMissing) };
  return { board: slug };
 }

 /** One row of the Activity log for an act that went through, naming the Assistant the token was issued to. */
 async function logged(company: string, card: string, act: Act, agent: string | null) {
  const { error } = await db.rpc('log_outside_assistant_card', { c: company, card, act, agent });
  if (error) console.error(`MCP: the assistant's Card act was not logged: ${error.message || 'unknown error'}`);
 }

 /** The Card as this person may reach it, and the Agent it is given to, as the id the Activity log keeps; or the refusal. */
 async function reached(company: string, card: string, board: string) {
  const found = await reach(db, company, card, person, board);
  if ('state' in found) return { refusal: refusalOf(found.state) };
  const seen = found.task.assignee ? await seenAgents(db, company) : [];
  if (!seen) return { refusal: refusalOf('failed') };
  const agent = found.task.assignee ? seen.find(row => row.profile === found.task.assignee)?.agent ?? null : null;
  return { task: found.task, agent };
 }

 server.registerTool('list_boards', {
  description: 'List the Kanban boards of one Company that this person may see, each with its id and name. The id is the `board` the Task tools take; the board left out is the one called default.',
  inputSchema: { company: companySlug },
 }, async ({ company }) => {
  const gated = await gate(company, listsBoards, 'see the boards');
  if (gated.refusal) return gated.refusal;
  const listed = await readCompanyBoards(db, { company: gated.place.id });
  if (listed.state !== 'found' || !listed.boards) return boardsFailure(listed.state);
  return text({ boards: listed.boards.map(({ slug, name }: { slug: string; name: string }) => ({ id: slug, name })) });
 });

 server.registerTool('read_board', {
  description: 'Read one Company\'s Kanban board, the default one or the one named in `board` (a Task is what these tools\' names call a Card): every Task this person may see, each with its id, title, column, Agent, Business line and symbol, the board\'s columns in order, and the Company\'s Business lines. The ids name a Task in the other Task tools.',
  inputSchema: { company: companySlug, board: boardId },
 }, async ({ company, board }) => {
  const gated = await gate(company, reads, 'read the board');
  if (gated.refusal) return gated.refusal;
  const chosen = await boardIn(gated.place.id, board);
  if (chosen.refusal) return chosen.refusal;
  const read = await readCompanyBoard(db, { company: gated.place.id, me: person, board: chosen.board });
  if (read.state !== 'found') return failure(read.state === 'noEngine' ? reasons.noEngine : unreachable);
  return text({
   cards: read.cards,
   columns: read.columns.map(({ key, label }: { key: string; label: string }) => ({ key, label })),
   lines: read.lines,
  });
 });

 server.registerTool('read_card', {
  description: 'Read one Task whole: its description, comments, review, runs, activity and files, and the columns the Engine lets it move to. A Task on another board is reached by naming that board.',
  inputSchema: { company: companySlug, card: taskId, board: boardId },
 }, async ({ company, card, board }) => {
  const gated = await gate(company, readsOne, 'read a Task');
  if (gated.refusal) return gated.refusal;
  const chosen = await boardIn(gated.place.id, board);
  if (chosen.refusal) return chosen.refusal;
  const read = await readCompanyCard(db, { company: gated.place.id, card, me: person, board: chosen.board });
  if (read.state === 'found') return text({ card: read.card, columns: read.columns.map(({ key, label }: { key: string; label: string }) => ({ key, label })), manual: read.manual });
  return refusalOf(read.state === 'refused' ? 'unreachable' : read.state);
 });

 server.registerTool('make_card', {
  description: 'Make a Task on the Kanban board (the default one, or the one named in `board`), given to one Agent picked for this person (from list_agents) so it starts, or to nobody. A Task has no Member Assignee and no publishing date. Answers the new Task\'s id.',
  inputSchema: {
   company: companySlug,
   board: boardId,
   title: z.string().min(1).max(500).describe('The Task\'s title.'),
   description: z.string().max(20000).optional().describe('What the Agent should do, in words.'),
   agent: z.string().optional().describe('The Agent id from list_agents; leave it out to give the Task to nobody.'),
   line: z.string().nullable().optional().describe('The Business line\'s slug from read_board; null or absent for the whole Company.'),
   key: z.string().uuid().optional().describe('A fresh UUID of your own for this request: sending the same request again with it never makes a second Task.'),
  },
 }, async ({ company, board, title, description, agent, line, key }) => {
  const gated = await gate(company, make, 'make a Task');
  if (gated.refusal) return gated.refusal;
  const chosen = await boardIn(gated.place.id, board);
  if (chosen.refusal) return chosen.refusal;
  if (agent !== undefined && !isUuid(agent)) return refusalOf('assigneeInvalid');
  // The Task's own Activity row (log_kanban_card_made, written by the module as for a browser make) names the assistant.
  const via = await assistant();
  if (!via) return failure('The assistant\'s own name could not be read. Sign in again to reconnect it.');
  const made = await makeCompanyCard(db, { company: gated.place.id, board: chosen.board, person, key: key ?? randomUUID(), title, description: description ?? '', assignee: agent ? `agent:${agent}` : null, line: line ?? null, via: assistantMarkName(via) });
  if (made.state === 'made') return text({ card: made.id });
  if (made.state === 'alreadyMade') return failure(`${reasons.alreadyMade} (${made.id})`);
  return refusalOf(made.state);
 });

 server.registerTool('move_card', {
  description: 'Move a Task to another column of the Kanban board, by the column key read_board lists. The agent engine decides which moves a person may make; a move it refuses says so. A Task on another board is reached by naming that board.',
  inputSchema: { company: companySlug, card: taskId, board: boardId, column: z.string().min(1).describe('The column key from read_board.') },
 }, async ({ company, card, board, column }) => {
  const gated = await gate(company, edit, 'move a Task');
  if (gated.refusal) return gated.refusal;
  const chosen = await boardIn(gated.place.id, board);
  if (chosen.refusal) return chosen.refusal;
  const found = await reached(gated.place.id, card, chosen.board);
  if (found.refusal) return found.refusal;
  const changed = await changeCompanyCard(db, { company: gated.place.id, person, card, change: { column }, board: chosen.board });
  if (changed.state !== 'changed') return refusalOf(changed.state, 'why' in changed ? changed.why : undefined);
  // A Task already in that column was not moved, so there is no act to record.
  if (!('same' in changed)) await logged(gated.place.id, card, 'moved', found.agent);
  return text({ card, column });
 });

 server.registerTool('change_card', {
  description: 'Change a Task\'s title, description or Business line, whichever are sent. A Task has no publishing date. A Task on another board is reached by naming that board.',
  inputSchema: {
   company: companySlug,
   card: taskId,
   board: boardId,
   title: z.string().min(1).max(500).optional().describe('The new title.'),
   description: z.string().max(20000).optional().describe('The new description, whole.'),
   line: z.string().nullable().optional().describe('The Business line\'s slug from read_board; null for the whole Company.'),
  },
 }, async ({ company, card, board, title, description, line }) => {
  if (title === undefined && description === undefined && line === undefined) return failure('Send at least one of title, description or line to change.');
  const gated = await gate(company, edit, 'change a Task');
  if (gated.refusal) return gated.refusal;
  const chosen = await boardIn(gated.place.id, board);
  if (chosen.refusal) return chosen.refusal;
  const found = await reached(gated.place.id, card, chosen.board);
  if (found.refusal) return found.refusal;
  // Each field is its own change on the Engine, made from what the Card read as now, so another person's edit of a field
  // not sent here is never written over.
  const changes = [
   ...(title === undefined || title.trim() === found.task.title ? [] : [{ title, was: found.task.title }]),
   ...(description === undefined || description === found.task.body ? [] : [{ description, was: found.task.body }]),
   ...(line === undefined ? [] : [{ line }]),
  ];
  // Only a field that really differed is an act: one already holding the value sent changes nothing and logs nothing.
  let didChange = false;
  for (const change of changes) {
   const changed = await changeCompanyCard(db, { company: gated.place.id, person, card, change, board: chosen.board });
   if (changed.state !== 'changed') {
    // A field that went through before the refusal is still an act, and is logged.
    if (didChange) await logged(gated.place.id, card, 'changed', found.agent);
    return refusalOf(changed.state, 'why' in changed ? changed.why : undefined);
   }
   if (!('same' in changed)) didChange = true;
  }
  if (didChange) await logged(gated.place.id, card, 'changed', found.agent);
  return text({ card, changed: Object.entries({ title, description, line }).filter(([, value]) => value !== undefined).map(([field]) => field) });
 });

 /** An act on one Task that the browser's module decides alone: the Role, the Task this person may reach, the module's own
  * answer, and on success the one log row. `done` is the module's state that means it went through. */
 async function onCard(slug: string, card: string, board: string | undefined, gated: Gate, doing: string, act: Act, done: string,
  run: (company: string, board: string) => Promise<{ state: string; commented?: true }>) {
  const allowed = await gate(slug, gated, doing);
  if (allowed.refusal) return allowed.refusal;
  const chosen = await boardIn(allowed.place.id, board);
  if (chosen.refusal) return chosen.refusal;
  const found = await reached(allowed.place.id, card, chosen.board);
  if (found.refusal) return found.refusal;
  const answer = await run(allowed.place.id, chosen.board);
  if (answer.state !== done) {
   // A send-back whose reason was saved but whose move was refused: the comment stands, so its row says whose it is.
   if (answer.commented) await logged(allowed.place.id, card, 'commented', found.agent);
   return refusalOf(answer.state);
  }
  await logged(allowed.place.id, card, act, found.agent);
  return text({ card });
 }

 server.registerTool('comment_card', {
  description: 'Comment on a Task under this person\'s name, so its Agent reads the note on its next run. A Task on another board is reached by naming that board.',
  inputSchema: { company: companySlug, card: taskId, board: boardId, comment: z.string().min(1).describe('The comment.') },
 }, ({ company, card, board, comment: body }) => onCard(company, card, board, comment, 'comment on a Task', 'commented', 'commented',
  (id, slug) => commentOnCard(db, { company: id, person, card, body, board: slug })));

 server.registerTool('stop_card', {
  description: 'Stop the Agent working a Task now. The Task stays held until continue_card lets it go on. A Task on another board is reached by naming that board.',
  inputSchema: { company: companySlug, card: taskId, board: boardId },
 }, ({ company, card, board }) => onCard(company, card, board, run, 'stop a Task', 'stopped', 'stopped', (id, slug) => stopCard(db, { company: id, person, card, board: slug })));

 server.registerTool('continue_card', {
  description: 'Let a Task that stopped (after two failures, or stopped by a person) go on: the Agent tries it again now. A Task on another board is reached by naming that board.',
  inputSchema: { company: companySlug, card: taskId, board: boardId },
 }, ({ company, card, board }) => onCard(company, card, board, run, 'continue a Task', 'continued', 'continued', (id, slug) => continueCard(db, { company: id, person, card, board: slug })));

 server.registerTool('pass_card', {
  description: 'Pass a Task that waits on a review: it is done, with its Agent\'s summary and a line naming this person. For a Member who may write. A Task on another board is reached by naming that board.',
  inputSchema: { company: companySlug, card: taskId, board: boardId },
 }, ({ company, card, board }) => onCard(company, card, board, review, 'pass a Task in review', 'passed', 'passed', (id, slug) => passCard(db, { company: id, person, card, board: slug })));

 server.registerTool('send_back_card', {
  description: 'Send a Task that waits on a review back to its Agent with the reason, which is a comment under this person\'s name the Agent reads at once. For a Member who may write.',
  inputSchema: { company: companySlug, card: taskId, board: boardId, reason: z.string().min(1).describe('What should change.') },
 }, ({ company, card, board, reason }) => onCard(company, card, board, review, 'send a Task back from review', 'sent_back', 'sentBack', (id, slug) => sendBackCard(db, { company: id, person, card, reason, board: slug })));
}
