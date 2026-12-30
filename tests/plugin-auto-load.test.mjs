import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { lockedSkills } from '../lib/shared-skills.mjs';
import { knowledgeSkill } from '../lib/company-knowledge-skill.mjs';
import { doingWorkRule, publishingRule, reviewRule, routineSigningInRule } from '../lib/agent-toolsets.mjs';

// #1884: a Routine's run is given the Skills every session auto-loads, the Company knowledge and the Business lines. The
// pinned Engine builds a Routine's run (platform `cron`) with skip_context_files when its job has no workdir, which leaves
// the auto-loaded blocks out (agent/system_prompt.py _auto_load_parts). The plugin's sections render the Engine's own
// blocks (agent/skill_commands.py build_auto_load_prompt), one each (#4586), in a `cron` session only. The stand-in Engine below keeps the
// pinned one's section renderer (hermes_cli/plugins_dispatch.py render_system_prompt_sections and
// _render_prompt_section_text): sections by id, a section longer than its 4000 characters dropped, and one that passes
// the 8000 of all sections together dropped.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sys, types

plugin = pathlib.Path(sys.argv[1])
root = pathlib.Path(sys.argv[2])
profile = sys.argv[3]
shared = json.loads(sys.argv[4])
home = root / 'profiles' / profile
home.mkdir(parents=True)
(root / 'routine-folder').mkdir()

def stub(name, **values):
    module = types.ModuleType(name)
    module.__dict__.update(values)
    sys.modules[name] = module
    return module

bound = {'home': None}
def set_home(path):
    before, bound['home'] = bound['home'], path
    return (before,)
stub('hermes_constants', get_hermes_home=lambda: home, get_config_path=lambda: home / 'config.yaml',
     set_hermes_home_override=set_home, reset_hermes_home_override=lambda token: bound.update(home=token[0]))
stub('hermes_cli')
stub('hermes_cli.profiles', get_profile_dir=lambda name: root / 'profiles' / name)
START, END = '<!-- hermes-plugin-sections:start -->', '<!-- hermes-plugin-sections:end -->'
def frame(section_id, content):
    return f"## Plugin Context: {section_id}\n<!-- hermes-plugin-section-chars:{len(content)} -->\n\n{content}"
stub('hermes_cli.plugins_dispatch', system_prompt_sections_limit=lambda window: 20000,
     PLUGIN_SECTIONS_START=START, PLUGIN_SECTIONS_END=END, format_system_prompt_section=frame)

# The Skills' blocks as the Engine's builder renders them, of the length the case asks for: those the configuration names,
# or those of the configuration it is handed.
built, asked = [], []
size = {'knowledge': 600, 'shared': None}
def blocks():
    if size['shared']:
        return {one['name']: one['block'] for one in shared[size['shared']]}
    return {'company-knowledge': '[IMPORTANT: The "company-knowledge" skill is auto-loaded via config (skills.auto_load).]\n\nBanned claims: '
            + 'x' * size['knowledge'],
            'business-lines': '[IMPORTANT: The "business-lines" skill is auto-loaded via config (skills.auto_load).]\n\nThe lines.'}
def resolve_auto_load_skills(user_config=None):
    if user_config is not None:
        return list(user_config['skills']['auto_load'])
    asked.append(bound['home'])
    return [*blocks(), 'no-such-skill']
def build_auto_load_prompt(task_id=None, user_config=None, home_override=None):
    names = resolve_auto_load_skills(user_config)
    built.append({'names': names, 'task_id': task_id, 'home': str(home_override) if home_override else None})
    held = [name for name in names if name in blocks()]
    return '\n\n'.join(blocks()[name] for name in held), held, [name for name in names if name not in held]
stub('agent')
stub('agent.skill_commands', build_auto_load_prompt=build_auto_load_prompt, resolve_auto_load_skills=resolve_auto_load_skills)
jobs = {'old': {'id': 'old', 'workdir': None}, 'own': {'id': 'own', 'workdir': str(root / 'routine-folder')},
        'gone': {'id': 'gone', 'workdir': str(root / 'no-such-folder')}}
