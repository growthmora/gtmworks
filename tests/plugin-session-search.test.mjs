import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// gtmworks's plugin searches the sessions it is named and no other (session_search.py): over the plugin's own Python, with a
// stand-in of the Engine's store that pages its hits as `search_messages` does. scripts/plugin-walk.mjs walks the same route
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
    def search_messages(self, *, query, role_filter, limit, offset, fields):
        self.asked.append([query, role_filter, limit, offset])
        return [{'session_id': one, 'role': 'user', 'snippet': f'{one} {n}'} for n, one in enumerate(self.hits)][offset:offset + limit]
    def get_compression_tip(self, session_id):
        return self.chains.get(session_id, session_id)
out = {}
store = Store(['other'] * 7 + ['mine', 'other', 'mine-2'])
out['far'] = [[hit['session'], hit['snippet']] for hit in search.find(store, 'launch "the week"', ['mine', 'mine-2'], limit=5, page=3)]
out['asked'] = store.asked
out['enough'] = [len(search.find(store := Store(['mine', 'mine-2', 'mine-3'] * 3), 'x', ['mine', 'mine-2', 'mine-3'], limit=2, page=3)), len(store.asked)]
out['walked'] = [search.find(store := Store(['other'] * 50), 'x', ['mine'], limit=5, page=3, walked=9), len(store.asked)]
chain = {'root': 'tip', 'middle': 'tip'}
out['chain'] = [[hit['session'] for hit in search.find(Store(['middle', 'other'], chain), 'x', [asked], limit=5)] for asked in ('root', 'tip')]
out['one'] = len(search.find(Store(['mine'] * 9), 'x', ['mine'], limit=5))
print(json.dumps(out))
`;

test('a session\'s hits are found however many of other sessions rank before them', () => {
 const run = spawnSync('python3', ['-', plugin], { input: script, encoding: 'utf8' });
 assert.equal(run.status, 0, run.stderr);
 const out = JSON.parse(run.stdout);
 // Past two whole pages of another's, each word a prefix and a phrase as typed, in what was said alone.
 assert.deepEqual(out.far, [['mine', 'mine 7'], ['mine-2', 'mine-2 9']]);
 assert.deepEqual(out.asked, [0, 3, 6, 9].map(offset => ['launch* "the week"', ['user', 'assistant'], 3, offset]));
 // It stops once enough sessions are found, and after so many hits of nobody's.
 assert.deepEqual(out.enough, [2, 1]);
 assert.deepEqual(out.walked, [[], 3]);
 // A hit in an earlier part of a compressed session is told by the name the session was asked by.
 assert.deepEqual(out.chain, [['root'], ['tip']]);
 // A few hits of one session, as the caller may leave the first out.
 assert.equal(out.one, 3);
});
