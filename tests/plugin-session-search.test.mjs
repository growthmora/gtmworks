import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { requestTime } from '../lib/engine/wire.mjs';

// gtmworks's plugin searches the sessions it is named and no other (session_search.py): over the plugin's own Python, with a
// stand-in of the Engine's store (session_store.py) that pages its hits as the Engine does. scripts/plugin-walk.mjs walks the same route
// on the pinned Engine.
const plugin = fileURLToPath(new URL('../lib/engine/gtmworks-plugin/session_search.py', import.meta.url));
const script = String.raw`
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('session_search', sys.argv[1])
search = importlib.util.module_from_spec(spec)
spec.loader.exec_module(search)
class Store:
    def __init__(self, hits, chains=()):
        self.hits, self.chains, self.asked = hits, dict(chains), []
    def search(self, words, *, roles, limit, offset, sessions):
        self.asked.append([words, roles, limit, offset, sessions])
        return [{'session_id': one, 'role': 'user', 'snippet': f'{one} {n}'} for n, one in enumerate(self.hits) if one in sessions][offset:offset + limit]
    def tip(self, session_id):
        return self.chains.get(session_id, session_id)
    def lineage(self, session_id):
        return [one for one, tip in self.chains.items() if tip == session_id] + [session_id]
out = {}
store = Store(['other'] * 7 + ['mine', 'other', 'mine-2'])
out['far'] = [[hit['session'], hit['snippet']] for hit in search.find(store, 'launch "the week"', ['mine', 'mine-2'], limit=5, page=3)]
out['asked'] = store.asked
out['enough'] = [len(search.find(store := Store(['mine', 'mine-2', 'mine-3'] * 3), 'x', ['mine', 'mine-2', 'mine-3'], limit=2, page=3)), len(store.asked)]
out['walked'] = [len(search.find(store := Store(['mine'] * 50), 'x', ['mine'], limit=5, page=3, walked=9)), len(store.asked)]
out['others'] = search.find(Store(['other'] * 50), 'x', ['mine'], limit=5)
chain = {'root': 'tip', 'middle': 'tip'}
out['chain'] = [[hit['session'] for hit in search.find(Store(['middle', 'other'], chain), 'x', [asked], limit=5)] for asked in ('root', 'tip')]
out['one'] = len(search.find(Store(['mine'] * 9), 'x', ['mine'], limit=5))
print(json.dumps(out))
`;

test('a session\'s hits are found however many of other sessions rank before them', () => {
 const run = spawnSync('python3', ['-', plugin], { input: script, encoding: 'utf8' });
 assert.equal(run.status, 0, run.stderr);
 const out = JSON.parse(run.stdout);
 // The Engine is asked for those sessions alone, each word a prefix and a phrase as typed, in what was said alone.
 assert.deepEqual(out.far, [['mine', 'mine 7'], ['mine-2', 'mine-2 9']]);
 assert.deepEqual(out.asked, [['launch* "the week"', ['user', 'assistant'], 3, 0, ['mine', 'mine-2']]]);
 assert.deepEqual(out.others, []);
 // It stops once enough sessions are found, and after so many hits.
 assert.deepEqual(out.enough, [2, 1]);
 assert.deepEqual(out.walked, [3, 3]);
 // A hit in an earlier part of a compressed session is told by the name the session was asked by.
 assert.deepEqual(out.chain, [['root'], ['tip']]);
 // A few hits of one session, as the caller may leave the first out.
 assert.equal(out.one, 3);
});

