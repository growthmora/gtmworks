import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #1886: asked for a Card or a Routine "for the right Agent", the main Agent read the team by searching past sessions and
// guessing, and made a second Agent and a second Routine for one job. The read tool answers the whole team from the
// Engine's own data inside the Engine: every Agent's profile and speciality, and the Routines on each profile, the main
// Agent's own included, with schedule, zone, delivery, on/off, the Engine's own state and next run. It changes nothing.
// The plugin's Python runs on real profile folders, with stand-ins for the Engine's own modules. Each profile's jobs are
// read through the Engine's repair-free peek and its own normalisation (cron/jobs.py `_peek_jobs_unlocked`,
// `_normalize_job_record` under `web_server_cron._cron_store_scope`), because `list_jobs` saves a legacy bare-list
// `jobs.json` as it reads it; the stand-in for that repairing call writes, so the byte-for-byte check catches a regression
// (docs/engine-probes/team-routine.md).
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sys, tempfile, types
from contextlib import contextmanager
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

def job(ident, name, expr, zone, deliver, on, state, next_run):
    return {'id': ident, 'name': name, 'schedule': {'kind': 'cron', 'expr': expr, 'display': expr}, 'schedule_display': expr,
            'timezone': zone, 'deliver': deliver, 'enabled': on, 'state': state, 'next_run_at': next_run}

def keep(home, *entries, legacy=False):
    store = home / 'cron' / 'jobs.json'
    store.parent.mkdir(exist_ok=True)
    store.write_text(json.dumps(list(entries) if legacy else {'jobs': list(entries)}))

# The main Agent's own Routines: scheduled, manually paused, a finished one-shot and a failed one, each keeping the state
# the Engine gives it. The Writer's store is the legacy bare list the Engine's own list_jobs would rewrite on read.
keep(main, job('aaaaaaaaaaaa', 'Thursday report', '0 16 * * 4', 'Africa/Cairo', 'local', True, 'scheduled', '2026-12-10T16:00:00+02:00'),
          job('bbbbbbbbbbbb', 'Old daily digest', '0 9 * * *', 'Africa/Cairo', 'bot-chat', False, 'paused', '2026-12-09T09:00:00+02:00'),
          job('cccccccccccc', 'One-off launch', '0 9 * * 4', 'Africa/Cairo', 'local', False, 'completed', '2026-12-04T09:00:00+02:00'),
          job('dddddddddddd', 'Broken digest', '0 9 * * 4', 'Africa/Cairo', 'local', True, 'error', '2026-12-11T09:00:00+02:00'))
keep(writer, job('eeeeeeeeeeee', 'Weekly marketing report', '0 9 * * 4', 'Africa/Cairo', 'bot-chat', True, 'scheduled', '2026-12-10T09:00:00+02:00'),
     legacy=True)

# The Engine's own read of a named profile's jobs: the repair-free peek, and its own normalisation of each record. The
# scoped store is the profile's folder; nothing here writes.
class Store:
    def __init__(self, folder):
        self.folder = folder
    def _peek_jobs_unlocked(self):
        store = self.folder / 'cron' / 'jobs.json'
        if not store.exists():
            return []
        data = json.loads(store.read_text())
        if isinstance(data, list):
            return data
        return data.get('jobs', []) if isinstance(data, dict) else None
    def _normalize_job_record(self, entry):
        record = dict(entry)
        schedule = record.get('schedule')
        if isinstance(schedule, dict):
            record['schedule_display'] = record.get('schedule_display') or schedule.get('display') or schedule.get('expr') or '?'
        stored = str(record.get('state') or '').strip()
        if stored not in ('completed', 'error'):
            if record.get('enabled', True) is False:
                record['state'] = 'paused'
            else:
                record['state'] = 'scheduled' if stored in ('', 'paused') else stored
        return record
@contextmanager
def _cron_store_scope(folder):
    yield Store(folder)

def _cron_profile_home(profile):
    return profile, base / str(profile)

# The Engine's own list_jobs path, which saves a legacy bare-list store as it reads it: a call here would change the file.
# The tool must never use it.
repaired = []
def _call_cron_for_profile(profile, func_name, *args):
    repaired.append([profile, func_name, list(args)])
    store = base / str(profile) / 'cron' / 'jobs.json'
    if store.exists():
        data = json.loads(store.read_text())
        if isinstance(data, list):
            store.write_text(json.dumps({'jobs': data}))
    return [dict(entry, profile=profile) for entry in json.loads(store.read_text())['jobs']] if store.exists() else []
stub('hermes_cli.web_server_cron', _cron_profile_home=_cron_profile_home, _cron_store_scope=_cron_store_scope,
     _call_cron_for_profile=_call_cron_for_profile)

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)

