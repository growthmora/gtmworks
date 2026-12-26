import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// #5331: what keeps a secret that goes to an App out of the Engine's own log leans on the Engine (gtmworks-plugin/secret_call.py), so
// each bump of the pin runs both probes again and records them. The bump fails here until the recorded runs name the image the pin
// names and found the value nowhere.
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const pinned = /^\s*image: (nousresearch\/hermes-agent:\S+)$/m.exec(read('scripts/engine-template.yml'))?.[1];
const recorded = name => { const text = read(`docs/engine-probes/${name}.md`); return text.slice(text.indexOf('# The run')); };

for (const name of ['secret-argument', 'webhook-vercel']) test(`the ${name} probe is recorded on the Engine image the pin names, with every answer as expected`, () => {
 assert.ok(pinned, 'scripts/engine-template.yml pins an Engine image');
 const run = recorded(name);
 assert.ok(run.includes(`engine ${pinned}\n`), `run \`sh docs/engine-probes/${name}/run.sh\` on the new pin and record it in docs/engine-probes/${name}.md`);
 assert.match(run, /^every answer is as recorded$/m); assert.doesNotMatch(run, /ANSWER CHANGED/);
 assert.ok(read('docs/agents/checks.md').includes(`docs/engine-probes/${name}/run.sh`), 'the pin bump\'s checklist names it');
});

test('in the recorded runs a guarded value arrived and is nowhere, at both log levels, and the search does find one that is not guarded', () => {
 const rows = [...recorded('secret-argument').matchAll(/^(default|DEBUG) (\S+): it arrived.*: (\[.*\])$/gm)].map(([, level, way, said]) => [`${level} ${way}`, JSON.parse(said)]);
 const guarded = rows.filter(([way]) => !way.includes('bare-'));
 assert.deepEqual(guarded.map(([way]) => way), ['default', 'DEBUG'].flatMap(level => ['put', 'refuse', 'reject', 'log', 'garble', 'cutreject', 'cutlog'].map(way => `${level} ${way}`)));
 for (const [way, said] of guarded) assert.deepEqual(said, [true, [], [], 'nothing'], way);
 const bare = rows.filter(([way]) => way.includes('bare-'));
 assert.deepEqual(bare.filter(([, [, whole, pieces]]) => whole.length + pieces.length).map(([way]) => way), ['default bare-log', 'default bare-garble', 'default bare-reject', 'DEBUG bare-put']);
 const chat = recorded('webhook-vercel');
 assert.match(chat, /^V10 the secret in .*: \[\]$/m); assert.match(chat, /^V11 .*: true$/m);
});
