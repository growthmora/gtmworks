import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerMessage } from '../lib/agent-questions/words.mjs';

// #5559 (ADR 0102): the message an answer from the Inbox is sent as.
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
