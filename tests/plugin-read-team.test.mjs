import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #1886: asked for a Card or a Routine "for the right Agent", the main Agent read the team by searching past sessions and
// guessing, and made a second Agent and a second Routine for one job. The read tool answers the whole team from the
// Engine's own data inside the Engine: every Agent's profile and speciality, and the Routines on each profile, the main
// Agent's own included, with schedule, zone, delivery, state and next run. It changes nothing. The plugin's Python runs
// on real profile folders, with stand-ins for the Engine's own modules: each profile's jobs are read through the Engine's
// cron store for a named profile (hermes_cli/web_server_cron.py _call_cron_for_profile, list_jobs with the paused ones
// included), as the pinned release keeps them (docs/engine-probes/team-routine.md).
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sys, tempfile, types
import yaml

plugin = pathlib.Path(sys.argv[1])
base = pathlib.Path(tempfile.mkdtemp())
main = base / ('co-' + 'c' * 32)
writer = base / ('ag-' + 'b' * 32)
analyst = base / ('ag-' + 'a' * 32)
unnamed = base / ('ag-' + 'd' * 32)
space = base / ('cs-' + 'c' * 32)
for home in (main, writer, analyst, unnamed, space):
    home.mkdir()
    (home / 'config.yaml').write_text('{}', encoding='utf-8')

class Profile:
    def __init__(self, home, display, description=''):
        self.name = home.name
        self.display_name = display
        self.description = description

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module

# An unnamed Agent's own profile is still being made: the read tool leaves it out, as the other team tools do.
listed = [Profile(main, ''), Profile(writer, 'Writer', 'Writes the weekly post.'), Profile(analyst, 'Analyst', 'Reads the board.'),
          Profile(unnamed, ''), Profile(space, 'Shared space')]
profiles = stub('hermes_cli.profiles', list_profiles=lambda: list(listed))
stub('hermes_cli', profiles=profiles)
stub('hermes_cli.config', read_user_config_raw=lambda path: yaml.safe_load(pathlib.Path(path).read_text(encoding='utf-8')) or {})
home = {'value': main}
stub('hermes_constants', get_hermes_home=lambda: home['value'])
stub('utils', atomic_yaml_write=lambda path, data, sort_keys=False: pathlib.Path(path).write_text(yaml.safe_dump(data), encoding='utf-8'))

def jobs(home):
    store = home / 'cron' / 'jobs.json'
    return json.loads(store.read_text())['jobs'] if store.exists() else []

def keep(home, *entries):
    store = home / 'cron' / 'jobs.json'
    store.parent.mkdir(exist_ok=True)
    store.write_text(json.dumps({'jobs': list(entries)}))

def job(ident, name, expr, zone, deliver, on, next_run):
    entry = {'id': ident, 'name': name, 'schedule': {'kind': 'cron', 'expr': expr, 'display': expr}, 'schedule_display': expr,
             'timezone': zone, 'deliver': deliver, 'enabled': on, 'state': 'scheduled' if on else 'paused', 'next_run_at': next_run}
    return entry

# The main Agent's own Routines, one on and one paused, and the Writer's: the read tool answers both profiles.
keep(main, job('aaaaaaaaaaaa', 'Thursday report', '0 16 * * 4', 'Africa/Cairo', 'local', True, '2026-12-10T16:00:00+02:00'),
          job('bbbbbbbbbbbb', 'Old daily digest', '0 9 * * *', 'Africa/Cairo', 'bot-chat', False, '2026-12-09T09:00:00+02:00'))
keep(writer, job('cccccccccccc', 'Weekly marketing report', '0 9 * * 4', 'Africa/Cairo', 'bot-chat', True, '2026-12-10T09:00:00+02:00'))

# The Engine's own read of a named profile's jobs, as the cron route's list makes it: that profile's store alone, paused
# jobs included, each row naming its profile.
asked = []
def _call_cron_for_profile(profile, func_name, *args):
    asked.append([profile, func_name, list(args)])
    return [dict(entry, profile=profile) for entry in jobs(base / str(profile))]
stub('hermes_cli.web_server_cron', _call_cron_for_profile=_call_cron_for_profile)

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)

def snapshot():
    return {str(path.relative_to(base)): path.read_bytes() for path in sorted(base.rglob('*')) if path.is_file()}

out = {}
module.marks.read = lambda session: None
before = snapshot()
out['unmarked'] = json.loads(module.read_team({}, session_id='s'))
out['unchanged_unmarked'] = snapshot() == before
module.marks.read = lambda session: {'person': 'member-1', 'until': 9e9, 'tools': ['connections']}
out['sign_in_only'] = json.loads(module.read_team({}, session_id='s'))
out['unchanged_refused'] = snapshot() == before
out['asked_refused'] = list(asked)