stub('cron')
stub('cron.jobs', get_job=lambda job_id: jobs.get(job_id))
stub('cron.scheduler', _resolve_job_workdir=lambda job, job_id: job.get('workdir') if job.get('workdir') and pathlib.Path(job['workdir']).is_dir() else None)
execution = {'now': None}
stub('gateway')
stub('gateway.session_cron', current_execution=lambda: execution['now'])

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)

sections = {}
class Context:
    def register_system_prompt_section(self, id, render, **kwargs):
        assert id not in sections
        sections[id] = render
    def register_hook(self, *args, **kwargs):
        pass
    def register_middleware(self, *a, **k): pass
    def register_tool(self, *args, **kwargs):
        pass
    def register_platform_handler(self, *args, **kwargs):
        pass
module.register(Context())

def prompt(info):
    """The pinned Engine's render of every section, as its prompt holds them: one past the room of all of them would be
    replaced by the name of a file, the largest first."""
    rendered, total = [], len(START) + len(END) + 2
    for section_id in sorted(sections):
        text = sections[section_id](dict(info))
        text = text.strip() if isinstance(text, str) else ''
        if not text:
            continue
        rendered.append((section_id, text))
        total += len(frame(section_id, text)) + (2 if len(rendered) > 1 else 0)
    if total > 20000:
        rendered.remove(max(rendered, key=lambda one: len(one[1])))
    return {'ids': [one[0] for one in rendered], 'text': '\n\n'.join(frame(*one) for one in rendered)}

def session(platform, session_id):
    return {'platform': platform, 'session_id': session_id, 'profile_name': profile, 'model': 'm', 'provider': 'p', 'cwd': '/'}

out = {'ids': sorted(sections), 'sections': list(module.auto_load.SECTIONS), 'rule': module.RULE, 'routine_rule': module.ROUTINE_RULE, 'team': module.TEAM_RULE}
out['routine'] = prompt(session('cron', 'cron_old_20261207_231708'))
out['built'], out['asked'], out['bound'] = list(built), list(asked), bound['home']
# The Run API, a board worker or Team chat turn, and a channel's chat: never the blocks a second time.
out['others'] = {platform: prompt(session(platform, 's1')) for platform in ('api_server', 'cli', 'telegram', '')}
# A job whose workdir the Engine takes: the Engine renders the blocks itself.
out['own_workdir'] = prompt(session('cron', 'cron_own_20261207_231708'))
execution['now'] = ('authority', 'sess-own', 'own', 'x1')
out['own_workdir_owner'] = prompt(session('cron', 'sess-own'))
execution['now'] = None
out['gone_workdir'] = prompt(session('cron', 'cron_gone_20261207_231708'))
# Blocks longer than the room the rules leave: the Skills are named, never dropped, and the rules stay.
size['knowledge'] = 30000
out['long'] = prompt(session('cron', 'cron_old_20261207_231709'))
# The three Skills a Company's shared space really holds, as long as the pinned Engine renders them (#4581), with more and
# more Company knowledge written (#4586).
for at, one in enumerate(shared):
    size['shared'] = one
    out[one] = prompt(session('cron', f'cron_old_20261207_23171{at}'))
# Every length of knowledge between: which Skills are whole, which are named, and whether the rules stay (#4586).
out['between'] = []
draft = next(one['block'] for one in shared['line'] if one['name'] == 'task-drafts')
for chars in range(0, 21000, 100):
    held = {'company-knowledge': 'Knowledge:' + 'K' * chars, 'business-lines': 'Lines:' + 'L' * 2400, 'task-drafts': draft}
    shared['between'] = [{'name': name, 'block': block} for name, block in held.items()]
    size['shared'] = 'between'
    text = prompt(session('cron', f'cron_old_20261207_{200000 + chars}'))['text']
    named = text.partition('## Skills of every session')[2]
    out['between'].append({'chars': chars, 'whole': [name for name in held if text.count(held[name]) == 1],
                           'named': [name for name in held if f'"{name}"' in named], 'rules': module.ROUTINE_RULE in text})
