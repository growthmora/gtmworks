import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repliesIn, withoutTurnReply } from '../app/c/[slug]/team/[agent]/team-turn-reply.ts';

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