module.marks.read = lambda session: {'person': 'owner-1', 'until': 9e9, 'tools': ['make', 'connections']}
before = snapshot()
out['team'] = json.loads(module.read_team({}, session_id='s'))
out['unchanged'] = snapshot() == before
out['asked'] = asked
out['team_rule'] = module.TEAM_RULE
out['description'] = module.READ_SCHEMA['description']
registered = []
class Context:
    def register_system_prompt_section(self, *a, **k): pass
    def register_hook(self, *a, **k): pass
    def register_tool(self, name, **k): registered.append(name)
module.register(Context())
out['registered_main'] = list(registered)
registered.clear()
home['value'] = writer
module.register(Context())
out['registered_agent'] = list(registered)
print(json.dumps(out))
`;

const run=()=>{
 const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr||ran.stdout);
 return JSON.parse(ran.stdout);
};

test('the read tool answers every Agent of the team with its speciality, and each profile\'s Routines, the main Agent\'s under the main Agent', () => {
 const {team}=run();
 assert.equal(team.success,true,JSON.stringify(team));
 assert.deepEqual(team.agents.map(agent=>[agent.name,agent.main,agent.speciality]),
  [['Lead',true,''],['Analyst',false,'Reads the board.'],['Writer',false,'Writes the weekly post.']],
  'the main Agent first, then every named Agent with what it does; an unnamed profile is left out');
 // The main Agent's own Routines are listed under it, in the Engine's own fields: schedule, zone, delivery, state, next run.
 assert.deepEqual(team.agents[0].routines.map(one=>[one.name,one.schedule,one.timezone,one.deliver,one.state,one.next_run_at]),
  [['Thursday report','0 16 * * 4','Africa/Cairo','local','on','2026-12-10T16:00:00+02:00'],
   ['Old daily digest','0 9 * * *','Africa/Cairo','bot-chat','paused',null]]);
 assert.deepEqual(team.agents[2].routines.map(one=>[one.name,one.schedule,one.timezone,one.deliver,one.state,one.next_run_at]),
  [['Weekly marketing report','0 9 * * 4','Africa/Cairo','bot-chat','on','2026-12-10T09:00:00+02:00']]);
 assert.deepEqual(team.agents[1].routines,[],'an Agent with no Routine answers none');
 // Each profile was read through the Engine's own named-profile list, with its paused jobs included.
});

test('the read tool refuses outside an Administrator\'s private session, with the team tools\' reason, and asks the Engine nothing', () => {
 const {unmarked,sign_in_only,asked_refused,unchanged_unmarked,unchanged_refused}=run();
 for(const answer of [unmarked,sign_in_only]) {
  assert.equal(answer.success,false);
  assert.match(answer.error,/Only an Administrator of this Company can see the team/);
  assert.match(answer.error,/private Conversation with the main Agent/);
 }
 assert.deepEqual(asked_refused,[],'no profile\'s jobs are read');
 assert.equal(unchanged_unmarked,true);
 assert.equal(unchanged_refused,true);
});

test('the read tool changes nothing: every profile and its jobs is byte-for-byte the same after a call', () => {
 const {unchanged,asked}=run();
 assert.equal(unchanged,true);
 assert.deepEqual(asked.map(([profile,func,args])=>[profile,func,args]),
  [['co-'+'c'.repeat(32),'list_jobs',[true]],['ag-'+'b'.repeat(32),'list_jobs',[true]],
   ['ag-'+'a'.repeat(32),'list_jobs',[true]]],
  'each Agent\'s own profile is read once, paused jobs included, and nothing is written');
});

test('the prompt section and the tool\'s description say to read the team before making an Agent, a Routine or a Card for one', () => {
 const {team_rule,description}=run();
 assert.match(team_rule,/gtmworks_read_team/,'the read tool is named');
 assert.match(team_rule,/Before you make an Agent, put a Routine on an Agent, or make a Card for an Agent, read the team with the gtmworks_read_team tool/);
 assert.match(team_rule,/every Agent, what it does and the Routines it already runs, yours included/);
 assert.match(team_rule,/Use an Agent that already does the job instead of making another/);
 assert.match(team_rule,/never add a Routine an Agent already runs/);
 assert.match(description,/before you make an Agent, put a Routine on an Agent, or make a Card for "the right Agent"/);
 assert.match(description,/use an Agent that already does the job instead of making another/);
});

test('the read tool is registered on the main Agent\'s profile alone, as the other team tools are', () => {
 const {registered_main,registered_agent}=run();
 assert.ok(registered_main.includes('gtmworks_read_team'),JSON.stringify(registered_main));
 assert.ok(registered_agent.includes('gtmworks_plan_card'),'an Agent keeps its Plan card tools');
 assert.ok(!registered_agent.includes('gtmworks_read_team'),JSON.stringify(registered_agent));
});
