import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inEdgeBand, scrollAxes, chatPlace, placeOrder, placeChanges, canMove, canDrop, columnOfCard, columnText, cardSymbol, moveTarget, refusalKey, handMoves, waitsOn, waitsOnReader, undoTarget } from '../lib/board-columns.mjs';

// The Engine's own workflow (#2154): its eight columns in its order, each with its label, and its manual move allow-list
// (hermes_cli/kanban_workflow.py DEFAULT_WORKFLOW, as GET /workflow answers it). No test here writes a second copy of it.
const workflow = {
 columns: [
  { key: 'triage', label: 'Triage', icon: '◇', dragTarget: true },
  { key: 'todo', label: 'Todo', icon: '◻', dragTarget: true },
  { key: 'scheduled', label: 'Scheduled', icon: '⏱', dragTarget: false },
  { key: 'ready', label: 'Ready', icon: '▶', dragTarget: true },
  { key: 'running', label: 'Running', icon: '●', dragTarget: false },
  { key: 'blocked', label: 'Blocked', icon: '⊘', dragTarget: true },
  { key: 'review', label: 'Review', icon: '◎', dragTarget: false },
  { key: 'done', label: 'Done', icon: '✓', dragTarget: true },
 ],
 manual: {
  triage: ['todo', 'ready'], todo: ['triage', 'scheduled', 'ready'], scheduled: ['triage', 'todo', 'ready'],
  ready: ['triage', 'todo', 'scheduled', 'blocked', 'review', 'done'], running: ['triage', 'todo', 'scheduled', 'ready', 'blocked', 'review', 'done'],
  blocked: ['triage', 'todo', 'scheduled', 'ready', 'done'], review: ['triage', 'todo', 'ready', 'done'], done: ['triage', 'todo', 'ready'],
  archived: ['triage', 'todo', 'ready'],
 },
 archived: 'archived',
};

test('a waiting row of a chat opens its Conversation, and one of no chat opens nothing', () => {
 assert.equal(chatPlace('rs', { kind: 'agent_key', id: 9, conversation_id: 'c-1' }), '/c/rs/conversations/c-1');
 assert.equal(chatPlace('rs', { kind: 'approval', id: 2, conversation_id: null }), null);
});

test('a place before a Task or at the column\'s end gives the column\'s new order, and a drop on its own place changes nothing', () => {
 assert.deepEqual(placeOrder([1, 2, 3], 3, null), [1, 2, 3]);
 assert.deepEqual(placeOrder([1, 2, 3], 3, 1), [3, 1, 2], 'carried to the top');
 assert.deepEqual(placeOrder([1, 2, 3], 1, 3), [2, 1, 3], 'carried above the last Task');
 assert.deepEqual(placeOrder([1, 2, 3], 1, 2), [1, 2, 3], 'a drop on its own place');
 assert.deepEqual(placeOrder([1, 2, 3, 4], 4, 2), [1, 4, 2, 3], 'into the middle');
 assert.equal(placeChanges([1, 2, 3], 1, 2), false);
 assert.equal(placeChanges([1, 2, 3], 3, null), false);
 assert.equal(placeChanges([1, 2, 3], 1, null), true);
 assert.equal(placeChanges([1, 2, 3], 2, 1), true);
});

test('a drag scrolls a box by itself only while the finger is in the box\'s own edge bands', () => {
 const board = { left: 0, right: 390, top: 400, bottom: 900, width: 390, height: 500 };
 assert.equal(inEdgeBand(board, { x: 200, y: 650 }), false);
 assert.equal(inEdgeBand(board, { x: 296, y: 520 }), false);
 assert.equal(inEdgeBand(board, { x: 313, y: 650 }), true);
 assert.equal(inEdgeBand(board, { x: 77, y: 650 }), true);
 assert.equal(inEdgeBand(board, { x: 200, y: 499 }), true);
 assert.equal(inEdgeBand(board, { x: 200, y: 801 }), true);
 assert.equal(inEdgeBand(board, { x: 420, y: 650 }), true);
 // The board scrolls only sideways, so its top and bottom bands do not count, and a list that scrolls only down not its sides.
 assert.equal(inEdgeBand(board, { x: 200, y: 450 }, { x: true, y: false }), false);
 assert.equal(inEdgeBand(board, { x: 330, y: 450 }, { x: true, y: false }), true);
 assert.equal(inEdgeBand(board, { x: 20, y: 650 }, { x: false, y: true }), false);
 assert.equal(inEdgeBand(board, { x: 20, y: 850 }, { x: false, y: true }), true);
});

