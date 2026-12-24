import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Hermes forgets what an Agent left running in a sandbox when it restarts: a render went on, its Agent was told there is no
// such process, and nobody heard how it ended. The plugin writes each one down and sets Hermes's own reader on it again
// (gtmworks-plugin/kept_commands.py). What is written down and what is taken up is held here, with stand-ins for Hermes's
// registry; scripts/check-engine-commands.py asks the pinned Engine's own.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib, json, pathlib, sys, tempfile, threading, time, types

sys.path.insert(0, sys.argv[1]); home = pathlib.Path(tempfile.mkdtemp()) / ('ag-' + 'a' * 32); home.mkdir()
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
FIELDS = ('command', 'pid', 'pid_scope', 'started_at', 'session_key', 'notify_on_complete')
class Session:
    def __init__(self, id, env_ref=None, exited=False, **fields):
        self.id, self.env_ref, self.exited = id, env_ref, exited
        for field in FIELDS:
            setattr(self, field, fields.get(field))
class Registry:
    def __init__(self):
        self._lock, self._running, self.said = threading.Lock(), {}, []
    def _env_temp_dir(self, env): return '/tmp'
    def get(self, name): return self._running.get(name)
    def _env_poller_loop(self, *a): pass
    def _track_started(self, session, target, name, files):
        assert target == self._env_poller_loop
        self._running[session.id] = session; self.said.append([session.id, session.command, session.session_key, session.notify_on_complete, list(files[1:])])
    def _finish_exited(self, session, code, reason, source): self.said.append([session.id, reason, code])
class Terminal:
    def execute(self, command, timeout=None): return {'output': '' if 'proc_gone' in command else 'there\n'}
def write(path, value, mode=None): path.write_text(json.dumps(value))
stub('utils', atomic_json_write=write); stub('agent'); stub('agent.redact', redact_sensitive_text=lambda text, code_file=False: text.replace('sk-secret', '***'))
stub('hermes_constants', set_hermes_home_override=lambda home: None)
stub('tools'); stub('terminal_backends'); stub('terminal_backends.terminal_scope', build_profile_terminal_scope=lambda home: None, set_terminal_scope=lambda scope: None)
stub('tools.terminal_tool', _get_env_config=lambda: {'env_type': 'ssh'}); stub('terminal_backends.lifecycle', _create_configured_env=lambda *a, **k: Terminal())
def engine(role):
    """The plugin in a new process of the Engine's."""
    sys.argv = ['hermes', role]; sys.modules.pop('kept_commands', None)
    registry = Registry(); stub('terminal_backends.process_registry', _CHECKPOINT_FIELDS=FIELDS, ProcessSession=Session, process_registry=registry)
    return importlib.import_module('kept_commands'), registry

kept, registry = engine('dashboard')
one = lambda name, **more: Session(name, **{**dict(env_ref=Terminal(), command='render --key sk-secret', pid=7, pid_scope='sandbox', started_at=time.time(), session_key='chat', notify_on_complete=True), **more})
registry._running = {s.id: s for s in (one('proc_runs'), one('proc_gone'), one('proc_told'), one('proc_old', started_at=time.time() - 8 * 86400), one('proc_here', pid_scope='host', env_ref=None), one('proc_ended', exited=True))}
kept.left('read_file', home); nothing = not list(home.iterdir())
kept.left('terminal', home); written = sorted(json.loads((home / 'gtmworks-commands-dashboard.json').read_text()))
(home / 'logs/process-results').mkdir(parents=True); (home / 'logs/process-results/proc_told.json').write_text('{}')
other, others = engine('gateway'); alone = other.find(home) is None
again, registry = engine('dashboard'); again.find(home).join(10)
print(json.dumps([nothing, written, alone, sorted(registry.said)]))
`;

test('what an Agent left running in the sandbox is taken up by the process it came from, once, with its chat',()=>{
  const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  assert.deepEqual(JSON.parse(ran.stdout),[true,['proc_gone','proc_old','proc_runs','proc_told'],true,[
    ['proc_gone','lost',-1],
    ['proc_runs','render --key ***','chat',true,['/tmp/hermes_bg_proc_runs.log','/tmp/hermes_bg_proc_runs.pid','/tmp/hermes_bg_proc_runs.exit']],
  ]]);
});
