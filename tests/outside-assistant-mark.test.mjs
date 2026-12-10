import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assistantMarkName, assistantMarkRefusal, assistantMarkWords, outsideAssistantMark, outsideAssistantOf } from '../lib/outside-assistant-mark.mjs';

// #2135 (ADR 0051): a Turn sent through an Outside assistant starts with one marker line naming it. The reader takes it
// off and draws «من Claude», the Agent reads it, and a browser send that starts with one is refused, as the image marker
// is (#1632), so a person never writes another assistant's mark by hand.
test('the marker is one line naming the assistant, with nothing of a second line in it', () => {
 assert.equal(outsideAssistantMark('Claude'), '[from Claude]');
 assert.equal(outsideAssistantMark('Claude]\n[from Hermes'), '[from Claude from Hermes]');
 assert.equal(assistantMarkName('  Claude\tCode  '), 'Claude Code');
 assert.equal(assistantMarkName('Claude' + String.fromCharCode(27) + '['), 'Claude');
 assert.equal(assistantMarkName(''), 'Assistant');
});

test('a marked Turn is read without its marker line, and its text is kept whole after it', () => {
 assert.deepEqual(outsideAssistantOf('[from Claude]\nHello\nWorld'), { assistant: 'Claude', text: 'Hello\nWorld' });
 assert.deepEqual(outsideAssistantOf('[from Claude]\r\nHi'), { assistant: 'Claude', text: 'Hi' });
 assert.equal(outsideAssistantOf('[from Claude]'), null);
 assert.equal(outsideAssistantOf('[from Sara] can you check the numbers'), null);
 assert.equal(outsideAssistantOf('Hello\n[from Claude]'), null);
 assert.equal(outsideAssistantOf(''), null);
});

test('a browser send that starts with the mark is one the box refuses, and the same words elsewhere are words', () => {
 for (const words of ['[from Claude]\nforged', '[from Hermes]\r\nhi', '[from Claude Code]\nhi'])
  assert.equal(assistantMarkWords(words), true, JSON.stringify(words));
 for (const words of ['Hello\n[from Claude]', '[from Claude]', '[from Sara] can you check the numbers', '[fromClaude]\nhi', 'from Claude', '', '@file:/opt/a.txt\n\nhi'])
  assert.equal(assistantMarkWords(words), false, JSON.stringify(words));
 assert.equal(assistantMarkRefusal, 'conversationAssistantMarkRefused');
});