test('a box scrolls by itself on the axis it has room to scroll, not on the axis it merely spills over', () => {
 // The board runs sideways; a pixel of spill downward must not hand a held Task the downward axis (#249).
 const sideways = scrollAxes({ x: 1286, y: 1 });
 assert.deepEqual(sideways, { x: true, y: false });
 const board = { left: 0, right: 390, top: 400, bottom: 900, width: 390, height: 500 };
 assert.equal(inEdgeBand(board, { x: 200, y: 499 }, sideways), false, 'the top band of a box that scrolls sideways');
 assert.equal(inEdgeBand(board, { x: 330, y: 650 }, sideways), true, 'its own side band');
 assert.deepEqual(scrollAxes({ x: 0, y: 360 }), { x: false, y: true });
 assert.deepEqual(scrollAxes({ x: 240, y: 360 }), { x: false, y: true });
 assert.deepEqual(scrollAxes({ x: 0, y: 0 }), { x: false, y: false });
 assert.deepEqual(scrollAxes({ x: -2, y: 0 }), { x: false, y: false }, 'past the edge is no room');
 assert.deepEqual(scrollAxes({ x: 40, y: 40 }), { x: true, y: true }, 'equal room on both axes scrolls on both');
});

// #2154: the columns, their order, their labels and the moves a person may ask for are the Engine's own workflow.
test('a Task is on the column its Engine status names, and on none when the workflow has no such column', () => {
 assert.equal(columnOfCard(workflow, { status: 'ready' }), 'ready');
 assert.equal(columnOfCard(workflow, { status: 'blocked' }), 'blocked');
 assert.equal(columnOfCard(workflow, { status: 'archived' }), null);
 assert.equal(columnOfCard(workflow, { status: 'something-new' }), null);
 assert.equal(columnOfCard(null, { status: 'ready' }), null);
});

test('a move is the Engine\'s own manual allow-list: Review to Ready reopens, Blocked or Scheduled to Ready unblocks, In progress is never asked', () => {
 assert.equal(canMove(workflow, 'review', 'ready'), true, 'leaving Review reopens');
 assert.equal(canMove(workflow, 'review', 'done'), true, 'a review is passed');
 assert.equal(canMove(workflow, 'blocked', 'ready'), true, 'Blocked to Ready unblocks');
 assert.equal(canMove(workflow, 'scheduled', 'ready'), true, 'Scheduled to Ready unblocks');
 assert.equal(canMove(workflow, 'todo', 'scheduled'), true);
 assert.equal(canMove(workflow, 'triage', 'done'), false);
 for (const from of workflow.columns.map(column => column.key)) assert.equal(canMove(workflow, from, 'running'), false, `into In progress from ${from}`);
 assert.equal(canMove(workflow, 'ready', 'ready'), false, 'a move to its own column changes nothing');
 assert.equal(canMove(null, 'ready', 'done'), false);
});

test('a column\'s name is the Engine\'s label, or its key when the workflow has no such column', () => {
 assert.equal(columnText(workflow, 'ready'), 'Ready');
 assert.equal(columnText(workflow, 'a-new-column'), 'a-new-column', 'a column the workflow lacks keeps its key');
 assert.equal(columnText({ ...workflow, columns: [...workflow.columns, { key: 'a-new-column', label: 'A new column', icon: '', dragTarget: true }] }, 'a-new-column'), 'A new column');
});

