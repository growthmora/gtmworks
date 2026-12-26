import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agreementOf } from '../lib/whiteboards/agreement.mjs';
import { cameBack, unreadUnder, workUnder } from '../lib/whiteboards/came-back.mjs';
import { branches, opened, play } from '../lib/whiteboards/doc.mjs';

// #5243 (ADR 0096): which Decision finished work came back to, and whether that Decision then needs a look, worked out from the work as it is
// read now. What the work says is lib/whiteboards/works.mjs's (whiteboard-works.test.mjs).
const id = (/** @type {number} */ at) => `00000000-0000-4000-8000-${String(at).padStart(12, '0')}`; const [root, strategy, decision, work, inner, deep, second] = [0, 1, 2, 3, 4, 5, 6].map(id);
const omar = '20000000-0000-4000-8000-000000000001'; const today = '2026-12-27'; const at = (/** @type {string} */ time) => Date.parse(`2026-12-26T${time}Z`);
const agreed = (more = {}) => ({ id: 7, how: 'agreed', by: omar, at: '2026-12-26T10:00:00Z', owner: omar, look: '2027-03-26', ...more });
const node = (/** @type {string} */ id, /** @type {string|null} */ parent, /** @type {object} */ data, /** @type {any} */ marks) => ({ id, seq: 1, kind: 'topic', parent, rank: 1, x: null, y: null, data, ...marks ? { marks } : {} });
/** A Strategy with an agreed Decision under it, whose Work is a Task, and which has another agreed Decision under it with a Task of its own. */
const board = (marks = [agreed()], more = /** @type {any[]} */ ([])) => opened(/** @type {any} */({ board: { id: 'b', root, seq: 5 }, items: [node(root, null, { title: 'Plan' }), node(strategy, root, { title: 'Schools', level: 'strategy' }, [agreed()]), node(decision, strategy, { title: 'Private first', level: 'decision' }, marks),
 node(work, decision, { title: 'Call ten', level: 'work', join: 'task:default:t_a' }), node(inner, decision, { title: 'By phone', level: 'decision' }, [agreed()]), node(deep, inner, { title: 'Ask', join: 'task:default:t_b' }), ...more] }));
const done = (/** @type {number|undefined} */ at, more = {}) => ({ state: 'found', title: 'T', status: 'Done', done: true, who: [], ...at ? { at } : {}, ...more });
const going = (status = 'Running', more = {}) => ({ state: 'found', title: 'T', status, done: false, who: [], ...more });
const now = (/** @type {any} */ state, /** @type {any} */ works, of = decision) => { const { state: is, day, back } = /** @type {any} */(agreementOf(state.things.get(of), today, cameBack(state, works).get(of))); return [is, day, back.map((/** @type {any} */ one) => one.join)]; };

test('a Task finished before the Decision was last agreed to marks nothing; one finished after does, Keep it takes the mark away, and a Task finished later brings it back', () => {
 const later = [node(second, decision, { title: 'Visit', join: 'task:default:t_c' })];
 assert.deepEqual(now(board(), { 'task:default:t_a': done(at('09:59:59')) }), ['agreed', false, []]);
 assert.deepEqual(now(board(), { 'task:default:t_a': done(at('10:00:01')) }), ['look', false, ['task:default:t_a']]);
 const kept = board([agreed({ id: 8, how: 'kept', at: '2026-12-26T11:00:00Z' }), agreed()], later); assert.deepEqual(now(kept, { 'task:default:t_a': done(at('10:00:01')), 'task:default:t_c': going() }), ['agreed', false, []]);
 assert.deepEqual(now(kept, { 'task:default:t_a': done(at('10:00:01')), 'task:default:t_c': done(at('11:00:01')) }), ['look', false, ['task:default:t_c']]);
 // One mark however many, the latest first, and its day may have come too.
 assert.deepEqual(now(board([agreed({ look: today })], later), { 'task:default:t_a': done(at('12:00:00')), 'task:default:t_c': done(at('13:00:00')) }), ['look', true, ['task:default:t_c', 'task:default:t_a']]);
});

test('a Task taken out of Done takes its mark away; one that failed, is blocked, was archived, is gone or whose end nobody can say marks nothing', () => {
 for (const work of [going(), going('Blocked'), going('Blocked', { failed: true }), { state: 'gone', archived: true }, { state: 'gone' }, { state: 'closed' }, { state: 'off' }, { state: 'unread' }, done(undefined)]) assert.deepEqual(now(board(), { 'task:default:t_a': work }), ['agreed', false, []], JSON.stringify(work));
 // It came back, and this person may not read it; or it was read before and cannot be now.
 for (const state of ['closed', 'unread']) assert.equal(now(board(), { 'task:default:t_a': { state, done: true, at: at('12:00:00') } })[0], 'look', state);
});

test('work marks the nearest Decision over it alone, itself when it is joined; never a Strategy or a Goal, and not a Decision nobody agreed to, changed or stopped', () => {
 const works = { 'task:default:t_b': done(at('12:00:00')) }; assert.equal(now(board(), works)[0], 'agreed'); assert.equal(now(board(), works, inner)[0], 'look'); assert.equal(now(board(), works, strategy)[0], 'agreed');
 const own = play(board(), [{ op: 'patch', id: decision, set: { data: { join: 'task:default:t_own' } } }]); assert.equal(now(own, { 'task:default:t_own': done(at('12:00:00')) })[0], 'look');
 // Only the work that is nowhere under a Decision marks nothing at all.
 const loose = board([agreed()], [node(second, strategy, { title: 'Read', join: 'task:default:t_c' })]); assert.equal(cameBack(loose, { 'task:default:t_c': done(at('12:00:00')) }).size, 0);
 const mine = { 'task:default:t_a': done(at('12:00:00')) }; assert.deepEqual(now(board([]), mine), ['proposed', false, []]); assert.deepEqual(now(play(board(), [{ op: 'patch', id: decision, set: { data: { title: 'x' } } }]), mine), ['proposed', false, []]); assert.deepEqual(now(board([agreed({ how: 'stopped' })]), mine), ['stopped', false, []]);
 // The same work stands under the Decision it is moved to.
 const moved = play(board(), [{ op: 'patch', id: work, set: { parent: inner } }]); assert.deepEqual([now(moved, mine)[0], now(moved, mine, inner)[0]], ['agreed', 'look']);
});

test('a Decision lists all that came back anywhere under it, the latest first and each once, then what is going; and says when some of it could not be read', () => {
 const state = board([agreed()], [node(second, decision, { title: 'The same', join: 'task:default:t_a' }), node(id(7), inner, { title: 'Later', join: 'card:30000000-0000-4000-8000-000000000001' }), node(id(8), inner, { title: 'Old', join: 'task:default:t_old' })]);
 const works = { 'task:default:t_a': done(at('09:00:00')), 'task:default:t_b': done(at('12:00:00')), 'card:30000000-0000-4000-8000-000000000001': done(undefined), 'task:default:t_old': { state: 'unread' } };
 const { back, going: rest } = workUnder(state, branches(state), decision, /** @type {any} */(works)); assert.deepEqual(back.map(one => [one.node, one.kind]), [[deep, 'task'], [work, 'task'], [id(7), 'card']]); assert.deepEqual(rest.map(one => one.node), [id(8)]);
 assert.deepEqual(workUnder(state, branches(state), decision, /** @type {any} */({ ...works, 'task:default:t_old': { state: 'gone', archived: true } })).going, [], 'what was archived is not going on');
 assert.deepEqual([...unreadUnder(state, /** @type {any} */(works))], [inner]); assert.equal(unreadUnder(state, {}).size, 0);
});
