import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { lockedSkills } from '../lib/shared-skills.mjs';
import { knowledgeSkill } from '../lib/company-knowledge-skill.mjs';

// #1884: a Routine's run is given the Skills every session auto-loads, the Company knowledge and the Business lines. The
// pinned Engine builds a Routine's run (platform `cron`) with skip_context_files when its job has no workdir, which leaves
// the auto-loaded blocks out (agent/system_prompt.py _auto_load_parts). The plugin's section renders the Engine's own
// blocks (agent/skill_commands.py build_auto_load_prompt) in a `cron` session only. The stand-in Engine below keeps the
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

stub('hermes_constants', get_hermes_home=lambda: home, get_config_path=lambda: home / 'config.yaml')
stub('hermes_cli')
stub('hermes_cli.profiles', get_profile_dir=lambda name: root / 'profiles' / name)
START, END = '<!-- hermes-plugin-sections:start -->', '<!-- hermes-plugin-sections:end -->'
def frame(section_id, content):
    return f"## Plugin Context: {section_id}\n<!-- hermes-plugin-section-chars:{len(content)} -->\n\n{content}"
stub('hermes_cli.plugins_dispatch', MAX_SYSTEM_PROMPT_SECTION_CHARS=4000, MAX_SYSTEM_PROMPT_SECTIONS_TOTAL_CHARS=8000,
     PLUGIN_SECTIONS_START=START, PLUGIN_SECTIONS_END=END, format_system_prompt_section=frame)

# The Skills' blocks as the Engine's builder renders them, of the length the case asks for.
built = []
size = {'knowledge': 600, 'shared': False}
def build_auto_load_prompt(task_id=None, user_config=None, home_override=None):
    built.append({'task_id': task_id, 'home': str(home_override) if home_override else None})
    if size['shared']:
        return '\n\n'.join(one['block'] for one in shared), [one['name'] for one in shared], []
    blocks = ['[IMPORTANT: The "company-knowledge" skill is auto-loaded via config (skills.auto_load).]\n\nBanned claims: '
              + 'x' * size['knowledge'],
              '[IMPORTANT: The "business-lines" skill is auto-loaded via config (skills.auto_load).]\n\nThe lines.']
    return '\n\n'.join(blocks), ['company-knowledge', 'business-lines'], []
stub('agent')
stub('agent.skill_commands', build_auto_load_prompt=build_auto_load_prompt)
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
    def register_tool(self, *args, **kwargs):
        pass
    def register_platform_handler(self, *args, **kwargs):
        pass
module.register(Context())

def prompt(info):
    """The pinned Engine's render of every section, as its prompt holds them."""
    rendered, total = [], len(START) + len(END) + 2
    for section_id in sorted(sections):
        text = sections[section_id](dict(info))
        text = text.strip() if isinstance(text, str) else ''
        if not text or len(text) > 4000:
            continue
        chars = len(frame(section_id, text)) + (2 if rendered else 0)
        if total + chars > 8000:
            continue
        rendered.append((section_id, text))
        total += chars
    return {'ids': [one[0] for one in rendered], 'text': '\n\n'.join(frame(*one) for one in rendered)}

def session(platform, session_id):
    return {'platform': platform, 'session_id': session_id, 'profile_name': profile, 'model': 'm', 'provider': 'p', 'cwd': '/'}