test('the board drops a Task only where the workflow offers a drag target, though the Task window may move it further', () => {
 assert.equal(canDrop(workflow, 'ready', 'done'), true);
 assert.equal(canDrop(workflow, 'ready', 'blocked'), true);
 // The Engine takes these from Ready, but its workflow offers them no drag target: they go by a verb of their own.
 assert.equal(canDrop(workflow, 'ready', 'scheduled'), false, 'Scheduled is a person’s park in the Task window');
 assert.equal(canDrop(workflow, 'ready', 'review'), false, 'Review asks a reviewer, from the Task window');
 assert.equal(canMove(workflow, 'ready', 'scheduled'), true, 'the Task window’s status menu still schedules');
 assert.equal(canMove(workflow, 'ready', 'review'), true, 'and still asks for review');
 assert.equal(canDrop(workflow, 'todo', 'running'), false, 'Running goes by itself');
 assert.equal(canDrop(workflow, 'todo', 'done'), false, 'Done is no move a Todo Task is allowed');
 assert.equal(canDrop(null, 'todo', 'ready'), false);
});

test('Shift with the arrow moves a Task to the next column the workflow takes it into, past one it does not', () => {
 // Left to right in English: Triage, Todo, Scheduled, Ready, Running, Blocked, Review, Done.
 assert.equal(moveTarget(workflow, 'triage', 'ArrowRight'), 'todo');
 assert.equal(moveTarget(workflow, 'todo', 'ArrowRight'), 'ready', 'past Scheduled, which is no drop target');
 assert.equal(moveTarget(workflow, 'scheduled', 'ArrowRight'), 'ready');
 assert.equal(moveTarget(workflow, 'ready', 'ArrowRight'), 'blocked', 'past Running, which no person moves into');
 assert.equal(moveTarget(workflow, 'done', 'ArrowRight'), null);
 assert.equal(moveTarget(workflow, 'blocked', 'ArrowLeft'), 'ready', 'past Running');
 assert.equal(moveTarget(workflow, 'review', 'ArrowLeft'), 'ready', 'leaving Review reopens');
 assert.equal(moveTarget(workflow, 'planned', 'ArrowUp'), null);
});

test('a refused move says why: a column the Engine moves a Task into itself, one the Task window reaches, or the Engine did not take it', () => {
 assert.equal(refusalKey(workflow, 'todo', 'running'), 'cardMoveOwn');
 assert.equal(refusalKey(workflow, 'ready', 'scheduled'), 'cardMoveWindow');
 assert.equal(refusalKey(workflow, 'ready', 'review'), 'cardMoveWindow');
 assert.equal(refusalKey(workflow, 'ready', 'done'), 'cardMoveRefused');
 assert.equal(refusalKey(null, 'todo', 'running'), 'cardMoveRefused');
});

test('a Task\'s symbol says what it is doing: working now, a question, a review, stopped after failures, stopped, waiting for other Tasks', () => {
 assert.deepEqual(cardSymbol({ status: 'running', failures: 0, parents: 0 }), { kind: 'working' });
 // Parked where the dispatcher does not start it (#838): a person's Stop, or an Agent that set its Task aside.
 assert.deepEqual(cardSymbol({ status: 'scheduled', failures: 0, parents: 0, stopped: true }), { kind: 'stopped' });
 // A Task its Agent scheduled for later, or one the Engine does not say a person stopped, is not stopped (#906).
 assert.deepEqual(cardSymbol({ status: 'scheduled', failures: 0, parents: 0, stopped: false }), { kind: 'scheduled' });
 assert.deepEqual(cardSymbol({ status: 'blocked', failures: 0, parents: 0 }), { kind: 'question' });
 assert.deepEqual(cardSymbol({ status: 'blocked', failures: 1, parents: 0 }), { kind: 'question' });
 assert.deepEqual(cardSymbol({ status: 'blocked', failures: 2, parents: 0 }), { kind: 'failed' });
 assert.deepEqual(cardSymbol({ status: 'review', failures: 0, parents: 0 }), { kind: 'review' });
 assert.deepEqual(cardSymbol({ status: 'todo', failures: 0, parents: 1 }), { kind: 'waits', count: 1 });
 assert.deepEqual(cardSymbol({ status: 'todo', failures: 0, parents: 3 }), { kind: 'waits', count: 3 });
 for (const status of ['triage', 'todo', 'ready', 'done']) assert.equal(cardSymbol({ status, failures: 0, parents: 0 }), null, status);
 // A Task that already started is no longer waiting for its parents, whatever links it keeps.
 assert.deepEqual(cardSymbol({ status: 'running', failures: 0, parents: 2 }), { kind: 'working' });
});

