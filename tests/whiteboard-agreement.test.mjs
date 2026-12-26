import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agreementOf, readState, sameWords } from '../lib/whiteboards/agreement.mjs';
import { dayOf } from '../lib/activity-log.mjs';
import { asked } from '../lib/whiteboards/agent-acts.mjs';
import { opened, play, proposedIn, take } from '../lib/whiteboards/doc.mjs';
import { reverse, deedOf } from '../lib/whiteboards/undo.mjs';

// #5241 (ADR 0095): what a node of a whiteboard is now (agreed, proposed, needs a look, stopped) is worked out from its words and its
// marks, and stored nowhere. The marks are the database's (supabase/tests/whiteboard_marks.sql).
const root = '00000000-0000-4000-8000-000000000000'; const goal = '00000000-0000-4000-8000-000000000001'; const omar = '20000000-0000-4000-8000-000000000001'; const mona = '20000000-0000-4000-8000-000000000002';
const head = { id: 'b', company: 'c', title: null, shared: true, grows: null, root, seq: 5, archived: false, mine: true, maker: 'Omar', edits: true, restores: false, people: { [omar]: { name: 'Omar', here: true }, [mona]: { name: 'Mona', here: false } } };
const words = { title: 'Forty schools', note: '## Why\n- [ ] Call\n- [ ] Visit', level: 'goal' };
const agreed = (more = {}) => ({ id: 7, how: 'agreed', by: omar, at: '2026-12-26T10:00:00Z', owner: omar, look: '2027-03-26', ...more });
const board = (data, marks) => opened({ board: head, items: [{ id: root, seq: 1, kind: 'topic', parent: null, rank: 0, x: null, y: null, data: { title: 'Plan' } }, { id: goal, seq: 5, kind: 'topic', parent: root, rank: 1, x: null, y: null, data, ...marks ? { marks } : {} }] });
const now = (state, day = '2026-12-27') => agreementOf(state.things.get(goal), day);
const edit = (state, data, more = {}) => play(state, [{ op: 'patch', id: goal, set: { data, ...more } }]);

test('a Goal, a Strategy and a Decision each have a state; Work, and a node with no level, have none', () => {
 for (const level of ['goal', 'strategy', 'decision']) assert.equal(now(board({ ...words, level })).state, 'proposed');
 assert.equal(now(board({ ...words, level: 'work' })), null); assert.equal(now(board({ title: 'x' })), null); assert.equal(now(board({ ...words, level: 'work' }, [agreed()])), null);
});

test('agreed means these words: another title, details or level is proposed again, and the same words back are agreed under the same name and day', () => {
 const first = board(words, [agreed()]); assert.deepEqual([now(first).state, now(first).mark.by, now(first).changed], ['agreed', omar, false]);
 for (const change of [{ title: 'Fifty schools' }, { note: '## Why\nThey stay.' }, { level: 'strategy' }]) {
  const next = edit(first, change); assert.deepEqual([now(next).state, now(next).changed], ['proposed', true]);
  const { title, note, level } = now(next).mark; assert.deepEqual({ title, note, level }, words, 'the words agreed to are kept');
  // Undo, and the same words written by hand.
  assert.deepEqual(now(play(next, reverse(next, deedOf(first, next, [{ op: 'patch', id: goal, set: { data: change } }])))), now(first)); assert.deepEqual(now(edit(next, words)), now(first));
 }
});

test('a person\'s change, an Agent\'s and a pasted text each turn it to proposed with the agreed words kept, and an Agent\'s turn taken back makes it agreed under the first name and day', () => {
 const first = board(words, [agreed()]); let made = 0; const newId = () => `e${String(made += 1).padStart(7, '0')}-0000-4000-8000-000000000000`;
 const byAgent = acts => { const { state, refused, acts: done } = asked(first, acts, { newId }); assert.deepEqual(refused, []); return { state, acts: done }; };
 const agent = byAgent([{ do: 'edit', id: goal, old: 'Call', new: 'Write to them' }]); const pasted = edit(first, { note: `${words.note}\n\nFrom the sheet:\n- 40 schools` });
 for (const next of [edit(first, { title: 'Fifty schools' }), agent.state, pasted]) { assert.deepEqual([now(next).state, now(next).changed], ['proposed', true]); assert.deepEqual({ title: now(next).mark.title, note: now(next).mark.note, level: now(next).mark.level }, words); }
 assert.deepEqual(now(play(agent.state, reverse(agent.state, deedOf(first, agent.state, agent.acts)))), now(first));
 // What an Agent writes is proposed, whoever asked; and its to-do, colour and move leave what was agreed to.
 const wrote = byAgent([{ do: 'add', to: goal, title: 'Private schools first', level: 'decision' }]).state; assert.equal(agreementOf([...wrote.things.values()].at(-1), '2026-12-27').state, 'proposed');
 assert.equal(now(byAgent([{ do: 'edit', id: goal, old: '- [ ] Call', new: '- [x] Call' }, { do: 'edit', id: goal, color: 'red' }]).state).state, 'agreed');
});

