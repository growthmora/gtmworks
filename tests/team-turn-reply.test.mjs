import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';

const root = new URL('../', import.meta.url);
const file = url => existsSync(url) && statSync(url).isFile();
registerHooks({ resolve(specifier, context, next) {
 const base = specifier.startsWith('@/') ? new URL(specifier.slice(2), root) : /^\.\.?\//.test(specifier) && context.parentURL?.startsWith('file:') ? new URL(specifier, context.parentURL) : null;
 if (base) for (const extension of ['', '.ts', '.tsx']) { const url = new URL(base.href + extension); if (file(url)) return { url: url.href, shortCircuit: true }; }
 return next(specifier, context);
} });
const { repliesIn, withoutTurnReply } = await import('../app/c/[slug]/team/[agent]/team-turn-reply.ts');

// #2731: a Team chat Turn's reply is drawn once. While the Turn is drawn live, the session's copy of its reply, which the
// page's own read can bring before the live read's end, waits until that end lets the live words go; replies the page
// held when the Turn began, and every other message, stay where they are.
const person = { id: 1, author: 'person', body: 'Said to the team' };
const before = { id: 2, author: 'agent', body: 'An earlier reply' };
const card = { id: 3, author: 'agent', body: '', kind: 'asked' };
const reply = { id: 4, author: 'agent', body: 'Reply to: Said to the team' };

test('the replies of a session are the Agent\'s own messages that are no card or notice', () => {
 assert.deepEqual(repliesIn([person, before, card, reply]), [2, 4]);
});

test('while a Turn is drawn live, a reply the page did not hold when it began waits, and the rest stay', () => {
 assert.deepEqual(withoutTurnReply([person, before, card, reply], new Set([2])), [person, before, card]);
});

test('with no Turn drawn live, every message is drawn', () => {
 assert.deepEqual(withoutTurnReply([person, before, card, reply], null), [person, before, card, reply]);
});

// #2695: a page whose live read began on the second of two queued Turns (its read came after the first Turn's end, as a
// page opened last on a loaded machine does) held no reply of the first when it began. That reply is stored before the
// second Turn's message, so it is the first Turn's, which ended: it is drawn, and only a reply after the newest message
// waits for the live Turn's end.
test('a reply a later message follows is an ended Turn\'s and is drawn, though the page did not hold it when the live Turn began', () => {
 const second = { id: 5, author: 'person', body: 'Said next' };
 assert.deepEqual(withoutTurnReply([person, reply, second], new Set()), [person, reply, second]);
 const own = { id: 6, author: 'agent', body: 'Reply to: Said next' };
 assert.deepEqual(withoutTurnReply([person, reply, second, own], new Set()), [person, reply, second]);
});

// #5134: the page's own read can bring the live Turn's reply and the message of the Turn queued behind it before the live
// Turn's end. The live Turn's start says which message it answers.
test('a reply a later message follows waits while its own Turn is drawn live, told by when that Turn began', () => {
 const at = seconds => new Date(Date.UTC(2026, 11, 25, 9, 0, seconds)).toISOString();
 const asked = { ...person, created_at: at(0) };
 const answer = { ...reply, created_at: at(20) };
 const second = { id: 5, author: 'person', body: 'Said next', created_at: at(21) };
 const first = Date.parse(at(0)); const next = Date.parse(at(21));
 assert.deepEqual(withoutTurnReply([asked, answer, second], new Set(), first), [asked, second]);
 assert.deepEqual(withoutTurnReply([asked, answer, second], new Set(), next), [asked, answer, second], 'the queued Turn is the live one');
 // The server's clock some seconds from the Engine's.
 for (const apart of [-5000, 5000]) {
  assert.deepEqual(withoutTurnReply([asked, answer, second], new Set(), first + apart), [asked, second]);
  assert.deepEqual(withoutTurnReply([asked, answer, second], new Set(), next + apart), [asked, answer, second]);
 }
 // A Routine's result is no reply to a Turn, and is drawn at once.
 const routine = { id: 6, author: 'agent', kind: 'routine', body: 'Two new leads', created_at: at(22) };
 assert.deepEqual(withoutTurnReply([asked, answer, routine], new Set(), first), [asked, routine]);
});

// #5069: a goal's or a loop's Turn begins with the Engine's own row, never a person's message, and one follows another.
test('while a goal\'s Turn is drawn live its own reply waits, and the replies of the goal\'s Turns before it are drawn', () => {
 const at = seconds => new Date(Date.UTC(2026, 11, 26, 9, 0, seconds)).toISOString();
 const asked = { ...person, created_at: at(0) };
 const went = { id: 5, author: 'engine', kind: 'goalTurn', body: '', created_at: at(20) };
 const step = { id: 6, author: 'agent', body: 'Week one is drafted', created_at: at(39) };
 const again = { id: 7, author: 'engine', kind: 'goalTurn', body: '', created_at: at(40) };
 const own = { id: 8, author: 'agent', body: 'Week two is drafted', created_at: at(59) };
 // A page opened while the second of them runs held no reply of the first.
 assert.deepEqual(withoutTurnReply([asked, went, step, again, own], new Set(), Date.parse(at(40))), [asked, went, step, again]);
 assert.deepEqual(withoutTurnReply([asked, went, step, again], new Set()), [asked, went, step, again], 'its start not heard');
 // The Turn behind it began before the first one's end was read.
 assert.deepEqual(withoutTurnReply([asked, went, step, again], new Set(), Date.parse(at(20))), [asked, went, again]);
});
