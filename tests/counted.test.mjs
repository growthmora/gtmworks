import test from 'node:test';
import assert from 'node:assert/strict';
import { i18n, counted, messages } from '../lib/i18n.mjs';

// What a counted string reads for a count, in one language (#1415).
const say = (language, base, count, ...values) => i18n(language).t(...counted(base, count, ...values));

test('a counted string takes Arabic\'s one, two, three-to-ten and eleven-and-up forms (three to ten again from 103), and English\'s singular and plural (#1415)', () => {
 const en = [0, 1, 2, 3, 10, 11, 100, 101, 103].map(count => say('en', 'agentLibraryFiles', count));
 assert.deepEqual(en, ['0 files', 'One file', '2 files', '3 files', '10 files', '11 files', '100 files', '101 files', '103 files']);
 const ar = [0, 1, 2, 3, 10, 11, 100, 101, 103].map(count => say('ar', 'agentLibraryFiles', count));
 assert.deepEqual(ar, ['0 ملف', 'ملف واحد', 'ملفين', '3 ملفات', '10 ملفات', '11 ملف', '100 ملف', '101 ملف', '103 ملفات']);
});

test('a counted string carries values of its own after the count is picked', () => {
 assert.equal(say('en', 'firstRunInvites', 1, 1, 'Mona'), 'One invite link made · start with Mona and ask it for your first agent');
 assert.equal(say('en', 'firstRunInvites', 3, 3, 'Mona'), 'Made 3 invite links · start with Mona and ask it for your first agent');
});

test('every counted string has all four forms in both catalogues', async () => {
 for (const name of ['', 'conversation.', 'card-window.', 'apps.']) {
  const en = name ? (await import(`../lib/messages/${name}en.json`, { with: { type: 'json' } })).default : messages.en;
  const ar = name ? (await import(`../lib/messages/${name}ar.json`, { with: { type: 'json' } })).default : messages.ar;
  // A counted string is known by its Few form ("Step 2 of 2" ends in Two and counts nothing).
  const bases = new Set(Object.keys(en).filter(key => /[a-z]Few$/.test(key)).map(key => key.slice(0, -'Few'.length)));
  for (const base of bases) for (const form of ['One', 'Two', 'Few', 'Many']) {
   assert.ok(Object.hasOwn(en, base + form), `${name}en ${base}${form}`);
   assert.ok(Object.hasOwn(ar, base + form), `${name}ar ${base}${form}`);
  }
 }
});
