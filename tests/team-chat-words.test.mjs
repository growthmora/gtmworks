import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withoutEngineBlocks } from '../lib/team-chat-words.mjs';

// #2084: a Team chat message's words, the Engine's blocks after them taken off, in the shape the probe measured
// (docs/engine-probes/team-chat-file.md question 3). The words a Member typed stay theirs, headings included.
const words='Message from Omar: When do we launch?';
const file='📄 @file:/opt/data/profiles/co-a/attachments/brief.txt (5 tokens)\n```\nLaunch on Sunday\n```';

test('the Engine\'s Attached Context and Context Warnings blocks are taken off the words', () => {
 assert.equal(withoutEngineBlocks(`${words}\n\n--- Attached Context ---\n\n${file}`),words);
 assert.equal(withoutEngineBlocks(`${words}\n\n--- Context Warnings ---\n- @file:gone.txt: file not found\n\n--- Attached Context ---\n\n${file}`),words);
 assert.equal(withoutEngineBlocks(`${words}\n\n--- Context Warnings ---\n- @url:https://a.example: no content extracted`),words);
 assert.equal(withoutEngineBlocks(`${words}\n\n--- Attached Context ---\n\n📎 @file:/opt/data/a/picture.png (image/png, 70 B) — binary file, not inlined as text.`),words);
});

test('a heading the Member typed stays, with no Engine block after it', () => {
 const typed=`${words}\n\n--- Context Warnings ---\nNone today.`;
 assert.equal(withoutEngineBlocks(typed),typed);
 assert.equal(withoutEngineBlocks(`${typed}\n\n--- Attached Context ---\n\n${file}`),typed);
 const attachedTyped=`${words}\n\n--- Attached Context ---\nthe brief below`;
 assert.equal(withoutEngineBlocks(`${attachedTyped}\n\n--- Attached Context ---\n\n${file}`),attachedTyped);
});

test('a heading inside an attached file\'s text is not where the cut starts', () => {
 const inner='📄 @file:/opt/data/a/notes.txt (9 tokens)\n```\nbefore\n\n--- Attached Context ---\n\n📄 @file:inside\n\n--- Context Warnings ---\n- @file:x: y\n```';
 assert.equal(withoutEngineBlocks(`${words}\n\n--- Attached Context ---\n\n${inner}`),words);
});
