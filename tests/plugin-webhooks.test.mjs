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
import copy, importlib.util, json, pathlib, re, sys, types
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
files[one]['all'] = {'secret': 'new', 'prompt': 'Again', 'cron_job': 'job9', 'signature': 'generic'}
files[one]['tell'] = {'secret': 's9', 'prompt': 'Paid: {sum}', 'deliver_only': True, 'deliver': 'slack', 'signature': 'github'}
webhooks.settle(one); out['redone'] = [files['default'][f'{one}-{name}'] for name in ('all', 'tell')]; out['own'] = sorted(files[one])
# What a Run is told, from the message as Hermes renders it (webhook.py _render_prompt): the whole event cut at 4,000
# characters and a list at 2,000, each letter that is not English written as six.
def rendered(prompt, payload):
    def part(found):
        key = found.group(1)
        if key == '__raw__': return json.dumps(payload, indent=2)[:4000]
        value = payload
        for name in key.split('.'): value = value.get(name, '{' + key + '}') if isinstance(value, dict) else '{' + key + '}'
        return json.dumps(value, indent=2)[:2000] if isinstance(value, (dict, list)) else str(value)
    return re.sub(r'\{([a-zA-Z0-9_.]+)\}', part, prompt)
def told(name, payload, prompt=None, platform='webhook', **route):
    home.append(one)
    if prompt is not None: files[one][f'{one}-{name}'] = {'secret': 's', 'prompt': prompt, **route}; webhooks.settle(one)
    text = rendered(files[one][f'{one}-{name}']['prompt'], payload)
    event = types.SimpleNamespace(text=text, raw_message=payload, source=types.SimpleNamespace(platform=types.SimpleNamespace(value=platform), user_name=f'{one}-{name}'))
    said = webhooks.whole(event); home.pop()
    return [text, said and [said['action'], said['text']]]
form = {'questions': [{'n': n, 'kind': 'text'} for n in range(90)], 'answers': [f'إجابة رقم {n}' for n in range(90)], 'customer': {'name': 'منى'}}
out['whole'] = told('whole', form, 'Sum it up'); out['parts'] = told('parts', form, '{customer.name} said {answers} to {nothing}')
out['small'] = told('whole', {'name': 'Mona', 'type': 'form'}); out['huge'] = told('whole', {'text': 'x' * 200000})
out['odd'] = [told('whole', payload)[1] for payload in ([1, 2], 'words')] + [told('whole', {'text': 'ص\ud83d'})[1][1][-9:]]
out['others'] = [told('whole', form, platform='telegram')[1]]
files[one][f'{one}-theirs'] = {'secret': 's', 'prompt': 'As typed {__raw__}'}; home.append(one); out['others'].append(told('theirs', form)[1]); home.pop()
# One that hands its events to a Routine does not pass the hook, so it says that it is cut, one completed before that too.
files[one][f'{one}-job'] = {'secret': 's', 'cron_job': 'j', 'prompt': f'{webhooks.LEAD}Record it{webhooks.WHOLE}', 'profile': one, **mark}
out['routine'] = [next(route['prompt'] for route in webhooks.settle(one) if route['name'] == 'job'), files[one][f'{one}-job']['prompt']]
def refusal(name):
    try: webhooks.settle(name)
    except Exception as error: return type(error).__name__