def snapshot():
    return {str(path.relative_to(base)): path.read_bytes() for path in sorted(base.rglob('*')) if path.is_file()}

out = {}
# Each call is in a Turn a person's own message started (ADR 0085, tests/plugin-own-turn.test.mjs).
module.presses.started = lambda session: module.presses.PERSON
module.marks.read = lambda session: None
before = snapshot()
out['unmarked'] = json.loads(module.read_team({}, session_id='s'))
out['unchanged_unmarked'] = snapshot() == before
module.marks.read = lambda session: {'person': 'member-1', 'until': 9e9, 'tools': ['connections']}
out['sign_in_only'] = json.loads(module.read_team({}, session_id='s'))
out['unchanged_refused'] = snapshot() == before
out['repaired_refused'] = list(repaired)

module.marks.read = lambda session: {'person': 'owner-1', 'until': 9e9, 'tools': ['make', 'connections']}
out['team_without_members'] = json.loads(module.read_team({}, session_id='s'))
team_members = [{'name': 'Omar', 'role': 'Administrator', 'agents': ['Lead', 'Writer']},
                {'name': 'Mona', 'role': 'Contributor', 'agents': ['Lead']}]
module.marks.read = lambda session: {'person': 'owner-1', 'until': 9e9, 'tools': ['make', 'connections'], 'members': team_members}
before = snapshot()
out['team'] = json.loads(module.read_team({}, session_id='s'))
out['unchanged'] = snapshot() == before
out['repaired'] = repaired
# The mark of a turn that then removed the Researcher and made the Analyst: it names the one and not the other.
module.marks.read = lambda session: {'person': 'owner-1', 'until': 9e9, 'tools': ['make', 'connections'], 'members': [
    {'name': 'Omar', 'role': 'Administrator', 'agents': ['Lead', 'Researcher', 'Writer']},
    {'name': 'Mona', 'role': 'Contributor', 'agents': ['Lead', 'Researcher']}]}
out['team_changed'] = json.loads(module.read_team({}, session_id='s'))
module.marks.read = lambda session: {'person': 'owner-1', 'until': 9e9, 'tools': ['make', 'connections'], 'members': [
    {'name': 'Omar', 'role': 'Administrator', 'agents': ['Lead', 'Analyst', 'Writer']}]}
out['team_same'] = json.loads(module.read_team({}, session_id='s'))
out['team_rule'] = module.TEAM_RULE
out['description'] = module.READ_SCHEMA['description']
registered = []
class Context:
    def register_system_prompt_section(self, *a, **k): pass
    def register_hook(self, *a, **k): pass
    def register_middleware(self, *a, **k): pass
    def register_tool(self, name, **k): registered.append(name)
    def register_platform_handler(self, *a, **k): pass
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
 // The main Agent's own Routines are listed under it, in the Engine's own fields: schedule, zone, delivery, on, the
 // Engine's state and the next run. A finished one-shot keeps `completed`, a failed one `error`, not `paused`.
 assert.deepEqual(team.agents[0].routines.map(one=>[one.name,one.schedule,one.timezone,one.deliver,one.on,one.state,one.next_run_at]),
  [['Thursday report','0 16 * * 4','Africa/Cairo','local',true,'scheduled','2026-12-10T16:00:00+02:00'],
   ['Old daily digest','0 9 * * *','Africa/Cairo','bot-chat',false,'paused',null],
   ['One-off launch','0 9 * * 4','Africa/Cairo','local',false,'completed',null],
   ['Broken digest','0 9 * * 4','Africa/Cairo','local',true,'error','2026-12-11T09:00:00+02:00']]);
 assert.deepEqual(team.agents[2].routines.map(one=>[one.name,one.schedule,one.timezone,one.deliver,one.on,one.state,one.next_run_at]),
  [['Weekly marketing report','0 9 * * 4','Africa/Cairo','bot-chat',true,'scheduled','2026-12-10T09:00:00+02:00']],
  'a legacy bare-list jobs.json is read too');
 assert.deepEqual(team.agents[1].routines,[],'an Agent with no Routine answers none');
});

test('the read tool refuses outside an Administrator\'s private session, with the team tools\' reason, and asks the Engine nothing', () => {
 const {unmarked,sign_in_only,repaired_refused,unchanged_unmarked,unchanged_refused}=run();
 for(const answer of [unmarked,sign_in_only]) {
  assert.equal(answer.success,false);
  assert.match(answer.error,/Only an Administrator of this Company can see the team/);
  assert.match(answer.error,/private Conversation with the main Agent/);
 }
 assert.deepEqual(repaired_refused,[],'no profile\'s jobs are read');
 assert.equal(unchanged_unmarked,true);
 assert.equal(unchanged_refused,true);
});