print(json.dumps(out))
`;

// Each locked shared Skill as the pinned Engine's builder renders it (agent/skill_commands.py), read from the Company's
// shared space, with the Company knowledge written: one line, as the install check writes one, and pages of it.
const folderOf=`/opt/data/profiles/cs-${'b'.repeat(32)}/skills`;
const sharedWith=voice=>lockedSkills.map(({name,content})=>({name,block:`[IMPORTANT: The "${name}" skill is auto-loaded via config (skills.auto_load). Treat its instructions as active guidance for the duration of this session unless the user overrides them.]

${(name==='company-knowledge'?knowledgeSkill({voice}):content).trim()}

[Skill directory: ${folderOf}/${name}]
Resolve any relative paths in this skill (e.g. \`scripts/foo.js\`, \`templates/config.yaml\`) against that directory, then run them with the terminal tool using the absolute path.`}));
const shared={line:sharedWith('Sign every post as team 12345678.'),page:sharedWith('k'.repeat(1500)),pages:sharedWith('k'.repeat(30000))};

const run=profile=>{
 const folder=mkdtempSync(join(tmpdir(),'plugin-auto-load-'));
 try {
  const done=spawnSync('python3',['-c',script,plugin,folder,profile,JSON.stringify(shared)],{encoding:'utf8'});
  assert.equal(done.status,0,done.stderr||done.stdout);
  return {...JSON.parse(done.stdout),folder};
 } finally { rmSync(folder,{recursive:true,force:true}); }
};
const knowledge='The "company-knowledge" skill is auto-loaded via config';
const lines='The "business-lines" skill is auto-loaded via config';
const count=(text,part)=>text.split(part).length-1;

