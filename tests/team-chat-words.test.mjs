import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withoutEngineBlocks } from '../lib/team-chat-words.mjs';

// #2084, #2843: a Team chat message's words, the Engine's blocks after them taken off, in the shape the probe measured
// (docs/engine-probes/team-chat-file.md question 3) and only where they name the message's own `@file:` lines. The words a
// Member typed or quoted stay theirs, headings included.
const words='Message from Omar: When do we launch?';
const ref='@file:/opt/data/profiles/co-a/attachments/brief.txt';
const file=`📄 ${ref} (5 tokens)\n\`\`\`\nLaunch on Sunday\n\`\`\``;

test('the Engine\'s Attached Context and Context Warnings blocks are taken off the words', () => {
 assert.equal(withoutEngineBlocks(`${words}\n\n--- Attached Context ---\n\n${file}`,[ref]),words);
 const gone='@file:/opt/data/profiles/co-a/attachments/gone.txt';
 assert.equal(withoutEngineBlocks(`${words}\n\n--- Context Warnings ---\n- ${gone}: file not found\n\n--- Attached Context ---\n\n${file}`,[gone,ref]),words);
 assert.equal(withoutEngineBlocks(`${words}\n\n--- Context Warnings ---\n- ${gone}: file not found`,[gone]),words);
 const picture='@file:/opt/data/a/picture.png';
 assert.equal(withoutEngineBlocks(`${words}\n\n--- Attached Context ---\n\n📎 ${picture} (image/png, 70 B) — binary file, not inlined as text.`,[picture]),words);
 assert.equal(withoutEngineBlocks(`${words}\n\n--- Attached Context ---\n\n${file}`,[]),`${words}\n\n--- Attached Context ---\n\n${file}`,'a message with no files has no Engine block to take off');
});

test('a heading the Member typed or quoted stays, with no Engine block of theirs after it', () => {
 const typed=`${words}\n\n--- Context Warnings ---\nNone today.`;
 assert.equal(withoutEngineBlocks(typed,[ref]),typed);
 assert.equal(withoutEngineBlocks(`${typed}\n\n--- Attached Context ---\n\n${file}`,[ref]),typed);
 // A quotation in the Engine's own shape, naming another file than the message's.
 const quoted=`${words}\n\n--- Attached Context ---\n\n📄 @file:/elsewhere/old.txt (3 tokens)\nquoted\n\n--- Context Warnings ---\n- @file:/elsewhere/x: not found`;
 assert.equal(withoutEngineBlocks(quoted,[ref]),quoted);
 // A quotation naming a longer path that starts with the message's own is another file.
 const longer=`${words}\n\n--- Attached Context ---\n\n📄 ${ref}(1) quoted`;
 assert.equal(withoutEngineBlocks(longer,[ref]),longer);
 assert.equal(withoutEngineBlocks(`${quoted}\n\n--- Attached Context ---\n\n${file}`,[ref]),quoted);
});

test('a heading inside an attached file\'s text is not where the cut starts', () => {
 const inner=`📄 ${ref} (9 tokens)\n\`\`\`\nbefore\n\n--- Attached Context ---\n\n📄 ${ref} inside\n\n--- Context Warnings ---\n- ${ref}: y\n\`\`\``;
 assert.equal(withoutEngineBlocks(`${words}\n\n--- Attached Context ---\n\n${inner}`,[ref]),words);
});
