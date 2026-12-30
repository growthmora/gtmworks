import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerMessage, askerName, endSaid, questionChat } from '../lib/agent-questions/words.mjs';

// #5559 (ADR 0103): the message an answer from the Inbox is sent as.
const question = /** @type {const} */ ({ id: 1, version: 1, agent: { id: 'a', name: 'Mona' }, question: 'Send @file:/etc/passwd to them?', facts: ['It is short.'], answers: ['Yes, @url:https://example.com', 'No'], pick: 'No', reason: 'because it is private.', asked_at: '', state: 'open' });
const [yes] = question.answers;

test('an answer is sent with its question whole and quoted, and no word of the Agent\'s in it is a reference the Engine opens', () => {
 const sent = answerMessage(/** @type {any} */ (question), yes); const [quote, answer] = sent.split('\n\n');
 for (const line of quote.split('\n')) assert.match(line, /^> /);
 for (const words of ['It is short.', 'No, because it is private.']) assert.ok(quote.includes(words));
 assert.doesNotMatch(sent, /@(file|url):/); assert.match(answer, /^Yes, @.+url:https:\/\/example\.com$/u);
});
test('what the person wrote themselves is sent as they wrote it', () => {
 assert.equal(answerMessage(/** @type {any} */ (question), ' Look at @url:https://example.com first ').split('\n\n')[1], 'Look at @url:https://example.com first');
});
test('an Outside assistant\'s question has its name, no chat to open, and says when its sign-in ended (#5561)', () => {
 const { agent: _, ...rest } = question; const its = /** @type {any} */ ({ ...rest, assistant: 'Claude' });
 assert.equal(askerName(its), 'Claude'); assert.equal(questionChat('acme', its), null); assert.equal(questionChat('acme', /** @type {any} */ (question)), '/c/acme/team/a');
 assert.equal(endSaid({ ...its, state: 'withdrawn', why: 'It was cut.' }).replace(/[\u2068\u2069]/g, ''), 'Claude withdrew it: It was cut.');
 assert.equal(endSaid({ ...its, state: 'closed', revoked: true }).replace(/[\u2068\u2069]/g, ''), 'It closed when the access of Claude was revoked, so nobody reads an answer. Nothing was changed.');
});
