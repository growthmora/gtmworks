import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { provideAgent } from '../lib/engine/agents.mjs';
import { companyProfile, inheritedSettings } from '../lib/agent-toolsets.mjs';
import { fakeHermes } from './fake-hermes.mjs';

// A setting an Administrator applies to every Agent is written into the profiles there are, and nothing keeps it in
// gtmworks (ADR 0036 item 8), so an Agent made afterwards takes it from the main Agent's profile. Both make paths are
// held to the same answer: the worker's (lib/engine/agents.mjs) and the plugin's make-Agent tool.
const co=companyProfile('10000000-0000-0000-0000-000000000936');
const agent='ag-000000000000000000000000000a0936';
// The shape of the Engine's defaults (GET /api/config/defaults, DEFAULT_CONFIG): the keys this test sets.
const defaults={timezone:'',compression:{threshold:0.5},memory:{nudge_interval:10},approvals:{mode:'smart',deny:[],unattended_mode:'deny'},
 web:{search_backend:''},moa:{default_preset:'default',presets:{default:{enabled:true}}},delegation:{model:'',provider:'',api_key:'',base_url:''},
 agent:{max_turns:null,reasoning_effort:''},display:{personality:''},command_allowlist:[],plugins:{enabled:[]},terminal:{timeout:60},
 security:{website_blocklist:{domains:[]}},auxiliary:{vision:{api_key:''}},
 sessions:{auto_prune:false,retention_days:90},checkpoints:{auto_prune:true,retention_days:7},worktrees:{archive_retention_days:30},
 curator:{archive_ttl_days:0,prune_builtins:false},cron:{output_retention:50,wrap_response:true},kanban:{done_sub_retention_days:30},updates:{backup_keep:5}};
const preset={enabled:true,reference_models:[{provider:'openrouter',model:'a/b'}],aggregator:{provider:'openrouter',model:'c/d'}};
// What the main Agent's profile holds: the first block is the Company's, everything after it stays the main Agent's own.
const company={timezone:'Africa/Cairo',compression:{threshold:0.8},memory:{nudge_interval:3},approvals:{mode:'manual',deny:['rm -rf /']},
 web:{search_backend:'searxng'},moa:{default_preset:'house',presets:{house:preset}},delegation:{model:'fake-small'},agent:{max_turns:44},
 cron:{wrap_response:false},security:{website_blocklist:{domains:['bad.example']}}};
// What the Engine deletes by under: the main Agent's alone, however they are set.
const deletes={sessions:{auto_prune:true,retention_days:1},checkpoints:{auto_prune:true,retention_days:1},worktrees:{archive_retention_days:1},
 curator:{archive_ttl_days:1,prune_builtins:true},kanban:{done_sub_retention_days:1},updates:{backup_keep:1}};
const main={...company,...deletes,cron:{...company.cron,output_retention:1},
 approvals:{...company.approvals,unattended_mode:'approve'},delegation:{...company.delegation,api_key:'sk-test-only'},
 moa:{...company.moa,presets:{house:{...preset,aggregator:{...preset.aggregator,api_key:'sk-test-only'}}}},
 agent:{...company.agent,reasoning_effort:'high'},display:{personality:'pirate'},command_allowlist:['git push'],
 plugins:{enabled:['gtmworks']},terminal:{timeout:5},not_an_engine_key:{token:'sk-test-only'}};

test('the rule takes what an Administrator may set, and nothing that is the main Agent\'s own, held or secret',()=>{
 assert.deepEqual(inheritedSettings(main,defaults),company);
 assert.deepEqual(inheritedSettings({delegation:{model:'m',provider:'custom'}},defaults),{},'a sub-agent model on a custom endpoint is not given');
});

test('a new Agent made by the worker takes the settings applied to every Agent',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.configDefaults=structuredClone(defaults); fake.settings.seedModel={provider:'openai-codex',model:'gpt-5.5'};
  fake.settings.defaultCredentials['openai-codex']='test-codex-token';
  fake.settings.profiles.set(co,{soul:'',provider:'openai-codex',model:'gpt-5.5',key:'test-only-key',config:structuredClone(main),credentials:{},env:{}});
  const connection={address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile:co};
  assert.deepEqual(await provideAgent(connection,{name:agent,instructions:'Write.',mainAgent:co}),{state:'provided'});
  const made=fake.settings.profiles.get(agent).config;
  for(const [key,value] of Object.entries(company)) assert.deepEqual(made[key],value,key);
  for(const key of ['display','command_allowlist','plugins','not_an_engine_key',...Object.keys(deletes)]) assert.equal(made[key],undefined,key);
  assert.equal(made.terminal.timeout,undefined);
 } finally { await fake.close(); }
});

const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sys, types, yaml
plugin, home, made = (pathlib.Path(arg) for arg in sys.argv[1:4])
given = json.loads(sys.argv[4])
def stub(name, **values):
    module = types.ModuleType(name); module.__dict__.update(values); sys.modules[name] = module; return module
def read(path): return (yaml.safe_load(path.read_text()) or {}) if path.exists() else {}
stub('hermes_cli'); stub('hermes_cli.config', read_user_config_raw=read, DEFAULT_CONFIG=given['defaults'])
stub('hermes_constants', get_hermes_home=lambda: home)
stub('utils', atomic_yaml_write=lambda path, data, **_: path.write_text(yaml.safe_dump(data)))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec); sys.modules['gtmworks'] = module; spec.loader.exec_module(module)
(home / 'config.yaml').write_text(yaml.safe_dump(given['main']))
module._same_tools(made)
print(json.dumps(read(made / 'config.yaml')))
`;

test('a new Agent made by the main Agent\'s tool takes the same settings',()=>{
 const home=mkdtempSync(join(tmpdir(),'new-agent-main-')), made=mkdtempSync(join(tmpdir(),'new-agent-made-'));
 try {
  const run=spawnSync('python3',['-c',script,plugin,home,made,JSON.stringify({main,defaults})],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr||run.stdout);
  const config=JSON.parse(run.stdout);
  // This path also copies the whole `approvals` and `bot_desktop` blocks, and writes the start folder and the voice.
  const {approvals,terminal,tts,...rest}=config;
  const {approvals:_,...expected}=company;
  assert.deepEqual(rest,expected);
  assert.deepEqual([approvals.mode,approvals.deny],['manual',['rm -rf /']]);
  assert.deepEqual(Object.keys(terminal),['cwd']);
 } finally { rmSync(home,{recursive:true,force:true}); rmSync(made,{recursive:true,force:true}); }
});
