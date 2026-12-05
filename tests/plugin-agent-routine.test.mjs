import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #1352: asked for an Agent for recurring work, the main Agent makes it and puts the Routine on the new Agent's own
// profile with gtmworks's routine tool, never on itself. The plugin's Python runs on real profile folders, with
// stand-ins for the Engine's own modules: the Engine's create path for a named profile (hermes_cli/web_server_cron.py
// _create_cron_job_sync) keeps each job in that profile's own cron/jobs.json, as the pinned release does
// (docs/engine-probes/team-routine.md, which runs the same calls on the pinned image).
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, re, sys, tempfile, types
import yaml

plugin = pathlib.Path(sys.argv[1])
base = pathlib.Path(tempfile.mkdtemp())
main = base / ('co-' + 'c' * 32)
writer = base / ('ag-' + 'b' * 32)
for home in (main, writer):
    home.mkdir()
    (home / 'config.yaml').write_text('{}', encoding='utf-8')

class Profile:
    def __init__(self, home, display):
        self.name = home.name
        self.display_name = display

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module

listed = [Profile(main, 'Lead'), Profile(writer, 'Writer')]

def create_profile(name, soul=None, description=None):
    (base / name).mkdir()
    (base / name / 'config.yaml').write_text('{}', encoding='utf-8')
    return base / name

def set_profile_display_name(name, shown):
    for one in listed:
        if one.name == name:
            one.display_name = shown
            return
    listed.append(Profile(base / name, shown))

profiles = stub('hermes_cli.profiles', list_profiles=lambda: list(listed), get_profile_dir=lambda name: base / name,
                create_profile=create_profile, seed_profile_skills=lambda path, quiet=True: None,
                set_profile_display_name=set_profile_display_name, profile_exists=lambda name: (base / name).is_dir())
stub('hermes_cli', profiles=profiles)
stub('hermes_cli.config', read_user_config_raw=lambda path: yaml.safe_load(pathlib.Path(path).read_text(encoding='utf-8')) or {})
stub('hermes_constants', get_hermes_home=lambda: main)
stub('utils', atomic_yaml_write=lambda path, data, sort_keys=False: pathlib.Path(path).write_text(yaml.safe_dump(data), encoding='utf-8'))

class HTTPException(Exception):
    def __init__(self, status_code, detail=None):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail

class CronJobCreate:
    def __init__(self, **fields):
        self.fields = fields

asked = []
def _create_cron_job_sync(body, profile=None):
    # As the pinned release: the named profile's home, or 404; a schedule it cannot parse, 400; the job in that profile's
    # own cron/jobs.json, answered with the profile it belongs to.
    asked.append([profile, dict(body.fields)])
    home = base / str(profile)
    if not home.is_dir():
        raise HTTPException(404, f"Profile '{profile}' does not exist.")
    if body.fields['schedule'].startswith('61 '):
        raise HTTPException(400, "Invalid cron expression '61 9 * * 4'")
    store = home / 'cron' / 'jobs.json'
    store.parent.mkdir(exist_ok=True)
    jobs = json.loads(store.read_text()) if store.exists() else {'jobs': []}
    job = {'id': f'{len(asked):012x}', 'name': body.fields['name'], 'prompt': body.fields['prompt'],
           'schedule': {'kind': 'cron', 'expr': body.fields['schedule'], 'display': body.fields['schedule']},
           'schedule_display': body.fields['schedule'], 'deliver': body.fields.get('deliver', 'local'),
           'timezone': body.fields.get('timezone'), 'enabled': True, 'state': 'scheduled', 'next_run_at': '2026-12-10T09:00:00+02:00'}
    jobs['jobs'].append(job)
    store.write_text(json.dumps(jobs))
    return {**job, 'profile': profile}

stub('fastapi', HTTPException=HTTPException)
stub('hermes_cli.web_models', CronJobCreate=CronJobCreate)
stub('hermes_cli.web_server_cron', _create_cron_job_sync=_create_cron_job_sync)

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
recorded = []
module.acts.add = lambda tool, session, person, profile, name, setting, **values: recorded.append([tool, session, person, profile, name, setting, values.get('new')])
module._same_tools = lambda path: None
module._shared_skills = lambda path: None
module.apps.held = lambda home: []
module._given = lambda *a, **k: {}