out = {'ids': sorted(sections), 'section': module.auto_load.SECTION, 'rule': module.RULE, 'team': module.TEAM_RULE}
out['routine'] = prompt(session('cron', 'cron_old_20261207_231708'))
out['built'] = list(built)
# The Run API, a board worker or Team chat turn, and a channel's chat: never the blocks a second time.
out['others'] = {platform: prompt(session(platform, 's1')) for platform in ('api_server', 'cli', 'telegram', '')}
# A job whose workdir the Engine takes: the Engine renders the blocks itself.
out['own_workdir'] = prompt(session('cron', 'cron_own_20261207_231708'))
execution['now'] = ('authority', 'sess-own', 'own', 'x1')
out['own_workdir_owner'] = prompt(session('cron', 'sess-own'))
execution['now'] = None
out['gone_workdir'] = prompt(session('cron', 'cron_gone_20261207_231708'))
# Blocks longer than the room the rules leave: the Skills are named, never dropped, and the rules stay.
size['knowledge'] = 9000
out['long'] = prompt(session('cron', 'cron_old_20261207_231709'))
# The three Skills a Company's shared space really holds, as long as the pinned Engine renders them (#4581).
size['shared'] = True
out['shared'] = prompt(session('cron', 'cron_old_20261207_231710'))
print(json.dumps(out))
`;

// Each locked shared Skill as the pinned Engine's builder renders it (agent/skill_commands.py), read from the Company's
// shared space, with one line of Company knowledge written, as the install check writes one.
const folderOf=`/opt/data/profiles/cs-${'b'.repeat(32)}/skills`;
const shared=lockedSkills.map(({name,content})=>({name,block:`[IMPORTANT: The "${name}" skill is auto-loaded via config (skills.auto_load). Treat its instructions as active guidance for the duration of this session unless the user overrides them.]

${(name==='company-knowledge'?knowledgeSkill({voice:'Sign every post as team 12345678.'}):content).trim()}

[Skill directory: ${folderOf}/${name}]
Resolve any relative paths in this skill (e.g. \`scripts/foo.js\`, \`templates/config.yaml\`) against that directory, then run them with the terminal tool using the absolute path.`}));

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
 // The section's id sorts after the rules', so the Engine renders and counts it last.
 assert.equal(out.ids.at(-1),out.section);
 // Every section but the team's, whose tools refuse in a Routine's run (#4581).
 assert.deepEqual(out.routine.ids,out.ids.filter(id=>id!=='gtmworks-team'));
 assert.equal(count(out.routine.text,knowledge),1,'the Company knowledge is in the Routine\'s prompt once');
 assert.equal(count(out.routine.text,lines),1,'the Business lines are in the Routine\'s prompt once');
 assert.ok(out.routine.text.includes(out.rule),'the rules stay');
 // #4581: the team tools answer an Administrator's private conversation alone, so their rule takes no room from the
 // Skills in a Routine's run, and stays in every other session of the main Agent, and of no other Agent.
 assert.ok(!out.routine.text.includes(out.team),'a Routine\'s run is told of no tool that refuses in it');
 for(const [platform,other] of Object.entries(out.others)) assert.equal(other.text.includes(out.team),profile.startsWith('co-'),`the team rule on platform "${platform}"`);
 // #4581: the shared Skills as gtmworks writes them fit beside this release's rules, each block whole and once.
 for(const {name,block} of shared) assert.equal(count(out.shared.text,block),1,`${name} is in the Routine's prompt once, whole`);
 assert.ok(out.shared.text.includes(out.rule),'the rules stay beside the shared Skills');
 // The Engine's own builder, for the session's own profile home and the run's session.
 assert.deepEqual(out.built,[{task_id:'cron_old_20261207_231708',home:`${out.folder}/profiles/${profile}`}]);
 for(const [platform,other] of Object.entries(out.others)) {
  assert.ok(!other.ids.includes(out.section),`no section on platform "${platform}"`);
  assert.equal(count(other.text,knowledge),0,`the Engine alone gives a "${platform}" session its blocks`);
 }
 // A Routine whose workdir the Engine takes is built with context files, its blocks included: none here.
 assert.ok(!out.own_workdir.ids.includes(out.section));
 assert.ok(!out.own_workdir_owner.ids.includes(out.section),'the job read from the run\'s own execution');
 // A workdir that is no folder on the Engine's disk is dropped by the Engine, which then skips the blocks: given here.
 assert.equal(count(out.gone_workdir.text,knowledge),1);
 // Too long for the Engine's sections: the Skills named, to be read with skill_view, and the rules kept.
 assert.equal(count(out.long.text,knowledge),0);
 assert.match(out.long.text,/"company-knowledge", "business-lines"/);
 assert.match(out.long.text,/skill_view/);
 assert.ok(out.long.text.includes(out.rule),'the rules stay beside the long Skills');
});
