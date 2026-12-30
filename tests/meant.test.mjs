import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askedAs, begunFirst, meant, named, readings } from '../addons/plan-board/public/meant.mjs';
import { holds } from '../addons/plan-board/public/folded.mjs';
import { listView } from '../lib/settings-list.mjs';
import { conversationView } from '../lib/conversation-filter.mjs';
import { findGroups } from '../lib/settings-sections.mjs';
import { filterLibrary } from '../lib/library-files.mjs';
import { messages } from '../lib/i18n.mjs';

// #5334: a name typed with the keyboard on the other language. What each key writes is that of the Arabic layouts of a PC
// and of a Mac (`ara(basic)` and `ara(mac)` of the X keyboard data), written out here by hand and not taken from the module.
const read = words => readings(words).map(one => one.trim());

test('the keys of a name are read on the other keyboard, a PC\'s and a Mac\'s, both ways', () => {
  assert.ok(read('ؤخحغصقهفثق').includes('copywriter'), 'PC');
  assert.ok(read('ذخحغصقهفثق').includes('copywriter'), 'Mac');
  assert.ok(read('لاخشقي').includes('board'), 'a PC\'s B writes two letters');
  assert.ok(read('هىسهلافس').includes('insights'), 'and G then H write the same two');
  assert.ok(read("o'm").includes('خطة'));
  assert.ok(read("O'M").includes('خطة'), 'capitals are the same keys');
});

test('words of both scripts, of neither, or that would be read as nothing have no other reading', () => {
  for (const words of ['', '  ', '2026', 'خطة Q4', null, undefined]) assert.deepEqual(readings(words), []);
  // X is the hamza's key on a PC, which a search counts as nothing: read so, it would find every name. A Mac's writes a letter.
  assert.deepEqual(readings('x'), ['ط']);
});

test('what was typed comes first: a list is read on the other keyboard only where nothing in it is found', () => {
  const has = (one, words) => holds(one, words);
  const list = ['Copywriter', 'Hub launch', 'إعلان أكتوبر', 'خطة رمضان'];
  assert.deepEqual(named(list, 'copy', has), ['Copywriter']);
  assert.deepEqual(named(list, 'ؤخحغ', has), ['Copywriter']);
  assert.deepEqual(named(list, "o'm", has), ['خطة رمضان']);
  assert.deepEqual(named(['copy', 'ؤخحغ'], 'ؤخحغ', has), ['ؤخحغ'], 'found as typed, the other is not mixed in');
  assert.deepEqual(named(list, 'zzz', has), []);
  assert.deepEqual(named(list, '', has), list);
  assert.equal(meant('zzz', () => false), 'zzz');
});

test('a store is asked again only where the words typed found nothing', async () => {
  const asked = [];
  const ask = found => async words => { asked.push(words); return found.includes(words) ? [words] : []; };
  const none = answer => !answer.length;
  assert.deepEqual(await askedAs('ؤخحغ', ask(['copy']), none), ['copy']);
  assert.equal(asked[0], 'ؤخحغ');
  asked.length = 0;
  assert.deepEqual(await askedAs('copy', ask(['copy']), none), ['copy']);
  assert.deepEqual(asked, ['copy']);
  assert.deepEqual(await askedAs('zzz', ask([]), none), []);
});

test('a name that begins with what was typed stands above one that only holds it, on either keyboard', () => {
  const list = ['Arabic Copywriter', 'Copywriter', 'Lead'];
  for (const typed of ['copy', 'ؤخحغ']) assert.deepEqual(begunFirst(list, typed, one => one), ['Copywriter', 'Arabic Copywriter', 'Lead']);
  assert.deepEqual(begunFirst(list, '', one => one), list);
});

test('All conversations, the Library, a long list of Settings and the search of Settings\' pages find a name typed so', () => {
  const chat = title => ({ id: title, agent: 'lead', agentName: 'Lead', title, line: '', at: '2026-12-01T10:00:00.000Z', created: '2026-11-01T10:00:00.000Z', tokens: null, status: 'idle', archived: false, ownerId: 'p-1', ownerName: 'Mona' });
  assert.deepEqual(conversationView([chat('Launch plan'), chat('خطة أكتوبر')], { q: 'مشعىؤا' }).items.map(one => one.title), ['Launch plan']);
  const file = (name, type) => ({ key: name, name, kind: 'document', image: false, at: '2026-12-01T10:00:00.000Z', agent: { id: 'a', name: 'Lead' }, origin: { type, id: type, name: 'Brief' }, waiting: false });
  const files = [file('facebook-post.txt', 'task'), file('morning.txt', 'conversation')], library = source => filterLibrary(files, { q: 'بشؤثلاخخن', source, agent: 'all' }).map(one => one.name);
  assert.deepEqual([library('all'), library('mine')], [['facebook-post.txt'], []]);
  assert.deepEqual(listView([{ name: 'Mona' }, { name: 'Karim' }], { text: one => one.name, sorts: [], filters: [] }, { query: 'نشقهة' }).shown, [{ name: 'Karim' }]);
  const pages = words => findGroups(words, 'owner', key => messages[key]).flatMap(({ sections }) => sections.map(([key]) => key));
  assert.ok(pages('usage').includes('usage'));
  assert.deepEqual(pages('عسشلث'), pages('usage'));
});