weekly = {'name': 'Weekly marketing report', 'prompt': 'Read the board and write a short report of the week.', 'schedule': '0 9 * * 4', 'timezone': 'Africa/Cairo'}
def jobs(home):
    store = home / 'cron' / 'jobs.json'
    return json.loads(store.read_text())['jobs'] if store.exists() else []

out = {}
module.marks.read = lambda session: None
out['unmarked'] = json.loads(module.add_routine({'agent': 'Writer', **weekly}, session_id='s'))
module.marks.read = lambda session: {'person': 'member-1', 'until': 9e9, 'tools': ['connections']}
out['sign_in_only'] = json.loads(module.add_routine({'agent': 'Writer', **weekly}, session_id='s'))
out['after_refusals'] = len(asked)

module.marks.read = lambda session: {'person': 'owner-1', 'until': 9e9, 'tools': ['make', 'connections']}
made = json.loads(module.make_agent({'name': 'Marketing Weekly Reporter', 'speciality': 'Writes the weekly marketing report.', 'instructions': 'Report on the board.'}, session_id='s'))
out['made'] = made
out['routine'] = json.loads(module.add_routine({'agent': 'marketing weekly reporter', **weekly}, session_id='s'))
out['on_main'] = json.loads(module.add_routine({'agent': 'Lead', **weekly}, session_id='s'))
out['other_company'] = json.loads(module.add_routine({'agent': 'Ads (Other Company)', **weekly}, session_id='s'))
out['bad_schedule'] = json.loads(module.add_routine({'agent': 'Writer', **weekly, 'schedule': 'every thursday'}, session_id='s'))
out['engine_refused'] = json.loads(module.add_routine({'agent': 'Writer', **weekly, 'schedule': '61 9 * * 4'}, session_id='s'))
out['bad_zone'] = json.loads(module.add_routine({'agent': 'Writer', **weekly, 'timezone': 'Cairo time'}, session_id='s'))
out['secret_name'] = json.loads(module.add_routine({'agent': 'Writer', **weekly, 'name': 'Report sk-abcdefghijklmnopqrstuvwx'}, session_id='s'))
out['made_jobs'] = jobs(base / made['profile'])
out['main_jobs'] = jobs(main)
out['writer_jobs'] = jobs(writer)
out['recorded'] = list(recorded)
# Last: the act cannot be kept (the plugin's own store refuses it). The task is made on the Writer all the same.
out['asked_before_unlogged'] = len(asked)
def failing_add(*args, **values):
    raise RuntimeError('database is locked')
module.acts.add = failing_add
out['unlogged'] = json.loads(module.add_routine({'agent': 'Writer', **weekly}, session_id='s'))
out['asked'] = asked
out['team_rule'] = module.TEAM_RULE
out['make_description'] = module.SCHEMA['description']
registered = []
class Context:
    def register_system_prompt_section(self, *a, **k): pass
    def register_hook(self, *a, **k): pass
    def register_tool(self, name, **k): registered.append(name)