// #1883: an Agent that stops on the same question again is routed by the Engine to `triage` "for a human"
// (kanban_db.py _route_block, `block_loop_detected`): the Task still waits on a person, as a question does.
test('a Task the Engine handed to a person after its Agent asked again is a question, and waits on them', () => {
 assert.deepEqual(cardSymbol({ status: 'triage', failures: 0, parents: 0, blockLoop: true }), { kind: 'question' });
 assert.equal(cardSymbol({ status: 'triage', failures: 0, parents: 0, blockLoop: false }), null);
 const members = new Set(['mona', 'omar']);
 assert.deepEqual(waitsOn({ status: 'triage', blockLoop: true, maker: 'omar' }, members), { writers: true });
 assert.deepEqual(waitsOn({ status: 'triage', blockLoop: true, maker: null }, members), { writers: true });
 assert.equal(waitsOn({ status: 'triage', blockLoop: false, maker: 'omar' }, members), null);
});

// Spec #831 (#841; ADR 0050 items 5 and 6): what waits on whom is worked out from the board read. An Agent's question
// waits on everyone who may answer it, every Member who may write (#3705, CRITIQUE Fix 2), as a review does (#3678); a
// Task stopped after repeated failures waits on the person who made it, else every Administrator and Manager. A Task is
// given to an Agent only, so a Task moving by itself waits on no one. A person who is no longer a Member is waited on by nobody.
test('a question and a review wait on every Member who may answer them; a failed Task on its maker, else the Administrators and Managers; nothing else waits', () => {
 const members = new Set(['mona', 'omar', 'sara', 'vic']);
 const failed = { status: 'blocked', failures: 2, maker: null };
 assert.deepEqual(waitsOn({ ...failed, maker: 'mona' }, members), { person: 'mona' });
 assert.deepEqual(waitsOn(failed, members), { leads: true });
 // A former Member is waited on by nobody: the failed Task goes to the next in line.
 assert.deepEqual(waitsOn({ ...failed, maker: 'gone' }, members), { leads: true });
 for (const card of [{ status: 'blocked', maker: 'mona' }, { status: 'blocked', failures: 1, maker: null }, { status: 'review', maker: 'mona' }, { status: 'review', maker: null }])
  assert.deepEqual(waitsOn(card, members), { writers: true });
 // A Task the Engine handed to a person after its Agent asked again (triage, blockLoop) waits as a question does.
 assert.deepEqual(waitsOn({ status: 'triage', maker: 'mona', blockLoop: true }, members), { writers: true });
 for (const status of ['triage', 'todo', 'scheduled', 'ready', 'running'])
  assert.equal(waitsOn({ status, maker: 'omar' }, members), null, status);
 for (const status of ['done', 'archived']) assert.equal(waitsOn({ status, maker: 'omar' }, members), null, status);
});