out['refused'] = [refusal(name) for name in ('default', '../x', '', gone)]
out['lead'] = webhooks.LEAD
print(json.dumps(out))
`;

let out;
test('an Agent\'s webhooks are the same in its own file and the listener\'s, named and bound to it, and no other route is touched', () => {
 const ran = spawnSync('python3', ['-I', '-c', script, plugin], { encoding: 'utf8' });
 assert.equal(ran.status, 0, ran.stderr);
 out = JSON.parse(ran.stdout); const one = `co-${'1'.repeat(32)}`, two = `ag-${'2'.repeat(32)}`, gone = `ag-${'3'.repeat(32)}`;
 const untouched = ['root-own', `${one}-payment`, `${gone}-kept`];
 assert.deepEqual(out.one, [
  { name: 'all', description: '', events: [], prompt: 'Sum it up', deliver: 'log', enabled: false, secret_set: true, power: 'read', routine: null, filters: null, skills: [] },
  { name: 'lead', description: '', events: ['form.submitted'], prompt: 'Read {name}', deliver: 'log', enabled: true, secret_set: true, power: 'full', routine: { id: 'job2', name: null, own: false, to_team_chat: false }, filters: null, skills: ['a'] },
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
 assert.deepEqual([again.signature, tell.signature], [undefined, 'github'], 'Hermes\'s own default would refuse GitHub\'s signature; one a person named is kept (#4864)');
 assert.equal(tell.prompt, 'Paid: {sum}', 'words sent to people are as written');
 assert.deepEqual(out.own, [`${one}-all`, `${one}-tell`]);
 assert.deepEqual(out.refused, ['Invalid', 'Invalid', 'Invalid', 'Missing']);
});

// #4349
test('a Run is told the whole event in its own letters, where Hermes cut it and wrote it in escapes', () => {
 const [cut, [action, whole]] = out.whole;
 assert.ok(!cut.includes('"customer"') && cut.includes('questions'), 'as Hermes writes it: the questions, and no answer');
 assert.equal(action, 'rewrite'); assert.ok(whole.startsWith(`${out.lead}Sum it up\n\nThe event:\n{`));
 for (const part of ['إجابة رقم 0', 'إجابة رقم 89', '"name": "منى"']) assert.ok(whole.includes(part), part);
 assert.deepEqual(JSON.parse(whole.slice(whole.indexOf('{'))).answers.length, 90, 'the event as it came');
 const [part, [, parts]] = out.parts;
 assert.ok(!part.includes('89')); assert.match(parts, /منى said \[\n {2}"إجابة رقم 0"[\s\S]*"إجابة رقم 89"\n\] to \{nothing\}$/);
 assert.equal(out.small[1], null, 'an event Hermes wrote whole is left as it is');
 assert.match(out.huge[1][1].slice(-80), /x\n\(Cut here: this is the first 50,000 of its 200,016 characters\.\)$/, 'one too large says that it is cut');
 assert.deepEqual(out.odd.slice(0, 2), [null, null]); assert.match(out.odd[2], /ص\?"\n\}$/, 'half a letter stops nothing');
 assert.deepEqual(out.others, [null, null], 'no other message and no other route is touched');
 assert.deepEqual(out.routine, ['Record it', `${out.lead}Record it\n\nThe event, cut after its first 4,000 characters:\n{__raw__}`]);
});

// #5330: a full webhook's Run has the tools a plugin of Hermes's catalogue added, as a Routine's has; a read one's has none.
const outside = String.raw`
import importlib.util, json, pathlib, sys, types
def module(name, **parts):
    made = types.ModuleType(name); made.__dict__.update(parts); sys.modules[name] = made; return made
folder, run = pathlib.Path(sys.argv[1]), [None]
module('agent'); module('agent.subagent_lifecycle', get_active_subagent_parent=lambda: run[0])
routes = {'full': {'copied_by': 'gtmworks', 'power': 'full'}, 'read': {'copied_by': 'gtmworks', 'power': 'read'}, 'old': {'copied_by': 'gtmworks'}, 'job': {'copied_by': 'gtmworks', 'own_routine': True, 'cron_job': 'j1'}}
module('hermes_cli', webhook=module('hermes_cli.webhook', _load_subscriptions=lambda: routes))
module('tools'); module('tools.registry', registry=types.SimpleNamespace(get_toolset_for_tool=lambda tool: tool))
module('cron'); module('cron.jobs', resolve_job_ref=lambda ref: {'id': {'Webhook: job': 'j1'}.get(ref, ref)})
package = module('gtmworks'); package.__path__ = [str(folder)]
from gtmworks import agent_plugins, webhook_tool
agent_plugins.toolsets = lambda: {'theirs'}
def call(user, tool='theirs', platform='webhook'):
    run[0] = types.SimpleNamespace(platform=platform, _user_id=user); return agent_plugins.outside(tool) is None
ask = lambda **args: webhook_tool.its_own(args) is None
print(json.dumps({'webhook:' + name: call('webhook:' + name) for name in [*routes, 'none']} | {'nobody': call(None), 'other': call('webhook:read', 'web'), 'chat': call(None, platform='tui'),
    'jobs': [ask(action='update', job_id='j1'), ask(action='remove', job_id='Webhook: job'), ask(action='update', job_id='j2'), ask(action='run', job_id='j1'), ask(action='list')]}))
`;
test('a tool of a catalogue plugin runs in a full webhook\'s Run alone, and nobody widens a webhook\'s own Routine with the scheduling tool', () => {
 const ran = spawnSync('python3', ['-c', outside, plugin], { encoding: 'utf8', env: { PATH: process.env.PATH, PYTHONDONTWRITEBYTECODE: '1' } });
 assert.equal(ran.status, 0, ran.stderr);
 assert.deepEqual(JSON.parse(ran.stdout), { 'webhook:full': true, 'webhook:read': false, 'webhook:old': false, 'webhook:job': false, 'webhook:none': false, nobody: false, other: true, chat: true, jobs: [false, false, true, true, true] });
});