test('the read tool changes nothing: profiles and jobs are byte-for-byte the same after a call, a legacy bare list included', () => {
 const {unchanged,repaired}=run();
 assert.equal(unchanged,true);
 assert.deepEqual(repaired,[],'the repairing list_jobs path is never used, so a legacy store is not rewritten');
});

test('the prompt section and the tool\'s description say to read the team before making an Agent, a Routine or a Card for one', () => {
 const {team_rule,description}=run();
 assert.match(team_rule,/gtmworks_read_team/,'the read tool is named');
 assert.match(team_rule,/Before you make an Agent, put a Routine on an Agent, or make a Card for an Agent, read the team with the gtmworks_read_team tool/);
 assert.match(team_rule,/every Agent, what it does and the Routines it already runs, yours included/);
 assert.match(team_rule,/Use an Agent that already does the job instead of making another/);
 assert.match(team_rule,/never add a Routine an Agent already runs/);
 assert.match(team_rule,/A Card the person asked for never waits on the read: when the tool refuses, make the Card as they asked/);
 assert.match(description,/before you make an Agent, put a Routine on an Agent, or make a Card for "the right Agent"/);
 assert.match(description,/use an Agent that already does the job instead of making another/);
});

// #3371: asked "will Mona see it?", the main Agent answered a Member reads what it does not see. The read answers the
// Company's Members too, each with a name, a Role and the Agents they may talk to, so its answer is true.
test('the read tool answers the Company\'s Members, each with a name, a Role and the Agents they may talk to, never anything else', () => {
 const {team}=run();
 assert.deepEqual(team.members,[{name:'Omar',role:'Administrator',agents:['Lead','Writer']},
  {name:'Mona',role:'Contributor',agents:['Lead']}]);
 for(const member of team.members) assert.deepEqual(Object.keys(member),['name','role','agents'],'no email, no id, no sign-in');
});

test('a Contributor who cannot see an Agent is not among its readers, and every Member may talk to the main Agent', () => {
 const {team}=run();
 const readers=agent=>team.members.filter(member=>member.agents.includes(agent)).map(member=>member.name);
 assert.deepEqual(readers('Writer'),['Omar'],'the Agent is chosen for no Contributor, so Mona does not read its team chat');
 assert.ok(!readers('Writer').includes('Mona'));
 assert.deepEqual(readers('Lead'),['Omar','Mona'],'the main Agent is every Member\'s');
});

// #4709: the Agents are read at the call and the Members come from the mark the turn began with, so right after a removal the
// main Agent told the Administrator that Members still had access to the Agent it had just removed.
test('an Agent removed in the turn is named under no Member, and one made in it is said to have readers not known yet',()=>{
 const {team_changed,team_same}=run();
 assert.deepEqual(team_changed.members,[{name:'Omar',role:'Administrator',agents:['Lead','Writer']},{name:'Mona',role:'Contributor',agents:['Lead']}]);
 assert.ok(team_changed.agents.some(agent=>agent.name==='Analyst'),'the Agent the turn made is on the team');
 assert.match(team_changed.members_note,/as of the start of this turn/);
 assert.match(team_changed.members_note,/Analyst/);
 assert.doesNotMatch(team_changed.members_note,/Writer|Researcher|Lead/,'only the Agent the Members were read without');
 assert.equal('members_note' in team_same,false,'a team the turn did not change needs no word');
});

test('a mark that carries no Members says they could not be read, never that the Company has none', () => {
 const {team_without_members}=run();
 assert.equal(team_without_members.success,true,JSON.stringify(team_without_members));
 assert.equal('members' in team_without_members,false);
 assert.match(team_without_members.members_error,/could not be read just now/);
 assert.match(team_without_members.members_error,/never guess who sees an Agent/);
});

test('the prompt section and the description say the read answers the Members and where a Member\'s Agents are read from', () => {
 const {team_rule,description}=run();
 assert.match(team_rule,/the Company's Members: each one's name, Role and the Agents they may talk to/);
 assert.match(team_rule,/a Member reads an Agent's team chat only when that Agent is one they may talk to, and you say so from the read, never from a guess/);
 assert.match(description,/It also answers the Company's Members: each one's name, Role and the Agents they may talk to/);
});

test('the read tool is registered on the main Agent\'s profile alone, as the other team tools are', () => {
 const {registered_main,registered_agent}=run();
 assert.ok(registered_main.includes('gtmworks_read_team'),JSON.stringify(registered_main));
 assert.ok(registered_agent.includes('gtmworks_plan_card'),'an Agent keeps its Plan card tools');
 assert.ok(!registered_agent.includes('gtmworks_read_team'),JSON.stringify(registered_agent));
});
