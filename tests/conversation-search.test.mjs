import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { searchSessions } from '../lib/engine/sessions.mjs';
import { ownMessageHits, withArchivedHits } from '../lib/conversation-search.mjs';

// #1551: the one search box's "In messages" is the Engine's own full-text search over a profile's sessions, cut to the
// person's own Conversations. The fake Hermes serves the pinned release's route (tests/fake-hermes.mjs); gtmworks keeps
// nothing of the search, so these tests prove what it sends and what it keeps of the answer.
const profile = 'ag-15510000000000000000000000000001';
const started = Math.floor(Date.now() / 1000) - 60;
const connection = fake => ({ address: fake.address, managementAddress: fake.managementAddress, profile, key: 'test-only-key' });
const session = messages => ({ profile, started_at: started, messages: messages.map((content, at) => ({ role: at % 2 ? 'assistant' : 'user', content, timestamp: started + at })) });
const asked = fake => fake.settings.managementRequests.filter(request => request.path?.startsWith('/api/sessions/search'))
 .map(request => new URL(request.path, 'http://engine').searchParams.get('q'));
const limits = fake => fake.settings.managementRequests.filter(request => request.path?.startsWith('/api/sessions/search'))
 .map(request => new URL(request.path, 'http://engine').searchParams.get('limit'));
const mine = { id: 'mine', session: 'session-mine', archived: false };

test('the Engine\'s search is read with its snippet, the marks taken out and the query sent as typed (#1551)', async () => {
 const fake = await fakeHermes();
 try {
  fake.settings.sessions.set('session-mine', session(['Plan the launch week', 'Make three Reels Ideas for the video']));
  fake.settings.sessions.set('session-other', session(['Reels Ideas another person asked for']));
  const read = await searchSessions(connection(fake), 'Reels');
  assert.equal(read.state, 'found');
  const hit = read.hits.find(each => each.session === 'session-mine');
  assert.ok(hit, 'the person\'s own session is a hit');
  assert.equal(hit.root, 'session-mine');
  assert.match(hit.snippet, /Reels/);
  assert.doesNotMatch(hit.snippet, />>>|<<</);
  assert.deepEqual(asked(fake), ['Reels']);
  // The route caps an answer at 100 with no offset: the Engine is asked for its whole answer, and the cut follows.
  assert.deepEqual(limits(fake), ['100']);
  // A query of one character searches nothing, and asks the Engine nothing.
  assert.deepEqual(await searchSessions(connection(fake), 'R'), { state: 'found', hits: [] });
  assert.deepEqual(asked(fake), ['Reels']);
 } finally { await fake.close(); }
});

test('Arabic words are found the same way, the query reaching the Engine unchanged (#1551)', async () => {
 const fake = await fakeHermes();
 try {
  fake.settings.sessions.set('session-mine', session(['اعمل تلات أفكار ريلز للفيديو']));
  const read = await searchSessions(connection(fake), 'تلات');
  assert.equal(read.state, 'found');
  assert.deepEqual(read.hits.map(hit => hit.session), ['session-mine']);
  assert.match(read.hits[0].snippet, /تلات/);
  assert.deepEqual(asked(fake), ['تلات']);
 } finally { await fake.close(); }
});

test('a Conversation of another person on the same Agent is never listed, even when its words match (#1551)', async () => {
 const fake = await fakeHermes();
 try {
  fake.settings.sessions.set('session-mine', session(['Plan the launch week', 'Make three Reels Ideas for the video']));
  fake.settings.sessions.set('session-other', session(['Reels Ideas another person asked for']));
  const read = await searchSessions(connection(fake), 'Reels');
  assert.ok(read.hits.some(hit => hit.session === 'session-other'), 'the Engine answers with the whole profile');
  const kept = ownMessageHits([read], [mine]);
  assert.equal(kept.failed, false);
  assert.deepEqual(kept.items.map(item => item.id), ['mine']);
  assert.match(kept.items[0].snippet, /Reels/);
 } finally { await fake.close(); }
});

