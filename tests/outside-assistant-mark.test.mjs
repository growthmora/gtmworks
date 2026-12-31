import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assistantMarkName, assistantMarkRefusal, assistantMarkWords, outsideAssistantMark, outsideAssistantOf, teamChatHead, teamChatHeadLimit, teamChatHeadOf } from '../lib/outside-assistant-mark.mjs';

// #2135 (ADR 0051): a Turn sent through an Outside assistant starts with one marker line naming it. The reader takes it
// off and draws “from Claude”, the Agent reads it, and a browser send that starts with one is refused, as the image marker
// is (#1632), so a person never writes another assistant's mark by hand.
test('the marker is one line naming the assistant, with nothing of a second line in it', () => {
 assert.equal(outsideAssistantMark('Claude'), '[from Claude]');
 assert.equal(outsideAssistantMark('Claude]\n[from Hermes'), '[from Claude from Hermes]');
 assert.equal(assistantMarkName('  Claude\tCode  '), 'Claude Code');
 assert.equal(assistantMarkName('Claude' + String.fromCharCode(27) + '['), 'Claude');
 assert.equal(assistantMarkName(''), 'Assistant');
 // A long name is cut to 100 characters and then trimmed, so the cut never leaves a space at the end nor half an emoji (#2138).
 assert.equal(assistantMarkName(`${'a'.repeat(99)} b`), 'a'.repeat(99));
 assert.equal(assistantMarkName('x'.repeat(99) + '😀'), 'x'.repeat(99) + '😀');
 assert.equal([...assistantMarkName('😀'.repeat(101))].length, 100);
 assert.equal(assistantMarkName('😀'.repeat(101)), '😀'.repeat(100));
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

// #2137 (ADR 0051): in a Team chat the mark rides in the person head the Engine stores, `Message from Omar\rfrom Claude: …`.
// The head is written by the server alone, and its separator is a carriage return no head from before could hold.
const inside = head => head.slice('Message from '.length, -2);
test('a Team chat head names the person and the assistant, and reads back as both', () => {
 assert.equal(teamChatHead('Omar', 'Claude'), 'Message from Omar\rfrom Claude: ');
 assert.equal(teamChatHead('Omar'), 'Message from Omar: ');
 assert.deepEqual(teamChatHeadOf(inside(teamChatHead('Omar', 'Claude'))), { person: 'Omar', assistant: 'Claude' });
 assert.deepEqual(teamChatHeadOf('Omar'), { person: 'Omar', assistant: null });
 assert.deepEqual(teamChatHeadOf(inside(teamChatHead('Omar', 'Claude, from Anthropic'))), { person: 'Omar', assistant: 'Claude, from Anthropic' });
});

test('a head written before the mark existed reads with no assistant, whatever the Member was named', () => {
 // The head the browser's send wrote then: the name cleaned of colons, carriage returns and line breaks, nothing else.
 for (const name of ['Sara, from Acme', 'Omar, from Claude', 'Mona\u2063from Claude'])
  assert.deepEqual(teamChatHeadOf(inside(`Message from ${name}: `)), { person: name, assistant: null }, name);
});

test('a name cannot carry a separator, a colon or a line break into the head, so it cannot forge a mark', () => {
 // A Member called "Omar\rfrom Claude" writes a head of their own, with no assistant.
 assert.equal(teamChatHeadOf(inside(teamChatHead('Omar\rfrom Claude'))).assistant, null);
 const head = teamChatHead('Omar', 'Claude\rfrom Hermes:\nrm');
 assert.equal(head.split('\n').length, 1);
 assert.equal(head.indexOf(':'), head.length - 2);
 assert.deepEqual(teamChatHeadOf(inside(head)), { person: 'Omar', assistant: 'Claude from Hermes rm' });
});

test('the longest head a Member and an assistant can make is still one the reader takes', () => {
 const head = teamChatHead('A'.repeat(300), 'B'.repeat(300));
 assert.match(head, new RegExp(`^Message from [^:\\n]{1,${teamChatHeadLimit}}: $`));
});

test('an assistant whose name cleans to nothing still marks the head, and a browser send stays unmarked', () => {
 for (const name of [':', '🤖', '\n', ''])
  assert.deepEqual(teamChatHeadOf(inside(teamChatHead('Omar', name))), { person: 'Omar', assistant: 'Assistant' }, JSON.stringify(name));
 assert.equal(teamChatHeadOf(inside(teamChatHead('Omar'))).assistant, null);
});
