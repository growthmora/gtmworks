import { roleAtLeast } from './member-roles.mjs';

// The Engine's own workflow (spec #2118, #2154; ADR 0050): the board columns in the Engine's order, each with its label,
// and the manual moves a person may ask for. gtmworks writes none of it (lib/engine/board.mjs readWorkflow): a pinned
// Engine that changes its workflow changes the board with no change here. An archived Task is on no column.
/**
 * Whether a person may ask the Engine for a move from `from` to `to`: the Engine's own manual allow-list.
 * @param {import('./engine/board.mjs').EngineWorkflow|null} workflow @param {string} from @param {string} to
 */
export const canMove = (workflow, from, to) => !!workflow && from !== to && (workflow.manual[from] ?? []).includes(to);
/**
 * Whether the board offers `to` as a place to drop a Task: a move the Engine's manual allow-list takes, into a column its
 * workflow offers as a drag target. A column a Task reaches through a verb of its own (Running, Review, a person's
 * Scheduled) is no drop target, though the Engine still takes it from the Task window's status menu.
 * @param {import('./engine/board.mjs').EngineWorkflow|null} workflow @param {string} from @param {string} to
 */
export const canDrop = (workflow, from, to) => canMove(workflow, from, to) && workflow.columns.find(column => column.key === to)?.dragTarget !== false;
/**
 * The moves a person may ask for by hand for Tasks on `columns` (#4908), in the Engine's column order: every one its manual
 * allow-list takes for at least one of them, and no other, with the name it goes by: Block, Complete, Unblock (Ready, where only
 * blocked Tasks can go there), else the column's own.
 * @param {import('./engine/board.mjs').EngineWorkflow|null} workflow @param {string[]} columns
 * @returns {{to:string,act:'block'|'complete'|'unblock'|'move'}[]}
 */
export function handMoves(workflow, columns) {
 return (workflow?.columns ?? []).flatMap(({ key: to }) => {
  const from = columns.filter(column => canMove(workflow, column, to));
  if (!from.length) return [];
  return [{ to, act: to === 'blocked' ? 'block' : to === 'done' ? 'complete' : to === 'ready' && from.every(column => column === 'blocked') ? 'unblock' : 'move' }];
 });
}
/** The column a Task is on, from its Engine status: its status when the workflow has such a column, else null.
 * @param {import('./engine/board.mjs').EngineWorkflow|null} workflow @param {{status:string}} task @returns {string|null} */
export const columnOfCard = (workflow, task) => workflow?.columns.some(column => column.key === task.status) ? task.status : null;
/**
 * Where Shift with Left or Right moves a Task on the board: the next column in the reading direction the Engine's workflow
 * takes it into as a drop target, left to right (ADR 0070); null at the end.
 * @param {import('./engine/board.mjs').EngineWorkflow|null} workflow @param {string} column @param {string} key @returns {string|null}
 */
export function moveTarget(workflow, column, key) {
 if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
 const keys = workflow?.columns.map(one => one.key) ?? [];
 const at = keys.indexOf(column);
 if (at < 0) return null;
 const step = key === 'ArrowRight' ? 1 : -1;
 for (let next = at + step; next >= 0 && next < keys.length; next += step) if (canDrop(workflow, column, keys[next])) return keys[next];
 return null;
}
/**
 * Why a move the board does not take is refused, in the board's words: a column the Engine takes the Task into but its
 * workflow offers no drop target says to move it from the Task window; a column the Engine moves a Task into itself says
 * so; any other says the Engine did not take it.
 * @param {import('./engine/board.mjs').EngineWorkflow|null} workflow @param {string} from @param {string} to @returns {string}
 */
