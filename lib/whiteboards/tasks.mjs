import { makeCompanyCard } from '../company-board-cards.mjs';
import { companyEngine } from '../engine/handle.mjs';
import { oneAtATime } from '../one-at-a-time.mjs';
import { isUuid } from '../uuid.mjs';
import { joinRead, joinTask } from './joins.mjs';
import { applyChange, readBoard } from './server.mjs';
import { taskKeyOf } from './task-key.mjs';
import { mostWorks } from './works.mjs';

// One node of a whiteboard made into a Task (#5149), as the window that makes a whole branch asks for each in turn
// (./branch-tasks.mjs says which, and which waits for which). The Task is made as the Kanban board's own form makes one, under the
// person's own right, and the order is the Engine's own links, written with the Task. The whiteboard keeps the join alone.
//
// Never twice: the board is read before the Task is made, one request for a node at a time, and the key sent to the Engine is the
// node's own, so a request whose answer was lost finds the Task it had made. The Engine looks a key up before it takes its lock,
// so two at once could each make one: they stand in one queue here, in the install's one app process.
/** @typedef {import('./doc.mjs').Answer} Answer */
/** `joined`: the node had its work before this. `before`: a node it waits for has no Task on this Kanban board. `notJoined`: made, and
 * the board could not be told; the same request again joins it.
 * @typedef {{state:'made'|'joined',answer:Answer}|{state:'refused',error:any}|{state:'gone'|'before'|'readOnly'|'notJoined'|Exclude<Awaited<ReturnType<typeof makeCompanyCard>>['state'],'made'|'alreadyMade'>}} Made */

const turn = oneAtATime(); /** The statuses of a Task whose work has begun. @type {Set<string>} */ const begun = new Set(['running', 'review', 'done', 'archived']);

/** The board as this person may change it, and a node of its mind map on it that may become a Task: any but the central topic.
 * @param {any} db @param {{company:string,board:string,node:string}} asked */
async function nodeOn(db, { company, board, node }) {
 const read = await readBoard(db, board); if ('error' in read) return { error: read.error }; const { answer } = read;
 if (answer.board.company !== company) return { state: /** @type {const} */ ('gone') }; if (!answer.board.edits) return { state: /** @type {const} */ ('readOnly') };
 const things = new Map(answer.items.flatMap(item => 'removed' in item ? [] : [[item.id, item]])); const thing = things.get(node); if (!thing) return { state: /** @type {const} */ ('gone') };
 return thing.kind === 'topic' && node !== answer.board.root ? { answer, things, thing } : { state: /** @type {const} */ ('invalid') };
}

/** The key the Kanban board's own form sends for a node (#5425), read off the board as it is now: the one a branch's window and an Agent use.
 * @param {any} db the signed-in person's own session @param {{company:string,board:unknown,node:unknown}} asked @returns {Promise<{key:string}|{error:any}|{state:'invalid'|'gone'|'readOnly'}>} */
export async function nodeTaskKey(db, { company, board, node }) {
 if (!isUuid(board) || !isUuid(node)) return { state: 'invalid' }; const found = await nodeOn(db, { company, board, node: node.toLowerCase() });
 return found.thing ? { key: taskKeyOf(found.answer.board.id, found.thing) } : 'error' in found ? { error: found.error } : { state: found.state };
}

/** @param {any} db the signed-in person's own session
 * @param {{company:string,person:string,board:string,kanban:string,node:unknown,after:unknown,title:unknown,description:unknown,assignee:unknown,line:unknown,since:number}} asked `after`: the nodes whose Tasks it waits for
 * @param {{store?:any}} [server] as makeCompanyCard's @returns {Promise<Made>} */
export async function makeNodeTask(db, asked, server = {}) {
 const { board, node, after } = asked;
 if (!isUuid(board) || !isUuid(node) || !Array.isArray(after) || after.length > mostWorks || !after.every(isUuid) || after.includes(node)) return { state: 'invalid' };
 return turn(`${board}:${node}`, () => madeOf(db, { ...asked, node, after }, server));
}

/** @param {any} db @param {Parameters<typeof makeNodeTask>[1] & {node:string,after:string[]}} asked @param {{store?:any}} server @returns {Promise<Made>} */
async function madeOf(db, { company, person, board, kanban, node, after, title, description, assignee, line, since }, server) {
 const found = await nodeOn(db, { company, board, node }); if (!found.thing) return 'error' in found ? { state: 'refused', error: found.error } : { state: found.state };
 const { answer, things, thing } = found; const joinOn = (/** @type {string} */ id) => things.get(id)?.data.join;
 if (thing.data.join) return { state: 'joined', answer: { ...answer, items: answer.items.filter(item => item.seq > since) } };
 /** @type {string[]} */ const parents = [];
 for (const id of after) { const join = joinRead(joinOn(id)); if (join?.kind !== 'task' || join.board !== kanban) return { state: 'before' }; parents.push(join.id); }

 // The key is the Kanban board's own: a Task made on one whose join could not be written, and then asked for on another, is a new one.
 const made = await makeCompanyCard(db, { company, person, key: taskKeyOf(answer.board.id, thing), title, description, assignee, line, parents, board: kanban }, { ...server, mostParents: mostWorks });
 if (made.state !== 'made' && made.state !== 'alreadyMade') return { state: made.state };
 const waits = made.state === 'alreadyMade' ? await waitsFor(db, { company, kanban, task: made.id, parents }) : 'waits'; if (waits !== 'waits') return { state: waits };
 const joined = await applyChange(db, { board, acts: [{ op: 'patch', id: node, set: { data: { join: joinTask(kanban, made.id) } } }], since });
 return 'error' in joined ? { state: 'notJoined' } : { state: 'made', answer: joined.answer };
}

/** A Task an earlier request had made waits for what this one says too. One that has begun takes no link, and needs none; any other the
 * Engine refuses to link is not joined as if it waited.
 * @param {any} db @param {{company:string,kanban:string,task:string,parents:string[]}} asked @returns {Promise<'waits'|'unreachable'|'parentInvalid'>} */
async function waitsFor(db, { company, kanban, task, parents }) {
 const engine = await companyEngine(company, { reader: db, board: kanban }); const read = await engine?.board.task(task).catch(() => null); if (!engine || read?.state !== 'found') return 'unreachable';
 const has = new Set(read.card.waitsFor.map(link => link.id));
 for (const parent of parents) {
  if (has.has(parent)) continue; const { state } = await engine.board.link({ parent, child: task }); if (state === 'linked') continue; if (state === 'unreachable') return 'unreachable';
  const now = await engine.board.task(task).catch(() => null); if (now?.state !== 'found') return 'unreachable'; if (!begun.has(now.card.status)) return 'parentInvalid';
 }
 return 'waits';
}
