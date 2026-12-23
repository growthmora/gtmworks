import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// #4203 (ADR 0078): the plugin keeps the Engine's listener's file the same as each Agent's own, through Hermes's own
// writer. The module runs with stand-ins for the four Hermes functions it calls, so no Engine is needed; the pinned
// Engine itself is scripts/check-install-agent-event.mjs's.
const plugin = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib/engine/gtmworks-plugin');
const script = String.raw`
import copy, importlib.util, json, pathlib, sys, types
files, writes, home = {}, [], [None]
def module(name, **parts):
    made = types.ModuleType(name); made.__dict__.update(parts); sys.modules[name] = made; return made
def mutate(change):
    held = files.setdefault(home[-1], {}); writes.append(home[-1]); return change(held)
store = module('hermes_cli.webhook', _load_subscriptions=lambda: copy.deepcopy(files.get(home[-1], {})), _mutate_subscriptions=mutate)
module('hermes_cli', webhook=store)
there = set()
module('hermes_cli.profiles', get_profile_dir=lambda name: name, profile_exists=lambda name: name in there)
module('hermes_constants', set_hermes_home_override=lambda value: home.append(value), reset_hermes_home_override=lambda token: home.pop())
spec = importlib.util.spec_from_file_location('webhooks', pathlib.Path(sys.argv[1]) / 'webhooks.py')
webhooks = importlib.util.module_from_spec(spec); spec.loader.exec_module(webhooks)

one, two, gone = 'co-' + '1' * 32, 'ag-' + '2' * 32, 'ag-' + '3' * 32
there |= {one, two}
files[one] = {'lead': {'secret': 's1', 'prompt': 'Read {name}', 'events': ['form.submitted'], 'cron_job': 'job2', 'skills': ['a'], 'deliver_extra': {'chat_id': '1'}}, f'{one}-all': {'secret': 's2', 'prompt': 'Sum it up', 'enabled': False}}
files[two] = {'lead': {'secret': 's3', 'prompt': ''}}
mark = {'copied_by': 'gtmworks'}
# A route Hermes's own command made for the Agent in the root's file, with fields the Agent's page does not know.
command = {'secret': 's7', 'profile': one, 'cron_job': 'job1', 'prompt': 'as typed'}
files['default'] = {'root-own': {'secret': 's4', 'prompt': 'mine'}, f'{gone}-old': {'secret': 's5', 'profile': gone, **mark},
    f'{one}-deleted': {'secret': 's6', 'profile': one, **mark}, f'{one}-payment': command, f'{gone}-kept': {'secret': 's8', 'profile': gone}}
out = {'one': webhooks.settle(one), 'two': webhooks.settle(two)}
out['files'] = copy.deepcopy(files)
before = len(writes); out['again'] = webhooks.settle(one); out['writes'] = len(writes) - before
files[one].pop(f'{one}-lead'); webhooks.settle(one); out['removed'] = sorted(files['default'])
# Hermes's own command run again for a webhook already completed, and a route that only delivers its words.
files[one]['all'] = {'secret': 'new', 'prompt': 'Again', 'cron_job': 'job9'}
files[one]['tell'] = {'secret': 's9', 'prompt': 'Paid: {sum}', 'deliver_only': True, 'deliver': 'slack'}
webhooks.settle(one); out['redone'] = [files['default'][f'{one}-{name}'] for name in ('all', 'tell')]; out['own'] = sorted(files[one])
def refusal(name):
    try: webhooks.settle(name)
    except Exception as error: return type(error).__name__
out['refused'] = [refusal(name) for name in ('default', '../x', '', gone)]
out['lead'] = webhooks.LEAD
print(json.dumps(out))
`;

test('an Agent\'s webhooks are the same in its own file and the listener\'s, named and bound to it, and no other route is touched', () => {
 const ran = spawnSync('python3', ['-I', '-c', script, plugin], { encoding: 'utf8' });
 assert.equal(ran.status, 0, ran.stderr);
 const out = JSON.parse(ran.stdout), one = `co-${'1'.repeat(32)}`, two = `ag-${'2'.repeat(32)}`, gone = `ag-${'3'.repeat(32)}`;
 const untouched = ['root-own', `${one}-payment`, `${gone}-kept`];
 assert.deepEqual(out.one, [
  { name: 'all', description: '', events: [], prompt: 'Sum it up', deliver: 'log', enabled: false, secret_set: true },
  { name: 'lead', description: '', events: ['form.submitted'], prompt: 'Read {name}', deliver: 'log', enabled: true, secret_set: true },
 ], 'read in the person\'s own words, with no secret');
 const root = out.files.default;
 assert.deepEqual(Object.keys(root).sort(), [`${two}-lead`, `${one}-all`, `${one}-lead`, ...untouched].sort(), 'this module\'s copies of a removed Agent\'s and a deleted route are gone, and no other route');
 assert.deepEqual(root[`${one}-payment`], { secret: 's7', profile: one, cron_job: 'job1', prompt: 'as typed' }, 'a route Hermes\'s own command made is as it was');
 assert.deepEqual([root[`${one}-lead`].cron_job, root[`${one}-lead`].skills, root[`${one}-lead`].deliver_extra], ['job2', ['a'], { chat_id: '1' }], 'copied whole');
 for (const [profile, file] of [[one, out.files[one]], [two, out.files[two]]]) for (const [name, route] of Object.entries(file)) {
  assert.equal(route.profile, profile);
  assert.deepEqual(root[name], route, 'Hermes compares the whole route when it admits the Run');
 }
 // Hermes writes the first 80 characters of a prompt to its log: they are never the event's.
 assert.ok(out.lead.length > 80);
 assert.equal(out.files[one][`${one}-lead`].prompt, `${out.lead}Read {name}`);
 assert.equal(out.files[one][`${one}-all`].prompt, `${out.lead}Sum it up\n\nThe event:\n{__raw__}`, 'the event is in a prompt that names no part of it');
 assert.equal(out.files[two][`${two}-lead`].prompt, `${out.lead}The event:\n{__raw__}`);
 assert.deepEqual(out.again, out.one);
 assert.equal(out.writes, 0, 'nothing changed is nothing written');
 assert.deepEqual(out.removed, [`${two}-lead`, `${one}-all`, ...untouched].sort());
 const [again, tell] = out.redone;
 assert.deepEqual([again.secret, again.cron_job, again.enabled], ['new', 'job9', false], 'the newer record is kept, and one switched off stays off');
 assert.equal(tell.prompt, 'Paid: {sum}', 'words sent to people are as written');
 assert.deepEqual(out.own, [`${one}-all`, `${one}-tell`]);
 assert.deepEqual(out.refused, ['Invalid', 'Invalid', 'Invalid', 'Missing']);
});