module.register(Context())
out['registered'] = registered
print(json.dumps(out))
`;

const run=()=>{
 const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr||ran.stdout);
 return JSON.parse(ran.stdout);
};

test('asked for recurring work, the Routine is on the new Agent\'s own profile and none is on the main Agent\'s', () => {
 const {made,routine,made_jobs,main_jobs,asked,recorded}=run();
 assert.equal(made.success,true,JSON.stringify(made));
 assert.equal(routine.success,true,JSON.stringify(routine));
 assert.equal(routine.agent,'Marketing Weekly Reporter','the Agent is found by the name people call it');
 assert.equal(routine.profile,made.profile);
 assert.deepEqual(made_jobs.map(job=>[job.name,job.prompt,job.schedule.expr,job.timezone,job.deliver]),
  [['Weekly marketing report','Read the board and write a short report of the week.','0 9 * * 4','Africa/Cairo','local']]);
 assert.deepEqual(main_jobs,[],'the main Agent keeps no Routine of the new Agent\'s');
 // Made as Settings › Recurring tasks makes one: the Engine's own create path for the Agent's profile, delivery local.
 assert.deepEqual(asked[0],[made.profile,{name:'Weekly marketing report',prompt:'Read the board and write a short report of the week.',schedule:'0 9 * * 4',deliver:'local',timezone:'Africa/Cairo'}]);
 assert.deepEqual(routine.routine,{id:made_jobs[0].id,name:'Weekly marketing report',schedule:'0 9 * * 4',timezone:'Africa/Cairo',next_run_at:'2026-12-10T09:00:00+02:00'});
 // The act gtmworks writes the Activity log from, naming the Administrator whose session asked.
 // The make act naming who asked for the Agent (#1353), then the Routine's act.
 assert.deepEqual(recorded,[['gtmworks_make_agent','s','owner-1',made.profile,'Marketing Weekly Reporter','made',null],
  ['gtmworks_add_routine','s','owner-1',made.profile,'Marketing Weekly Reporter','Weekly marketing report','0 9 * * 4']]);
});

test('the answer names where the result goes, and never a chat it does not reach', () => {
 const {routine}=run();
 assert.equal(routine.delivered_to,'local');
 assert.match(routine.note,/kept with the task: anyone on the team sees its last result under Marketing Weekly Reporter in Settings › Recurring tasks/);
 assert.match(routine.note,/It reaches no chat by itself, this one included/);
 assert.match(routine.note,/"Send the result to the team chat"/);
 assert.match(routine.note,/never that the result reaches this chat or any other channel/);
});

test('outside an Administrator\'s marked session the routine tool refuses and the Engine is never asked', () => {
 const {unmarked,sign_in_only,after_refusals,writer_jobs}=run();
 for(const answer of [unmarked,sign_in_only]) {
  assert.equal(answer.success,false);
  assert.match(answer.error,/Only an Administrator of this Company can put a recurring task on an Agent/);
 }
 assert.equal(after_refusals,0);
 assert.deepEqual(writer_jobs,[]);
});

test('the main Agent, an Agent not on this Company\'s team, a bad schedule or zone and an Engine refusal are said, and nothing is made', () => {
 const {on_main,other_company,bad_schedule,engine_refused,bad_zone,main_jobs,writer_jobs,recorded}=run();
 assert.equal(on_main.success,false);
 assert.match(on_main.error,/puts a recurring task on another Agent of the team/);
 assert.equal(other_company.success,false);
 assert.match(other_company.error,/No Agent named Ads \(Other Company\) is on the team\./);
 assert.match(bad_schedule.error,/five numbers or stars/);
 assert.match(bad_zone.error,/IANA name/);
 assert.equal(engine_refused.success,false);
 assert.match(engine_refused.error,/^The Engine did not make the task: Invalid cron expression/);
 assert.deepEqual([main_jobs,writer_jobs],[[],[]]);
 assert.deepEqual(recorded.map(act=>act[0]),['gtmworks_make_agent','gtmworks_add_routine'],'only the Agent and the task made are recorded');
});

test('a name the Activity log would refuse is refused before the Engine is asked, and a record not kept is said (#1352 review)', () => {
 const {secret_name,asked_before_unlogged,asked,unlogged}=run();
 assert.equal(secret_name.success,false);
 assert.match(secret_name.error,/looks like a password or a key/);
 assert.ok(!asked.some(([,fields])=>fields.name.includes('sk-')),'the Engine is never asked for it');
 // The task is made, but its act could not be kept: the answer says so, so the reply never hides it.
 assert.equal(unlogged.success,true);
 assert.equal(asked.length,asked_before_unlogged+1);
 assert.match(unlogged.activity_log_error,/the Activity log could not record who asked for it/);
});

test('the main Agent\'s prompt section and the make tool say recurring work for another Agent goes on that Agent, and the tool is registered', () => {
 const {team_rule,make_description,registered}=run();
 assert.match(team_rule,/put its Routine on that Agent with the gtmworks_add_routine tool, the Agent you have just made included/);
 assert.match(team_rule,/never schedule another Agent's work on yourself with your own cron tool/);
 assert.match(make_description,/It takes no schedule: for recurring work, then put the Routine on the new Agent with gtmworks_add_routine, never on yourself/);
 assert.ok(registered.includes('gtmworks_add_routine'),JSON.stringify(registered));
});