test('on an Agent many people talk to, a person\'s own Conversation is found past the hundred best of everyone\'s', async () => {
 const fake = await fakeHermes();
 try {
  for (let n = 0; n < 101; n++) fake.settings.sessions.set(`other-${n}`, session(['Reels Ideas another person asked for']));
  fake.settings.sessions.set('session-mine', { profile, started_at: started, messages: [{ role: 'tool', content: '{"file":"Reels"}', timestamp: started }, { role: 'user', content: 'Three Reels Ideas', timestamp: started }] });
  const read = await searchSessions(connection(fake), 'Reels', ['session-mine']);
  assert.deepEqual(ownMessageHits([read], [mine]), { items: [{ id: 'mine', snippet: 'Three Reels Ideas' }], failed: false });
  // A plugin of before this route: the Engine's own hundred best, of them the sessions asked for.
  fake.settings.earlierPlugin = { revision: '0123456789ab', lacks: ['POST /session-search'] };
  const before = await searchSessions(connection(fake), 'Reels', ['other-0', 'session-mine']);
  assert.deepEqual([before.state, before.hits?.map(hit => hit.session)], ['found', ['other-0']]);
  // No session to search: the Engine is asked nothing.
  assert.deepEqual(await searchSessions(connection(fake), 'Reels', []), { state: 'found', hits: [] });
 } finally { await fake.close(); }
});

test('one hit for each Conversation, and each lineage root naming the Conversation it belongs to (#1551)', () => {
 const kept = ownMessageHits(
  [{ state: 'found', hits: [
   { session: 'session-a', root: 'session-a', snippet: 'the first Reels hit' },
   { session: 'session-a-tip', root: 'session-a', snippet: 'the same Conversation compressed' },
   { session: 'session-c', root: 'session-c', snippet: 'a Conversation with no row of the person\'s' },
  ] }],
  [{ id: 'a', session: 'session-a', archived: false }]);
 assert.deepEqual(kept, { items: [{ id: 'a', snippet: 'the first Reels hit' }], failed: false });
});

// #5304: a chat marked Done, or archived by itself after a day, is looked for by its words as much as one still listed.
test('the hits in archived Conversations come after the others, and the Engine is asked for them only when the box has room', async () => {
 const hit = n => ({ id: `c${n}`, snippet: `hit ${n}` }), put = [{ id: 'old', session: 's-old', profile }], asked = [];
 const read = async archived => { asked.push(archived.map(chat => chat.id)); return [{ state: 'found', hits: [{ session: 's-old', root: 's-old', snippet: 'said last week', message: { id: 7 } }] }]; };
 const few = { items: [1, 2, 3].map(hit), failed: false }, enough = { items: [1, 2, 3, 4].map(hit), failed: false };
 assert.deepEqual(await withArchivedHits(few, put, read, message => message.id), { items: [...few.items, { id: 'old', snippet: 'said last week', message: 7 }], failed: false });
 assert.deepEqual(asked, [['old']]);
 assert.equal(await withArchivedHits(enough, put, read), enough);
 assert.equal(await withArchivedHits(few, [], read), few);
 assert.deepEqual(asked, [['old']], 'neither asks the Engine for more');
 // An Engine that does not answer for them is said, and what was found stays.
 assert.deepEqual(await withArchivedHits(few, put, async () => [{ state: 'unreachable', hits: null }]), { items: few.items, failed: true });
});

