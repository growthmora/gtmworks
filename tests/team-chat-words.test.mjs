import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withoutEngineBlocks, withWorkCopies } from '../lib/team-chat-words.mjs';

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

// #3255: the block naming where the Agent's tools open each file's copy in its work folder is the Agent's to read: written
// after the Member's words, before the Engine's blocks, and cut from what the page draws only in its exact shape.
test('the block of work folder copies is written after the words and never drawn', () => {
 const copy='/work/ag-3a000000000000000000000000000021/attachments/sample (1).docx';
 const sent=withWorkCopies(words,[copy]);
 assert.ok(sent.startsWith(`${words}\n\n--- Your copies of the attached files ---\n`));
 assert.ok(sent.endsWith(`\n- ${copy}`),'the path whole, as the Agent opens it');
 assert.equal(withWorkCopies(words,[]),words,'no files, no block');
 assert.equal(withoutEngineBlocks(sent,[ref]),words);
 assert.equal(withoutEngineBlocks(`${sent}\n\n--- Attached Context ---\n\n${file}`,[ref]),words,'before the Engine\'s blocks');
 const two=withWorkCopies(words,[copy,copy.replace('sample (1)','résumé')]);
 assert.equal(withoutEngineBlocks(two,[ref,'@file:/opt/data/b']),words);
});

test('a block of copies in another shape stays the Member\'s words', () => {
 const copy='/work/ag-3a000000000000000000000000000021/attachments/a.txt';
 const two=withWorkCopies(words,[copy,copy]);
 assert.equal(withoutEngineBlocks(two,[ref]),two,'one path line for each of the message\'s files, no more');
 const elsewhere=withWorkCopies(words,['/etc/passwd']);
 assert.equal(withoutEngineBlocks(elsewhere,[ref]),elsewhere,'a path outside an Agent\'s attachments folder');
 assert.equal(withoutEngineBlocks(withWorkCopies(words,[copy]),[]),withWorkCopies(words,[copy]),'a message with no files');
});
