import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// #1245: a time zone written for an Agent reaches its next Run with no Engine restart. The pinned Engine's hermes_time
// caches a profile's zone by its config file's path for the life of the process, and a write through the Engine's config
// route (another process) never clears it, so a Run's "Conversation started" line kept the zone the first Run read. The
// plugin's section of the system prompt is rendered for a new session's prompt just before that line
// (agent/system_prompt.py), and its pre_llm_call hook runs at each turn's start, so both clear the cache with hermes_time's
// own reset_cache. The stand-in hermes_time below keeps the pinned one's cache: keyed by the config path, filled on first
// read, cleared only by reset_cache.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sys, types

plugin = pathlib.Path(sys.argv[1])
home = pathlib.Path(sys.argv[2]) / ('ag-' + 'a' * 32)
home.mkdir(parents=True)
config = home / 'config.yaml'

def stub(name, **values):
    module = types.ModuleType(name)
    module.__dict__.update(values)
    sys.modules[name] = module
    return module

stub('hermes_constants', get_hermes_home=lambda: home, get_config_path=lambda: config)

cache = {}
reads = []
def entry():
    key = ('config', str(config))
    if key not in cache:
        reads.append(key)
        text = config.read_text(encoding='utf-8') if config.exists() else ''
        cache[key] = next((line.split(':', 1)[1].strip() for line in text.splitlines() if line.startswith('timezone:')), '')
    return cache[key]
clock = stub('hermes_time', get_timezone_name=entry, reset_cache=cache.clear)
# Where a turn's start is kept (askers.py): the plugin's own store.
import sqlite3
stub('plugins'); stub('plugins.plugin_storage', plugin_db=lambda name: sqlite3.connect(home / 'store.db'))

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)

sections = {}
hooks = {}
class Context:
    def register_system_prompt_section(self, id, render, **kwargs):
        sections[id] = render
    def register_hook(self, name, hook, **kwargs):
        hooks.setdefault(name, []).append(hook)
    def register_middleware(self, *a, **k): pass
    def register_tool(self, *args, **kwargs):
        pass
    def register_platform_handler(self, *args, **kwargs):
        pass
module.register(Context())
render = sections[module.RULE_SECTION]

out = {}
config.write_text('timezone: Africa/Cairo\n', encoding='utf-8')
render({})
out['first'] = clock.get_timezone_name()
# The Administrator writes another zone on the Advanced settings tab: the Engine's config route saves it in place.
config.write_text('timezone: Pacific/Kiritimati\n', encoding='utf-8')
out['cached_before_next_prompt'] = clock.get_timezone_name()
rule = render({})
out['next_prompt'] = clock.get_timezone_name()
out['rule'] = rule == module.RULE
# A zone cleared on the tab reaches the next prompt as no zone (the server's own time).
config.write_text('model: x\n', encoding='utf-8')
render({})
out['cleared'] = clock.get_timezone_name()
# A session that goes on renders no section again: its next turn's start clears the cache for what the turn reads.
config.write_text('timezone: Asia/Tokyo\n', encoding='utf-8')
clock.get_timezone_name()
config.write_text('timezone: Europe/Lisbon\n', encoding='utf-8')
for hook in hooks['pre_llm_call']:
    hook(session_id='s', turn_id='s:1', user_message='hi')
out['next_turn'] = clock.get_timezone_name()
# An Engine whose hermes_time cannot be imported or cannot clear still gets the rule.
del clock.reset_cache
out['rule_without_reset'] = render({}) == module.RULE
for hook in hooks['pre_llm_call']:
    hook(session_id='s', turn_id='s:2')
sys.modules['hermes_time'] = None
out['rule_without_clock'] = render({}) == module.RULE
print(json.dumps(out))
`;

test('a time zone written for an Agent is the one its next prompt reads, with no Engine restart', () => {
 const folder=mkdtempSync(join(tmpdir(),'plugin-time-zone-'));
 try {
  const run=spawnSync('python3',['-c',script,plugin,folder],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr||run.stdout);
  const out=JSON.parse(run.stdout);
  assert.equal(out.first,'Africa/Cairo');
  // The Engine's own cache still holds the old zone after the write: the case #1245 found.
  assert.equal(out.cached_before_next_prompt,'Africa/Cairo');
  assert.equal(out.next_prompt,'Pacific/Kiritimati','the next prompt reads the zone just written');
  assert.equal(out.rule,true,'the section is still the rule');
  assert.equal(out.cleared,'');
  assert.equal(out.next_turn,'Europe/Lisbon','a turn of a session that goes on reads the zone just written');
  assert.equal(out.rule_without_reset,true);
  assert.equal(out.rule_without_clock,true);
 } finally { rmSync(folder,{recursive:true,force:true}); }
});