test('a to-do ticked, a move, a colour, a link and a fold leave it agreed, and a to-do whose words changed does not', () => {
 const first = board(words, [agreed()]);
 for (const change of [{ note: '## Why\n- [x] Call\n- [ ] Visit' }, { color: 'red' }, { link: 'https://example.com' }, { folded: true }]) assert.equal(now(edit(first, change)).state, 'agreed');
 assert.equal(now(play(first, [{ op: 'patch', id: goal, set: { parent: root, rank: 9, x: 4, y: 5 } }])).state, 'agreed');
 assert.equal(now(edit(first, { note: '## Why\n- [x] Call them\n- [ ] Visit' })).state, 'proposed'); assert.equal(now(edit(first, { note: '## Why\n- [ ] Call' })).state, 'proposed');
 // A box inside code is text, not a to-do; and one that was ticked when it was agreed to may be opened again.
 assert.equal(sameWords({ ...words, note: '```\n- [ ] a\n```' }, { ...words, note: '```\n- [x] a\n```' }), false); assert.equal(sameWords({ ...words, note: '1. [x] a' }, { ...words, note: '1. [ ] a' }), true);
});

test('the day it is looked at again is the reader\'s own: today needs a look and tomorrow does not, on both sides of midnight in two time zones', () => {
 const first = board(words, [agreed({ look: '2027-03-26' })]); const at = (time, zone) => now(first, dayOf(time, zone)).state;
 // Midnight in Cairo (two hours ahead of UTC that day), and in Los Angeles (seven behind).
 assert.deepEqual([at('2027-03-25T21:59:59Z', 'Africa/Cairo'), at('2027-03-25T22:00:00Z', 'Africa/Cairo')], ['agreed', 'look']);
 assert.deepEqual([at('2027-03-26T06:59:59Z', 'America/Los_Angeles'), at('2027-03-26T07:00:00Z', 'America/Los_Angeles')], ['agreed', 'look']);
 assert.deepEqual([at('2027-03-25T23:00:00Z', 'Africa/Cairo'), at('2027-03-25T23:00:00Z', 'America/Los_Angeles')], ['look', 'agreed'], 'one moment, two readers');
 assert.equal(now(edit(first, { title: 'x' }), '2028-01-01').state, 'proposed', 'words nobody agreed to have no day');
});

test('what was stopped stays stopped however its words change, until it is agreed to', () => {
 const first = board(words, [{ id: 8, how: 'stopped', by: mona, at: '2026-12-26T11:00:00Z', why: 'They will not pay' }, agreed()]);
 assert.deepEqual([now(first).state, now(first).mark.why, now(edit(first, { title: 'x' }), '2028-01-01').state], ['stopped', 'They will not pay', 'stopped']);
 assert.equal(now(take(first, { board: { ...head, seq: 6 }, items: [{ ...first.things.get(goal), seq: 6, marks: [agreed({ id: 9 }), ...first.things.get(goal).marks] }] })).state, 'agreed');
});

test('each earlier time has its own words, though those that repeat are sent once', () => {
 const first = board(words, [agreed({ id: 9, how: 'kept' }), agreed({ id: 8, title: 'Thirty schools' }), agreed({ id: 7, note: 'Old', title: undefined })]);
 assert.deepEqual(first.things.get(goal).marks.map(({ title, note, level }) => [title, note, level]), [['Forty schools', words.note, 'goal'], ['Thirty schools', words.note, 'goal'], ['Thirty schools', 'Old', 'goal']]);
 // Another change of the node leaves them as they were.
 assert.equal(edit(first, { title: 'x', note: '' }).things.get(goal).marks[0].title, 'Forty schools');
});

test('a node deleted and brought back by Undo has its own marks at once', () => {
 const first = board(words, [agreed()]); const acts = [{ op: 'remove', ids: [goal] }]; const gone = play(first, acts); assert.equal(gone.things.has(goal), false);
 assert.equal(now(play(gone, reverse(gone, deedOf(first, gone, acts)))).state, 'agreed');
});

test('the words of a state as an Agent says them', () => {
 assert.deepEqual(['Needs a look', 'look', ' AGREED ', 'proposed', 'stopped', 'open', '', null].map(readState), ['look', 'look', 'agreed', 'proposed', 'stopped', null, null, null]);
});

test('what waits for a person\'s yes is told in the order the board is read: never agreed to or changed since, and nothing agreed, stopped, or with no state (#5242)', () => {
 const id = at => `00000000-0000-4000-8000-0000000000${at}`; const node = (at, parent, rank, data, marks) => ({ id: id(at), seq: 2, kind: 'topic', parent, rank, x: null, y: null, data, ...marks ? { marks } : {} }); const { title, note, level } = words;
 const items = [{ id: root, seq: 1, kind: 'topic', parent: null, rank: 0, x: null, y: null, data: { title: 'Plan' } },
  node(25, root, 2, { title: 'Later', level: 'goal' }), node(20, root, 1, { title: 'No level' }), node(21, id(20), 2, { title: 'Under it', level: 'decision' }), node(22, id(20), 1, { title, note, level }, [agreed()]),
  node(23, id(22), 1, { title: 'List fifty', level: 'work' }), node(24, id(22), 2, { title: 'Not this', level: 'strategy' }, [agreed({ how: 'stopped' })]), node(26, id(22), 3, { title: 'Forty-five schools', note, level }, [agreed({ title, note, level })])];
 assert.deepEqual(proposedIn({ board: head, items }), [id(26), id(21), id(25)]);
});