for(const [who,profile] of [['another Agent',`ag-${'a'.repeat(32)}`],['the main Agent',`co-${'b'.repeat(32)}`]]) test(`a Routine's run of ${who} is given the auto-loaded Skills once, after the rules, and no other session is`, () => {
 const out=run(profile);
 // The sections' ids sort after the rules', so the Engine renders and counts them last, in their own order.
 assert.deepEqual(out.ids.slice(-out.sections.length),out.sections);
 // Every section but the team's, whose tools refuse in a Routine's run (#4581).
 assert.deepEqual(out.routine.ids,[...out.ids.filter(id=>id!=='gtmworks-team'&&!out.sections.includes(id)),...out.sections.slice(0,2)],'a section for each Skill');
 assert.equal(count(out.routine.text,knowledge),1,'the Company knowledge is in the Routine\'s prompt once');
 assert.equal(count(out.routine.text,lines),1,'the Business lines are in the Routine\'s prompt once');
 assert.ok(out.routine.text.includes(out.routine_rule),'the rules stay');
 // #4586: an App's box and an attached file are a chat's: neither can be in a Routine's run, nor can a person who gives a sign-in (#5404), so
 // their rules are left out of it, and stand in every other session. Of the last it has what a run with nobody there can do (#5402).
 assert.equal(out.routine_rule,`## Publishing and spending\n${publishingRule}\n\n## Doing the work\n${doingWorkRule}\n\n## Handing work in for review\n${reviewRule}\n\n## Signing in to a site\n${routineSigningInRule}`);
 assert.doesNotMatch(out.routine.text,/manage_connections|Signing in for a person|A file a person attached|gtmworks_read_zip/);
 for(const [platform,other] of Object.entries(out.others)) assert.ok(other.text.includes(out.rule),`every rule on platform "${platform}"`);
 // #4581: the team tools answer an Administrator's private conversation alone, so their rule takes no room from the
 // Skills in a Routine's run, and stays in every other session of the main Agent, and of no other Agent.
 assert.ok(!out.routine.text.includes(out.team),'a Routine\'s run is told of no tool that refuses in it');
 for(const [platform,other] of Object.entries(out.others)) assert.equal(other.text.includes(out.team),profile.startsWith('co-'),`the team rule on platform "${platform}"`);
 // #4581: the shared Skills as gtmworks writes them fit beside this release's rules, each block whole and once.
 // #4586: and so they do with 1,500 characters of Company knowledge, more than one section held with the other two before v1.1.0.
 for(const written of ['line','page']) {
  for(const {name,block} of shared[written]) assert.equal(count(out[written].text,block),1,`${name} is in the Routine's prompt once, whole (${written})`);
  assert.ok(out[written].text.includes(out.routine_rule),'the rules stay beside the shared Skills');
  assert.doesNotMatch(out[written].text,/## Skills of every session/,'none is only named');
 }
 // Knowledge longer than the room of all the sections: the other two whole, and it alone named, to be read with skill_view.
 for(const {name,block} of shared.pages) assert.equal(count(out.pages.text,block),name==='company-knowledge'?0:1,`${name} beside knowledge too long for them`);
 assert.match(out.pages.text,/The skill "company-knowledge" is auto-loaded[^]*skill_view/);
 assert.ok(out.pages.text.includes(out.routine_rule),'the rules stay beside the long knowledge');
 // Whatever the length of the knowledge, no Skill is lost: each is whole or named, never both, and the rules stay.
 for(const {chars,whole,named,rules} of out.between) {
  assert.deepEqual([...whole,...named].sort(),['business-lines','company-knowledge','task-drafts'],`each Skill once, whole or named, beside ${chars} characters: whole ${whole}, named ${named}`);
  assert.ok(rules,`the rules stay beside ${chars} characters`);
 }
 // As the knowledge grows: the draft rule is named, then the lines give way too where its name has no room beside them, then
 // the draft rule fits where the longer lines do not, then all three are named for the same reason, and last the knowledge
 // alone, past the room of them all.
 assert.deepEqual([...new Set(out.between.map(({named})=>named.join()))],['','task-drafts','business-lines,task-drafts','business-lines','company-knowledge,business-lines,task-drafts','company-knowledge']);
 // The Engine's own builder, for the session's own profile home and the run's session.
 const home=`${out.folder}/profiles/${profile}`;
 assert.deepEqual(out.built,['company-knowledge','business-lines','no-such-skill'].map(name=>({names:[name],task_id:'cron_old_20261207_231708',home})),'each Skill read once');
 assert.deepEqual([out.asked,out.bound],[[home],null],'the list is the session\'s own profile\'s, and the home is handed back');
 for(const [platform,other] of Object.entries(out.others)) {
  assert.ok(!other.ids.some(id=>out.sections.includes(id)),`no section on platform "${platform}"`);
  assert.equal(count(other.text,knowledge),0,`the Engine alone gives a "${platform}" session its blocks`);
 }
 // A Routine whose workdir the Engine takes is built with context files, its blocks included: none here.
 assert.ok(!out.own_workdir.ids.some(id=>out.sections.includes(id)));
 assert.ok(!out.own_workdir_owner.ids.some(id=>out.sections.includes(id)),'the job read from the run\'s own execution');
 // A workdir that is no folder on the Engine's disk is dropped by the Engine, which then skips the blocks: given here.
 assert.equal(count(out.gone_workdir.text,knowledge),1);
 // One too long for the Engine's sections: it is named, to be read with skill_view, the other is whole, the rules kept.
 assert.equal(count(out.long.text,knowledge),0);
 assert.equal(count(out.long.text,lines),1);
 assert.match(out.long.text,/The skill "company-knowledge" is auto-loaded[^]*skill_view/);
 assert.ok(out.long.text.includes(out.routine_rule),'the rules stay beside the long Skills');
});
