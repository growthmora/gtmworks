import test from 'node:test';
import assert from 'node:assert/strict';
import { i18n, counted, messages } from '../lib/i18n.mjs';

// What a counted string reads for a count (#1415).
const say = (base, count, ...values) => i18n().t(...counted(base, count, ...values));

// The forms are picked by Arabic's count rules (one, two, three to ten, eleven and up), which English's singular and plural
// fall into, and which let a Two form read on its own ("Two tasks moved").
test('a counted string takes its One, Two, Few or Many form by the count, and reads English\'s singular and plural (#1415)', () => {
 const en = [0, 1, 2, 3, 10, 11, 100, 101, 103].map(count => say('agentLibraryFiles', count));
 assert.deepEqual(en, ['0 files', 'One file', '2 files', '3 files', '10 files', '11 files', '100 files', '101 files', '103 files']);
 assert.deepEqual([0, 1, 2, 3, 11, 101].map(count => counted('agentLibraryFiles', count)[0]), ['agentLibraryFilesMany', 'agentLibraryFilesOne', 'agentLibraryFilesTwo', 'agentLibraryFilesFew', 'agentLibraryFilesMany', 'agentLibraryFilesMany']);
});

test('a counted string carries values of its own after the count is picked', () => {
 assert.equal(say('firstRunInvites', 1, 1, 'Mona'), 'One invite link made · start with Mona and ask it for your first agent');
 assert.equal(say('firstRunInvites', 3, 3, 'Mona'), 'Made 3 invite links · start with Mona and ask it for your first agent');
});

test('every counted string has all four forms', async () => {
 for (const name of ['', 'conversation.', 'card-window.', 'apps.']) {
  const en = name ? (await import(`../lib/messages/${name}en.json`, { with: { type: 'json' } })).default : messages;
  // A counted string is known by its Few form ("Step 2 of 2" ends in Two and counts nothing).
  const bases = new Set(Object.keys(en).filter(key => /[a-z]Few$/.test(key)).map(key => key.slice(0, -'Few'.length)));
  for (const base of bases) for (const form of ['One', 'Two', 'Few', 'Many']) {
   assert.ok(Object.hasOwn(en, base + form), `${name}en ${base}${form}`);
  }
 }
});