test('two groups\' worth at most, and every profile that did not answer is said, before or after the answer is full (#1551)', () => {
 const sessions = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ({ id: `c${n}`, session: `s${n}`, archived: false }));
 const hits = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ({ session: `s${n}`, root: `s${n}`, snippet: `hit ${n}` }));
 const kept = [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({ id: `c${n}`, snippet: `hit ${n}` }));
 // Eight, so the four the browser drops as already named still leave four (lib/command-search.mjs perGroup).
 assert.deepEqual(ownMessageHits([{ state: 'found', hits }], sessions).items, kept);
 assert.deepEqual(ownMessageHits([{ state: 'unreachable', hits: null }, { state: 'found', hits: [hits[0]] }], sessions),
  { items: [{ id: 'c1', snippet: 'hit 1' }], failed: true });
 // The answer is full before the failed profile: its failure is still said.
 assert.deepEqual(ownMessageHits([{ state: 'found', hits }, { state: 'unreachable', hits: null }], sessions), { items: kept, failed: true });
});

// #2943: the Engine indexes a tool's output too, and a match there carries `role: 'tool'`. Hermes Desktop shows such a
// snippet raw (its sidebar keeps `{"bytes_written": …}` as the row's preview); a person searches what was said, so the
// box leaves the match out.
test('a match inside a tool\'s output is read with its role and never listed, a match in what was said still is (#2943)', async () => {
 const fake = await fakeHermes();
 try {
  const output = '{"bytes_written": 539, "dirs_created": true, "path": "/work/draft.md"}';
  fake.settings.sessions.set('session-mine', { profile, started_at: started, messages: [
   { role: 'user', content: 'Write the launch post', timestamp: started },
   { role: 'tool', tool_name: 'write_file', content: output, timestamp: started + 1 }] });
  fake.settings.sessions.set('session-said', { profile, started_at: started, messages: [
   { role: 'user', content: 'Send me the draft for review', timestamp: started }] });
  const read = await searchSessions(connection(fake), 'draft');
  assert.equal(read.state, 'found');
  assert.deepEqual(read.hits.map(hit => [hit.session, hit.role]).sort(), [['session-mine', 'tool'], ['session-said', 'user']]);
  const kept = ownMessageHits([read], [mine, { id: 'said', session: 'session-said', archived: false }]);
  assert.deepEqual(kept, { items: [{ id: 'said', snippet: 'Send me the draft for review' }], failed: false });
  assert.doesNotMatch(JSON.stringify(kept), /bytes_written/);
 } finally { await fake.close(); }
});

// #3285: the Engine indexes an assistant's tool calls too (`messages_fts`: content, tool_name, tool_calls), and a match
// there carries `role: 'assistant'` with a snippet cut from the stored call's JSON. The box leaves it out by Hermes's own
// call shape, and keeps a match in what an assistant or a person said, a person's JSON pasted in their words included.
test('a match inside an assistant\'s tool call is never listed, a match in what was said still is (#3285)', async () => {
 const fake = await fakeHermes();
 try {
  const call = { id: 'call-1', type: 'function', function: { name: 'terminal', arguments: JSON.stringify({ command: 'whoami && pwd && which weasyprint' }) } };
  fake.settings.sessions.set('session-mine', { profile, started_at: started, messages: [
   { role: 'user', content: 'Make the PDF of the week', timestamp: started },
   { role: 'assistant', content: '', tool_calls: [call], timestamp: started + 1 }] });
  fake.settings.sessions.set('session-said', { profile, started_at: started, messages: [
   { role: 'user', content: 'Can weasyprint make the PDF?', timestamp: started },
   { role: 'assistant', content: 'Yes, weasyprint makes it from the page.', timestamp: started + 1 }] });
  const read = await searchSessions(connection(fake), 'weasyprint');
  assert.equal(read.state, 'found');
  assert.deepEqual(read.hits.map(hit => [hit.session, hit.role]).sort(), [['session-mine', 'assistant'], ['session-said', 'user']]);
  assert.match(read.hits.find(hit => hit.session === 'session-mine').snippet, /\\"command\\"/, 'the Engine\'s snippet is the call\'s JSON');
  const kept = ownMessageHits([read], [mine, { id: 'said', session: 'session-said', archived: false }]);
  assert.deepEqual(kept, { items: [{ id: 'said', snippet: 'Can weasyprint make the PDF?' }], failed: false });
  assert.doesNotMatch(JSON.stringify(kept), /arguments|whoami/);
 } finally { await fake.close(); }
});

