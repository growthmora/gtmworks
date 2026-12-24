import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// A Routine's run history read to its end (gtmworks-plugin/routine_history.py), over the plugin's own Python. The Engine's
// answer stops at its newest hundred runs, here at six; what lies past it is the job's sessions, asked by place.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sys
spec = importlib.util.spec_from_file_location('routine_history', pathlib.Path(sys.argv[1]) / 'routine_history.py')
history = importlib.util.module_from_spec(spec); spec.loader.exec_module(history)
FULL, out = 6, {}
def run(at, **more): return {'id': f'local-{at}', 'started_at': float(at), 'message_count': 2, **more}
def walk(sessions, notes=(), limit=4, ran=lambda row: True, meanwhile=None):
    pages, before, reads = [], None, [0]
    while True:
        held = sorted(sessions, key=lambda row: -row['started_at'])
        def read(most, place): reads[0] += 1; return held[place:place + most]
        newest = sorted([*held[:FULL], *notes], key=lambda row: -row['started_at'])[:FULL]
        rows, more = history.page(newest, FULL, read, limit, before, ran)
        pages.append([int(row['started_at']) for row in rows])
        if not more: return pages, reads[0]
        before = rows[-1]['started_at']
        if meanwhile: sessions.append(meanwhile(len(pages)))
out['all'] = [walk([run(n) for n in range(1, held + 1)])[0] for held in (0, 4, 5, 6, 13)]
out['meanwhile'] = walk([run(n) for n in range(1, 14)], meanwhile=lambda n: run(100 + n))[0]
out['far'] = walk([run(n) for n in range(1, 2001)], limit=100)[1]
# A fire that left no session, among the newest; and looks that woke nobody all through.
out['notes'] = walk([run(n) for n in range(1, 10)], notes=[{'id': 'cron_output:x', 'started_at': 7.5}])[0]
out['looks'] = walk([run(n, message_count=n % 5 == 0 and 2 or 0) for n in range(1, 41)], ran=lambda row: row['message_count'])[0]
print(json.dumps(out))
`;
const said=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
const out=JSON.parse(said.stdout||'null');

test('every run is listed once, newest first, to the first there is',()=>{
 assert.equal(said.status,0,said.stderr);
 const upto=(/** @type {number} */ held)=>Array.from({length:held},(_,n)=>held-n);
 assert.deepEqual(out.all.map((/** @type {number[][]} */ pages)=>pages.flat()),[0,4,5,6,13].map(upto));
 assert.deepEqual(out.all.map((/** @type {number[][]} */ pages)=>pages.length),[1,1,2,2,4],'and a full last page promises no more');
});
test('a run that starts between two pages repeats none and hides none',()=>assert.deepEqual(out.meanwhile.flat(),[13,12,11,10,9,8,7,6,5,4,3,2,1]));
test('a page of the oldest runs is found by halves, not by reading all that came since',()=>assert.ok(out.far<19*24,`${out.far} reads for twenty pages of two thousand runs`));
test('a fire that left no session is in its place among them',()=>assert.deepEqual(out.notes.flat(),[9,8,7,7,6,5,4,3,2,1]));
test('the looks that woke nobody are left out on every page, however many lie between two runs',()=>assert.deepEqual(out.looks,[[40,35,30,25],[20,15,10,5]]));