export function refusalKey(workflow, from, to) {
 if (workflow?.columns.find(column => column.key === to)?.dragTarget !== false) return 'cardMoveRefused';
 return canMove(workflow, from, to) ? 'cardMoveWindow' : 'cardMoveOwn';
}
// The Engine's dispatcher stops a Task after this many failed Runs in a row (hermes_cli/kanban_db_dispatch.py
// DEFAULT_FAILURE_LIMIT) and blocks it: that block is no question for a person to answer. It stops one at its first try when
// another cannot help, a key refused or no such model, and at the Task's own number of tries where it has one (#5382), so
// what it did last says it (`gaveUp`, lib/engine/board.mjs), and the count alone only where that is not known.
const failureLimit = 2;
const stoppedByEngine = (/** @type {number} */ failures, /** @type {boolean|null} */ gaveUp) => gaveUp ?? failures >= failureLimit;
/**
 * The one symbol a Task shows beside its title (design-reference-card: stateKey), from what the board read says of it:
 * working now, a question, a review, stopped after failures, stopped, scheduled for later, or waiting for `count` other
 * Tasks; null for none. A Task parked where the dispatcher never starts it (`scheduled`) is stopped only when a person
 * parked it (`stopped`, #838): one its Agent scheduled for later itself (kanban_schedule), or one the Engine does not say
 * a person parked, is scheduled, and no one's Continue lets it go on (#906). `parents` counts only the Tasks it still
 * waits for (lib/engine/board.mjs).
 * A Task the Engine handed to a person after its Agent asked again is a question (inBlockLoop, `blockLoop`), and one blocked
 * because its reviewing Agent failed is work handed in that a person may decide (#5018, afterFailedReview, `reviewFailed`).
 * @param {{status:string, failures:number, parents:number, stopped?:boolean, blockLoop?:boolean, reviewFailed?:boolean, gaveUp?:boolean|null}} card
 */
export function cardSymbol({ status, failures, parents, stopped = false, blockLoop = false, reviewFailed = false, gaveUp = null }) {
 if (status === 'triage' && blockLoop) return { kind: 'question' };
 if (status === 'running') return { kind: 'working' };
 if (status === 'scheduled') return { kind: stopped ? 'stopped' : 'scheduled' };
 if (status === 'blocked' && reviewFailed) return { kind: 'reviewFailed' };
 if (status === 'blocked') return { kind: stoppedByEngine(failures, gaveUp) ? 'failed' : 'question' };
 if (status === 'review') return { kind: 'review' };
 if (status === 'todo' && parents > 0) return { kind: 'waits', count: parents };
 return null;
}
/** The Tasks Home's "Stopped tasks" counts (#1554): a person parked it, or the Engine stopped it after its Runs failed (cardSymbol). */
export const stoppedCount = cards => cards.filter(card => card.symbol?.kind === 'stopped' || card.symbol?.kind === 'failed').length;

/**
 * Whom a Task of the Engine's board waits on (spec #831, #841; ADR 0050 items 5 and 6): an Agent's question and a review on
 * everyone who may answer or decide it, every Member who may write, an Administrator, a Manager or a Contributor
 * (`writers`, #3678, #3705), so the question is in each of their Inboxes; a Task the Engine stopped after its
 * Runs failed (`blocked`, stoppedByEngine) on the person who made it, else every Administrator and
 * Manager. A Task is given to an Agent only, so a Task given to nobody and moving by itself waits on no one. Null when it
 * waits on no one. `members` holds the active Members: a former Member is waited on by nobody, and the Task goes to the
 * next in line. A Task the Engine handed to a person after its Agent asked again (blockLoop) waits as a question does, and one whose
 * reviewing Agent failed (reviewFailed) as a review does.
 * @param {{status:string, maker:string|null, blockLoop?:boolean, reviewFailed?:boolean, failures?:number, gaveUp?:boolean|null}} card @param {Set<string>} members
 * @returns {{person:string}|{leads:true}|{writers:true}|null}
 */
export function waitsOn({ status, maker, blockLoop = false, reviewFailed = false, failures = 0, gaveUp = null }, members) {
 if (status === 'review') return { writers: true };
 if (status === 'triage' && blockLoop) return { writers: true };
 if (status !== 'blocked') return null;
 if (reviewFailed || !stoppedByEngine(failures, gaveUp)) return { writers: true };
 const who = maker && members.has(maker) ? maker : null;
 return who ? { person: who } : { leads: true };
}

/**
 * Whether what a Card waits on (waitsOn) is the reader: them by name, the Administrators and Managers and they are one,
 * or the Members who may write and they are one (a Viewer never).
 * @param {{person:string}|{leads:true}|{writers:true}|null} waits @param {{me:string, role:string|null|undefined}} reader
 */
export function waitsOnReader(waits, { me, role }) {
 if (!waits) return false;
 if ('person' in waits) return waits.person === me;
 return roleAtLeast(role, 'writers' in waits ? 'contributor' : 'manager');
}

/**
 * Where a "Waiting on you" row of a chat opens: its Conversation. Null for a row of no chat. A Channel is no place since
 * Channels left (#923), and gtmworks's own cards left with their tables (#1059), so no row opens at one.
 * A question an Agent left (#5559) is answered in the Inbox, where it stands whole, so it opens there and not at its chat.
 * @param {string} slug @param {{kind:string,conversation_id:string|null}} item
 */