// The snippet is a window of the stored call, so any of its marks tells it: the call's keys, or the arguments' escaped
// quotes and \uXXXX letters, which what was said never holds as stored. A person's words are never read this way.
test('each shape of a tool call\'s snippet is left out, an assistant\'s or a person\'s words are kept (#3285)', () => {
 const conversations = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(id => ({ id, session: `session-${id}`, archived: false }));
 const hit = (id, role, snippet) => ({ session: `session-${id}`, root: `session-${id}`, role, snippet });
 const { items } = ownMessageHits([{ state: 'found', hits: [
  hit('a', 'assistant', '...function", "function": {"name": "terminal", "arguments": "{\\"command\\":\\"python3 -c report'),
  hit('b', 'assistant', '...command\\": \\"whoami && pwd && ls && which pandoc weasyprint report'),
  hit('c', 'assistant', '[{"id": "call-1", "type": "function", "function": {"name": "report'),
  hit('d', 'assistant', '...\\u062e\\u0637\\u0629 report \\u0627\\u0644'),
  hit('e', 'assistant', 'The report of the week is ready: three posts went out.'),
  hit('f', 'user', 'Send me the report as {"format": "pdf"} or \\"pdf\\"'),
  hit('g', null, 'Weekly report')] }], conversations);
 assert.deepEqual(items.map(item => item.id), ['e', 'f', 'g']);
});

// The snippet's column is the Engine's own choice (`snippet(messages_fts, -1, …)`): the column holding more of the words.
// A message whose tool call holds more of them than what it said is cut from the call and left out; one whose words hold
// as many is cut from them and kept (#3285).
test('a message matched in its words and its tool call is kept or left out by the column its snippet is cut from (#3285)', async () => {
 const fake = await fakeHermes();
 try {
  const call = words => [{ id: 'call-1', type: 'function', function: { name: 'terminal', arguments: JSON.stringify({ command: `echo ${words}` }) } }];
  fake.settings.sessions.set('session-mine', { profile, started_at: started, messages: [
   { role: 'assistant', content: 'The report is next.', tool_calls: call('report weasyprint'), timestamp: started }] });
  fake.settings.sessions.set('session-said', { profile, started_at: started, messages: [
   { role: 'assistant', content: 'The report needs weasyprint.', tool_calls: call('report weasyprint'), timestamp: started }] });
  const read = await searchSessions(connection(fake), 'report weasyprint');
  const kept = ownMessageHits([read], [mine, { id: 'said', session: 'session-said', archived: false }]);
  assert.deepEqual(kept, { items: [{ id: 'said', snippet: 'The report needs weasyprint.' }], failed: false });
 } finally { await fake.close(); }
});

// The limits the shape has while the Engine names no column (the shortcut at lib/conversation-search.mjs): a window that
// falls wholly on an argument's plain words is still listed, and an assistant's own words quoting an escaped string are
// left out. Each is written for Omar on #3285; this test tells whoever upgrades it that both change.
test('the tool-call shape\'s two limits while the Engine names no column (#3285)', () => {
 const conversations = ['plain', 'quoted'].map(id => ({ id, session: `session-${id}`, archived: false }));
 const { items } = ownMessageHits([{ state: 'found', hits: [
  { session: 'session-plain', root: 'session-plain', role: 'assistant', snippet: '...1.5 python-pptx==1.0.2 reportlab==5.1.0 pypdf==5.4.0' },
  { session: 'session-quoted', root: 'session-quoted', role: 'assistant', snippet: 'For the report, use \\"pdf\\".' }] }], conversations);
 assert.deepEqual(items.map(item => item.id), ['plain']);
});
