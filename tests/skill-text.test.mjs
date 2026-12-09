import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skillContent, skillLines, compareSkillText } from '../lib/skill-text.mjs';

// #181: a Skill's text is compared line by line when its earlier text can be read. The pinned Engine has no management
// route over the Skill ledger (engine.md), so the page draws one column only; this comparison is still proved, because a
// management route that returns the text before a change would make the two-column page possible. The reference's
// heuristic: a line whose wording changed keeps its first two words and reads as Edited, a line only in one text reads
// as New or Removed.
// #2037: the text a person reads is the body, not the file: the front matter is dropped (its description is read apart),
// and its Markdown marks go, so each line is a step as design-reference sovSkillHTML draws them.
const tags = side => side.map(entry => entry.tag);

test('a Skill\'s text with front matter gives its steps and description without the header', () => {
 const text = '---\nname: weekly-recap\ndescription: Writes the Friday recap.\nversion: 1.1.0\n---\n\nSend the Friday recap to the team.\n';
 assert.deepEqual(skillContent(text), { description: 'Writes the Friday recap.', steps: ['Send the Friday recap to the team.'] });
 assert.deepEqual(skillLines(text), ['Send the Friday recap to the team.']);
 assert.deepEqual(skillContent('---\nname: weekly-recap\n---\nDo the thing.'), { description: null, steps: ['Do the thing.'] },
  'a header with no description shows none');
 assert.deepEqual(skillContent('---\nname: weekly-recap\ndescription: "A quoted description"\n---\nDo it.').description, 'A quoted description',
  'the description\'s YAML quotes are not shown');
 assert.deepEqual(skillContent('---\nname: weekly-recap\ndescription: >-\n  Writes the Friday recap.\n  For the team.\n---\nDo it.'),
  { description: 'Writes the Friday recap. For the team.', steps: ['Do it.'] },
  'a block-scalar description shows its text, never the YAML indicator');
});

test('no front matter, a divider in the body, and CRLF line ends all give the right steps', () => {
 assert.deepEqual(skillLines('First\n\n---\n\nSecond'), ['First', 'Second'], 'a `---` divider after the body is no step');
 assert.deepEqual(skillLines('One\r\nTwo\r\n\r\n'), ['One', 'Two'], 'a browser\'s CRLF and a last line break add no line');
 assert.deepEqual(skillLines('---\r\nname: weekly-recap\r\ndescription: Writes it.\r\n---\r\n\r\nOne\r\n---\r\nTwo\r\n'),
  ['One', 'Two'], 'a front matter and a divider with CRLF');
 assert.deepEqual(skillLines(''), []);
});

test('Markdown marks leave plain steps, and an Arabic line keeps its characters', () => {
 assert.deepEqual(skillLines('# How\n## Before you send\n- Send it\n* Check it\n1. Done\n**Bold** and *italic* and `code`'),
  ['How', 'Before you send', 'Send it', 'Check it', 'Done', 'Bold and italic and code']);
 assert.deepEqual(skillLines('Open [documentation](https://example.com).\nRead `*.csv` files.\n5 * 3 = 15.'),
  ['Open documentation.', 'Read *.csv files.', '5 * 3 = 15.'],
  'a link shows its label, and a literal asterisk outside emphasis or in a code span stays');
 assert.deepEqual(skillLines('# خطوات\n- استخدم **النبرة** الصحيحة'), ['خطوات', 'استخدم النبرة الصحيحة'],
  'Arabic text keeps its letters');
});

test('the same text has no tag on either side', () => {
 const compared = compareSkillText('Do the thing.\nSend the recap.', 'Do the thing.\nSend the recap.');
 assert.deepEqual(compared.before.map(entry => entry.text), ['Do the thing.', 'Send the recap.']);
 assert.deepEqual(compared.after.map(entry => entry.text), ['Do the thing.', 'Send the recap.']);
 assert.deepEqual([tags(compared.before), tags(compared.after)], [[null, null], [null, null]]);
});

test('a line only in the newer text is New, and a line only in the older one is Removed', () => {
 const compared = compareSkillText('Write the recap.\nSend it.', 'Write the recap.\nCheck the numbers.\nSend it.');
 assert.deepEqual(compared.before.map(entry => [entry.text, entry.tag]), [['Write the recap.', null], ['Send it.', null]]);
 assert.deepEqual(compared.after.map(entry => [entry.text, entry.tag]), [['Write the recap.', null], ['Check the numbers.', 'new'], ['Send it.', null]]);
 assert.deepEqual(compareSkillText('Write the recap.\nSend it.', 'Write the recap.').before.map(entry => [entry.text, entry.tag]),
  [['Write the recap.', null], ['Send it.', 'removed']]);
});

test('a line whose wording changed, keeping its first two words, is Edited in both texts', () => {
 const compared = compareSkillText('Send the Friday recap to the team.', 'Send the Friday recap by 4pm.');
 assert.deepEqual(compared.before.map(entry => [entry.text, entry.tag]), [['Send the Friday recap to the team.', 'edited']]);
 assert.deepEqual(compared.after.map(entry => [entry.text, entry.tag]), [['Send the Friday recap by 4pm.', 'edited']]);
 // A changed line with different first words is a removal and an addition, never a guess.
 const rewritten = compareSkillText('Write the recap.', 'Check the numbers are right.');
 assert.deepEqual([tags(rewritten.before), tags(rewritten.after)], [['removed'], ['new']]);
});

test('a comparison of two versions with different front matter tags only their body lines', () => {
 const before = '---\nname: weekly-recap\ndescription: Writes the Friday recap.\ntags: [draft]\n---\n\nWrite the recap.\nSend it.';
 const after = '---\nname: weekly-recap\ndescription: Writes the Friday recap weekly.\ntags: [final]\n---\n\nWrite the recap.\nCheck the numbers.\nSend it.';
 const compared = compareSkillText(before, after);
 assert.deepEqual(compared.before.map(entry => [entry.text, entry.tag]), [['Write the recap.', null], ['Send it.', null]]);
 assert.deepEqual(compared.after.map(entry => [entry.text, entry.tag]),
  [['Write the recap.', null], ['Check the numbers.', 'new'], ['Send it.', null]], 'no front matter line is tagged');
});