export function chatPlace(slug, item) {
 if (!item.conversation_id || item.kind === 'agent_question') return null;
 return `/c/${slug}/conversations/${item.conversation_id}`;
}

// The column names of the rows the Activity log kept from the old board, which still read in its words (#846), and the
// Engine's own columns (#2154). A column no catalogue names is drawn in the Engine's label, by the caller.
const columnKeys = { waiting: 'boardColWaiting', ideas: 'boardColIdeas', planned: 'boardColPlanned', progress: 'boardColProgress', live: 'boardColLive',
 triage: 'boardColTriage', todo: 'boardColTodo', scheduled: 'boardColScheduled', ready: 'boardColReady', running: 'boardColRunning', blocked: 'boardColBlocked', review: 'boardColReview', done: 'boardColDone' };
/** The message key of a column's name; null for one no catalogue names. @param {string} column @returns {string|null} */
export function columnLabel(column) {
 return columnKeys[column] ?? null;
}
/**
 * A column's name: the Engine's own label, or the column's key when the workflow does not name it.
 * @param {import('./engine/board.mjs').EngineWorkflow|null} workflow @param {string} column
 */
export function columnText(workflow, column) {
 return workflow?.columns.find(one => one.key === column)?.label ?? column;
}

/**
 * A column's order once a Card is placed above `before` (null: at the column's end), in the same column or another.
 * @param {(string|number)[]} ids the column's Cards in their drawn order, the moved Card included when it is already there
 * @param {string|number} id @param {string|number|null} before
 */
export function placeOrder(ids, id, before) {
 const rest = ids.filter(other => other !== id);
 const at = before == null ? rest.length : rest.indexOf(before);
 rest.splice(at < 0 ? rest.length : at, 0, id);
 return rest;
}

/**
 * Whether a drop would move the Card at all: a drop on the Card's own place changes nothing (design-reference: dragEnd).
 * @param {(string|number)[]} ids @param {string|number} id @param {string|number|null} before
 */
export function placeChanges(ids, id, before) {
 return placeOrder(ids, id, before).join() !== ids.join();
}

// Whether a point lies in a box's edge bands, where a drag scrolls the box by itself: within share (dnd-kit's default
// 20%) of its width from its left or right edge, or of its height from its top or bottom, or past an edge. A band counts
// only on an axis the box can scroll.
export function inEdgeBand(box, point, scrolls = { x: true, y: true }, share = 0.2) {
 const x = box.width * share, y = box.height * share;
 return (scrolls.x && (point.x <= box.left + x || point.x >= box.right - x)) || (scrolls.y && (point.y <= box.top + y || point.y >= box.bottom - y));
}

// The axes a box scrolls by itself, from how much room it has on each: the one it has more room on, both when each has
// the same room, none when it has none. dnd-kit can pair a box with a measurement taken for another box for an instant
// (#247); a box that merely spills a pixel on the other axis must not be handed that axis then (#249): the board runs
// sideways, and a finger in its spill scrolled it until this counted only the room it really has.
export function scrollAxes(room) {
 const x = Math.max(0, room.x), y = Math.max(0, room.y);
 if (x === y) return { x: x > 0, y: x > 0 };
 return { x: x > y, y: y > x };
}

/**
 * Where Undo of a Task window's act puts the Task back (#3705): the column it left, when the Engine's manual allow-list
 * lets a person move it there from where it landed; Ready for a Task taken out of Running, which only the dispatcher
 * fills, so its Agent picks it up again. Null when the Engine allows neither.
 * @param {{manual:Record<string,string[]>}|null} workflow @param {string} landed @param {string} from @returns {string|null}
 */
export function undoTarget(workflow, landed, from) {
 if (!workflow || landed === from) return null;
 const back = from === 'running' ? 'ready' : from;
 return canMove(workflow, landed, back) ? back : null;
}

/**
 * Where a Task a person's own move left in `landed` may be seen by their Undo: there, or where the Engine's dispatcher
 * alone takes it from there, which is no one's work to walk over. It promotes a Todo Task to Ready, starts a Ready one,
 * and puts a Run that failed to start or died back to Ready.
 * @param {string} landed @returns {string[]}
 */
export const undoSeen = landed => landed === 'todo' ? ['todo', 'ready', 'running'] : landed === 'ready' || landed === 'running' ? ['ready', 'running'] : [landed];