// The Engine's index (messages_fts: FTS5 with its own tokenizer) keeps an Arabic word as it was written,
// so a search typed another way found nothing. Asked here of a real FTS5 table, each page in the order it was written; the
// same words were asked of the pinned Engine's own store (nousresearch/hermes-agent v0.23.0, SessionDB.search_messages).
const arabic = String.raw`
import importlib.util, json, sqlite3, sys
spec = importlib.util.spec_from_file_location('session_search', sys.argv[1])
search = importlib.util.module_from_spec(spec)
spec.loader.exec_module(search)
said = json.loads(sys.argv[2])
db = sqlite3.connect(':memory:')
db.execute('create virtual table messages using fts5(content)')
for words in said: db.execute('insert into messages(content) values (?)', (words,))
class Store:
    def __init__(self): self.asked = []
    def search(self, query, *, roles, limit, offset, sessions):
        self.asked.append(query)
        rows = db.execute('select rowid from messages where messages match ? order by rowid limit ? offset ?', (query, limit, offset))
        return [{'session_id': str(row[0] - 1), 'role': 'user', 'snippet': ''} for row in rows]
    def tip(self, session_id): return session_id
    def lineage(self, session_id): return [session_id]
out = {}
for text in json.loads(sys.argv[3]):
    store = Store()
    out[text] = [[int(hit['session']) for hit in search.find(store, text, [str(n) for n in range(len(said))], limit=20)], store.asked]
print(json.dumps(out))
`;
test('an Arabic word is found however it was written, and a search in Latin letters is asked as before', () => {
 const said = ['جاهزة أصور القهوة الجديدة بكرة', 'ميزانية الإعلانات في ٢٠٢٦ زادت', 'تقرير حملة رمضان مع أحمد', 'العرض للحملة الجديدة على Meta Ads', 'راجع مستوى الأداء', 'Launch week plan for 2026'];
 const found = { 'القهوه': [0], 'قهوة': [0], 'اعلانات': [1], 'الاعلانات': [1], '٢٠٢٦': [1, 5], 2026: [1, 5], 'حمله': [2, 3], 'رمضان حمله': [2], 'مستوي': [4], 'meta حملة': [3], 'launch week': [5], 'جبنة': [],
  // Nothing holds both, so either is found, as the Engine itself does.
  'رمضان جبنة': [2] };
 const run = spawnSync('python3', ['-', plugin, JSON.stringify(said), JSON.stringify(Object.keys(found))], { input: arabic, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
 assert.equal(run.status, 0, run.stderr);
 const out = JSON.parse(run.stdout);
 for (const [typed, places] of Object.entries(found)) assert.deepEqual(out[typed][0], places, typed);
 assert.deepEqual(out['launch week'][1], ['launch* week*']);
 // The Engine reads a query's first 2,048 characters.
 for (const [, asked] of Object.values(out)) for (const query of asked) assert.ok(query.length <= 2048);
});

// The words said in an Agent's Team chat (#5082): the same search, kept by the Engine to that chat's own sessions, each hit with
// the message it is in as a page reads it. A stand-in of the store holds the rows; the pinned Engine's own answers are walked by
// scripts/plugin-walk.mjs and scripts/check-engine-store.py.
const teamChat = String.raw`
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('session_search', sys.argv[1])
search = importlib.util.module_from_spec(spec)
spec.loader.exec_module(search)
class Store:
    def __init__(self, rows): self.rows, self.asked, self.read = rows, [], []
    def landing(self, session_id): return {'chat-1': 'chat-2'}.get(session_id, session_id)
    def lineage(self, session_id): return ['chat-1', 'chat-2'] if session_id == 'chat-2' else [session_id]
    def search(self, words, *, roles, limit, offset=0, sessions=None):
        self.asked.append([words, roles, limit, offset, sessions])
        word = words.split(' OR ')[0].rstrip('*').strip('"')
        return [{'id': n, 'session_id': 'chat-2', 'role': row['role'], 'snippet': row.get('snippet') or f'>>>{word}<<<'} for n, row in enumerate(self.rows)][offset:offset + limit]
    def message(self, session_id, row):
        self.read.append([session_id, row])
        return None if self.rows[row].get('gone') else {'id': row, **self.rows[row]}
def found(rows, text='heron', **how):
    store = Store(rows)
    return [one['row']['id'] for one in search.said(store, text, 'chat-1', **how)], store
person = lambda words, name='Mona', **more: {'role': 'user', 'content': f'Message from {name}: {words}', **more}
reply = lambda words, **more: {'role': 'assistant', 'content': words, **more}
out = {}
rows, store = found([person('the heron'), reply('a heron'), reply('heron', gone=True)])
out['both'] = [rows, store.asked[0], store.read]
out['unsaid'] = found([
    reply('looking at the heron', tool_calls=[{'function': {'name': 'terminal'}}]),
    person('good morning', 'Heron Smith'),
    person('good morning', 'Heron Smith (Claude)'),
    {'role': 'user', 'content': '[System: the heron model is in use now]'},
    {'role': 'user', 'content': '@file:' + '/work/a/heron.pdf\n\nMessage from Mona: read it'},
])[0]
out['said'] = found([
    person('a heron', 'Heron Smith'),
    {'role': 'user', 'content': '@file:' + '/work/a/b.pdf\n\nMessage from Mona: the Heron'},
    {'role': 'user', 'content': [{'type': 'text', 'text': 'Message from Mona: heron'}, {'type': 'image_url'}]},
    {'role': 'user', 'content': 'Message from 🤖 Reach (@ag-1): a heron'},
    {'role': 'user', 'content': '[Cronjob "Weekly" output — reply if needed.]\nthe heron'},
])[0]
out['most'] = [len(found([reply('heron')] * 30, most=5)[0]), found([reply('heron')] * 30, most=5)[1].read[-1]]
rows, store = found([person('good morning', 'Heron')] * 9 + [reply('heron')], page=2, walked=6)
out['walked'] = [rows, len(store.asked)]
whole = person('x' * 19994 + ' heron')
out['whole'] = search.said(Store([whole]), 'heron', 'chat-1')[0]['row']['content'] == whole['content']
out['long'] = [found([reply('heron ' + 'x' * size)] * 9)[0] for size in (90000, 500000)]
print(json.dumps(out))
`;
test('the words said in a Team chat are found with their messages, and nothing nobody said', () => {
 const run = spawnSync('python3', ['-', plugin], { input: teamChat, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
 assert.equal(run.status, 0, run.stderr);
 const out = JSON.parse(run.stdout);
 // Only the chat's own sessions are searched, those before its last compression among them; a row no page shows is left out.
 assert.deepEqual(out.both, [[0, 1], ['heron*', ['user', 'assistant'], 50, 0, ['chat-1', 'chat-2']], [['chat-2', 0], ['chat-2', 1], ['chat-2', 2]]]);
 // Not beside a call, in the writer's name, in the Engine's own words or in a file's name.
 assert.deepEqual(out.unsaid, []);
 assert.deepEqual(out.said, [0, 1, 2, 3, 4]);
 // It ends once enough are found, and after so many hits nobody said.
 assert.deepEqual(out.most, [5, ['chat-2', 4]]);
 assert.deepEqual(out.walked, [[], 3]);
 // Each told whole, its last words too, and no more of them than one answer holds.
 assert.equal(out.whole, true);
 assert.deepEqual(out.long, [[0, 1, 2, 3], [0]]);
});

// A hit in a person's own Conversation says the message it is in (#5299), so the chat opens at the words.
const placed = String.raw`
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('session_search', sys.argv[1])
search = importlib.util.module_from_spec(spec)
spec.loader.exec_module(search)
class Store:
    def __init__(self, rows): self.rows, self.read = rows, []
    def tip(self, session_id): return {'root': 'tip'}.get(session_id, session_id)
    def landing(self, session_id): return self.tip(session_id)
    def lineage(self, session_id): return ['root', 'tip'] if session_id == 'tip' else [session_id]
    def search(self, words, *, roles, limit, offset=0, sessions=None):
        return [{'id': n, 'session_id': row['in'], 'role': row['role'], 'snippet': '>>>heron<<<'} for n, row in enumerate(self.rows) if row['in'] in sessions][offset:offset + limit]
    def message(self, session_id, row):
        self.read.append([session_id, row])
        return None if self.rows[row].get('gone') else {'id': row, **self.rows[row]}
def found(rows, sessions):
    store = Store(rows)
    return [[hit['session'], hit['row']['id'] if 'row' in hit else None, sorted(hit)] for hit in search.find(store, 'heron', sessions, limit=100)], store.read
reply = lambda where, **more: {'in': where, 'role': 'assistant', 'content': 'the heron', **more}
out = {'one': found([reply('root'), reply('tip'), reply('tip', tool_calls=[{'id': 'c'}]), reply('other')], ['root'])}
out['gone'] = found([reply('mine', gone=True)], ['mine'])[0]
out['many'] = [hit[1] is not None for hit in found([reply(f's{n}') for n in range(15)], [f's{n}' for n in range(15)])[0]]
out['long'] = [hit[1] for hit in found([reply(f's{n}', content='x' * 250000) for n in range(3)], ['s0', 's1', 's2'])[0]]
print(json.dumps(out))
`;
test('a hit names the message it is in, unless it stands beside a call or no page shows it', () => {
 const run = spawnSync('python3', ['-', plugin], { input: placed, encoding: 'utf8' });
 assert.equal(run.status, 0, run.stderr);
 const out = JSON.parse(run.stdout);
 // Read from the session the page reads, one before its compression too; nobody else's is read.
 assert.deepEqual(out.one, [[['root', 0, ['role', 'row', 'session', 'snippet']], ['root', 1, ['role', 'row', 'session', 'snippet']], ['root', null, ['role', 'session', 'snippet']]], [['tip', 0], ['tip', 1], ['tip', 2]]]);
 assert.deepEqual(out.gone, [['mine', null, ['role', 'session', 'snippet']]]);
 // The first Conversations alone, and no more words than one answer holds.
 assert.deepEqual(out.many, [...Array(12).fill(true), false, false, false]);
 assert.deepEqual(out.long, [0, null, null]);
});

// #5465: many Agents' profiles searched in one request, each by itself.
const many = String.raw`
import asyncio, importlib.util, json, sys, time
spec = importlib.util.spec_from_file_location('session_search', sys.argv[1])
search = importlib.util.module_from_spec(spec)
spec.loader.exec_module(search)
async def run(names, hang=(), **how):
    at_once, most, begun, free = 0, 0, [], asyncio.Event()
    async def one(name):
        nonlocal at_once, most
        begun.append(name); at_once += 1; most = max(most, at_once)
        await (free.wait() if name in hang else asyncio.sleep(0.005))
        at_once -= 1
        return {'of': name}
    from_ = time.monotonic()
    answers = await search.together(names, one, **how)
    took = time.monotonic() - from_
    free.set(); await asyncio.sleep(0.01)
    return [answers, most, len(begun), took]
names = [f'p{n}' for n in range(9)]
out = {'all': asyncio.run(run(names, at_once=3)), 'hung': asyncio.run(run(names, hang=names[:3], patience=0.05, seconds=0.5)), 'stuck': asyncio.run(run(names, hang=names[:3], at_once=3, patience=9, seconds=0.2))}
out['under'] = search.SECONDS
print(json.dumps(out))
`;
test('many profiles are searched in turn, and one that does not end holds back no other and is told as not read', () => {
 const run = spawnSync('python3', ['-', plugin], { input: many, encoding: 'utf8' });
 assert.equal(run.status, 0, run.stderr);
 const out = JSON.parse(run.stdout); const names = Array.from({ length: 9 }, (_, n) => ({ of: `p${n}` }));
 assert.deepEqual(out.all.slice(0, 3), [names, 3, 9]);
 assert.deepEqual(out.hung[0], [null, null, null, ...names.slice(3)]);
 // One that waited for a place until the end was never begun.
 assert.deepEqual([out.stuck[0], out.stuck[2]], [Array(9).fill(null), 3]);
 for (const [, , , took] of [out.hung, out.stuck]) assert.ok(took < 2, `${took}`);
 // gtmworks waits 5 s for the answer (lib/engine/wire.mjs requestTime).
 assert.ok(out.under < requestTime / 1000);
});