test('a Task waits on the reader when it waits on them by name, on the Administrators and Managers and they are one, or on the Members who may write and they are one', () => {
 assert.equal(waitsOnReader({ person: 'mona' }, { me: 'mona', role: 'contributor' }), true);
 assert.equal(waitsOnReader({ person: 'mona' }, { me: 'omar', role: 'owner' }), false);
 for (const [role, mine] of [['owner', true], ['manager', true], ['contributor', false], ['viewer', false], [null, false]])
  assert.equal(waitsOnReader({ leads: true }, { me: 'x', role }), mine, String(role));
 // #3678 (ADR 0050 item 6): a review waits on every Member who may write, a Contributor included, never on a Viewer.
 for (const [role, mine] of [['owner', true], ['manager', true], ['contributor', true], ['viewer', false], [null, false]])
  assert.equal(waitsOnReader(waitsOn({ status: 'review', maker: 'omar' }, new Set(['omar'])), { me: 'x', role }), mine, String(role));
 // #3705: an Agent's question reaches the Inbox of every Member who may answer it, never a Viewer's.
 for (const [role, mine] of [['owner', true], ['manager', true], ['contributor', true], ['viewer', false], [null, false]])
  assert.equal(waitsOnReader(waitsOn({ status: 'blocked', failures: 0, maker: 'omar' }, new Set(['omar'])), { me: 'x', role }), mine, String(role));
 assert.equal(waitsOnReader(null, { me: 'mona', role: 'owner' }), false);
});

// #3705: each act of the Task window is told with Undo, which asks for the column the Task left, by the Engine's own
// manual allow-list. Running is the dispatcher's: a Task taken out of it goes back to Ready, where its Agent picks it up
// again. A column the Engine lets no one move back to has no Undo.
test('Undo of a window act asks for the column the Task left, or Ready for Running, where the Engine allows it', () => {
 const workflow = { columns: [], manual: { triage: ['todo', 'ready'], todo: ['triage', 'ready'], ready: ['triage', 'todo', 'blocked', 'done'], running: ['triage', 'ready', 'blocked', 'done'], blocked: ['triage', 'ready', 'done'], done: ['triage', 'todo', 'ready'] }, archived: 'archived' };
 assert.equal(undoTarget(workflow, 'blocked', 'ready'), 'ready');
 assert.equal(undoTarget(workflow, 'todo', 'triage'), 'triage');
 assert.equal(undoTarget(workflow, 'blocked', 'running'), 'ready');
 assert.equal(undoTarget(workflow, 'done', 'running'), 'ready');
 assert.equal(undoTarget(workflow, 'done', 'blocked'), null);
 assert.equal(undoTarget(workflow, 'ready', 'ready'), null);
 assert.equal(undoTarget(null, 'ready', 'blocked'), null);
});

// #4908: the right-click menu and the selection bar offer every move the Engine takes by hand, and no other.
test('the moves offered by hand are the Engine\'s own for the Tasks chosen, in its column order, each by the name a person knows it by (#4908)', () => {
 const offered = (...columns) => handMoves(workflow, columns).map(({ to, act }) => `${act} ${to}`);
 assert.deepEqual(offered('ready'), ['move triage', 'move todo', 'move scheduled', 'block blocked', 'move review', 'complete done']);
 assert.deepEqual(offered('todo'), ['move triage', 'move scheduled', 'move ready']);
 // Taking a blocked Task to Ready is Unblock, as the Task window names it.
 assert.deepEqual(offered('blocked'), ['move triage', 'move todo', 'move scheduled', 'unblock ready', 'complete done']);
 // Several Tasks: each move that at least one of them may make; Ready is Unblock only while no other Task could go there.
 assert.deepEqual(offered('ready', 'todo', 'ready'), ['move triage', 'move todo', 'move scheduled', 'move ready', 'block blocked', 'move review', 'complete done']);
 assert.deepEqual(offered('ready', 'blocked').filter(move => move.endsWith('ready')), ['unblock ready']);
 assert.deepEqual(offered('todo', 'blocked').filter(move => move.endsWith('ready')), ['move ready']);
 // A column the workflow lists no move from, and a board whose workflow is not read, offer none.
 assert.deepEqual(offered('a column of tomorrow'), []);
 assert.deepEqual(handMoves(null, ['ready']), []);
});
