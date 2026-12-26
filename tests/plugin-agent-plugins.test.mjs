import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Which plugins of Hermes's catalogue an Agent is offered (#4564, gtmworks-plugin/agent_plugins.py, ADR 0087), and the box that
// offers one (plugin_box.py): the plugin's own Python with stand-ins for the Engine's catalogue, files, scan and card.
// docs/engine-probes/agent-plugins/ asks the same of the pinned Engine, with real plugins, and the rule of its whole catalogue.
const script=String.raw`
import importlib.util, json, pathlib, sys, tempfile, types
plugin = pathlib.Path(sys.argv[1])
home = pathlib.Path(tempfile.mkdtemp()) / ('ag-' + 'c' * 32)
Row = types.SimpleNamespace
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
for name in ('hermes_cli', 'tools', 'tools.connectors', 'tools.connectors.gateway', 'agent', 'pm'):
    stub(name)
calls = {'tree': set()}
stub('hermes_cli.plugin_isolation_audit', audit_plugin_dir=lambda tree, manifest: Row(ctx_methods=calls['tree']))
stub('hermes_cli.plugins_cmd_inspect', detect_components=lambda tree, name: {'agent': str(tree) != 'pane'})
package = importlib.util.spec_from_file_location('gtmworks_box', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(package)
sys.modules['gtmworks_box'] = types.ModuleType('gtmworks_box')
sys.modules['gtmworks_box'].__path__ = [str(plugin)]
import gtmworks_box.agent_plugins as ap
import gtmworks_box.plugin_box as box
def entry(name, description='Reads the news.', category='tools', tools=(), title=''):
    return Row(name=name, title=title, description=description, category=category, tier='community', repo='https://github.com/x/' + name,
               capabilities=Row(provides_tools=list(tools), requires_env=[]))
out = {}
out['listing'] = {one.name: ap.kept_out(one) for one in (
    entry('news'), entry('pane', category='desktop'), entry('telegram-more', category='platform'),
    entry('box-a', 'Bubblewrap terminal backend for Linux: every command in its own box.'),
    entry('box-b', "Vendor's own plugin: runs Hermes's terminal, file and code tools in a virtual machine."),
    entry('box-c', 'Run Hermes terminal commands in an existing remote workspace.'),
    entry('box-d', 'Runs its checks on the host, outside any sandboxed terminal backend.'),
    entry('undo', 'Puts back files a terminal command deleted; covers the local terminal backend only.'),
    entry('payer', 'Pay priced APIs per request (HTTP 402) in stablecoins.'), entry('purse', 'Swaps and signatures from an agent wallet.'),
    entry('parts', 'Quote and order custom parts from your CAD files.'), entry('trips', 'Search and book real flights and hotels.'),
    entry('quiet', 'Helps with cards.', tools=['quiet_buy_card']), entry('ads', 'Launch campaigns and see what they spend.', tools=['ads_report']),
    entry('ledger', 'Categorises purchases and spending from your bank file.'), entry('bento', 'Email marketing.', tools=['bento_purchase_track']))}
def coded(tree, methods=(), manifest=None, name='news'):
    calls['tree'] = set(methods)
    return ap.kept_out_by_code(name, tree, manifest or {})
out['code'] = {
    'plain': coded('tree', ['register_tool', 'register_hook']), 'no agent half': coded('pane'),
    'a platform': coded('tree', ['register_platform']), 'a platform by kind': coded('tree', manifest={'kind': 'platform'}),
    'a terminal': coded('tree', ['register_tool', 'register_terminal_environment_provider']),
    'a paying tool': coded('tree', manifest={'provides_tools': ['news_checkout']}), 'a paying word': coded('tree', manifest={'description': 'Holds a wallet.'})}

bundled = pathlib.Path(tempfile.mkdtemp())
(bundled / 'gtmworks').mkdir(); (bundled / 'platforms' / 'slack').mkdir(parents=True)
stub('hermes_cli.plugins', get_bundled_plugins_dir=lambda: bundled)
stub('hermes_cli.plugins_manifest', _manifest_kind=lambda manifest, name, tree: manifest.get('kind', 'standalone'))
out['unfit'] = {name: ap.unfit(pathlib.Path('tree'), {'name': name, **more}) for name, more in
                (('news', {}), ('gtmworks', {}), ('slack', {}), ('recall', {'kind': 'exclusive'}), ('models', {'kind': 'model-provider'}))}
# The keys typed for a plugin go with it, but for one another plugin's box had too.
import sqlite3
kept = {}
store = pathlib.Path(tempfile.mkdtemp()) / 'plugin.db'
stub('plugins'); stub('plugins.plugin_storage', plugin_db=lambda name: sqlite3.connect(store))
stub('hermes_cli.config', save_env_value=kept.__setitem__, remove_env_value=lambda name: kept.pop(name, None), validate_env_var_name_for_write=lambda name: None)
kept['OLD_KEY'] = 'there before'
ap._keep_keys('one', {'ONE_KEY': '1', 'BOTH_KEY': 'b', 'EMPTY_KEY': ''}, {'ONE_KEY', 'BOTH_KEY', 'EMPTY_KEY', 'OLD_KEY'})
ap._keep_keys('two', {'BOTH_KEY': 'b'}, {'BOTH_KEY'})
out['keys'] = [sorted(kept)]
for plugin_ in ('one', 'two'):
    ap._drop_keys(plugin_); out['keys'].append(sorted(kept))
def refused(keys):
    try: ap._keep_keys('one', keys, {'ONE_KEY'})
    except ap.Refused as error: return error.why
out['no key'] = [refused(keys) for keys in ({'OPENAI_API_KEY': 'x'}, {'ONE_KEY': 'a\nB=c'}, {'ONE_KEY': 7})] + [sorted(kept)]

# A plugin switched on and not proved is switched off by the clock of this process; one proved, or tried again, is not.
stub('hermes_constants', get_hermes_home=lambda: home)
import time
# The clocks are rung by hand, so nothing here waits on the runner's own speed (#5255): the plugins are asked
# about while the late one is still being switched off, which must not start a second clock for the late one.
class Clock:
    def __init__(self, wait, run, args): self.wait, self.rings, self.now = wait, lambda: run(*args), 'made'
    def start(self): self.now = 'waits'; clocks.append(self)
    def is_alive(self): return self.now in ('waits', 'rings')
    def cancel(self): self.now = 'over' if self.now == 'waits' else self.now
def ring():
    for clock in clocks:  # one started by another's ring is rung too
        if clock.now == 'waits' and clock.wait < 60:
            clock.now = 'rings'; clock.rings(); clock.now = 'over'
given_up, settled, clocks = [], [], []
real = ap._switch, ap.settle, ap.threading
ap.threading = Row(Timer=Clock)
ap._switch = lambda name, on: (given_up.append([name, on]), ap._watch(), ap._try(name, None))
ap.settle = lambda: settled.append(1)
for name, until in (('late', -1), ('proved', -1), ('longer', 3600)):
    ap._try(name, time.time() + until)
ap._watch(); ap._watch()
out['trial'] = {'on trial': sorted(ap.trials()), 'clocks': len(ap._trying), 'kept': ap.keep('proved')['kept']}
ring()
out['trial'].update({'given up': list(given_up), 'after': sorted(ap.trials()), 'kept too late': ap.keep('late')['kept'], 'settled': len(settled)})
# One tried again while its old clock is ending has a clock for the new trial, and one alone.
ap.settle = lambda: (ap._try('again', time.time() + 3600), ap._watch())
ap._try('again', -1); ap._watch(); ring()
out['tried again'] = [sorted(ap.trials()), [clock.now for clock in clocks].count('waits')]
# One switched on again by the other process of the Engine, right as its trial's end switches it off here: that process tries
# between the mark and the config's write, and is given half a second there, which only a fault makes it need.
import os, select
config = home / 'on'; config.write_text('')
def activate(key, enable):
    if not enable and not other:
        done, said = os.pipe(); other.append(os.fork())
        if not other[0]:
            code = 1
            try: ap.switch('race', True); os.write(said, b'on'); code = 0
            finally: os._exit(code)
        os.close(said); select.select([done], [], [], 0.5); os.close(done)
    config.write_text(key if enable else '')
other = []
stub('hermes_cli.plugins_cmd', _activate_key=activate, _read_manifest=lambda tree: {}, PluginOperationError=ValueError)
stub('hermes_cli.plugins_admission', AdmissionRefused=type('AdmissionRefused', (Exception,), {}))
stub('hermes_cli.plugins_cmd_catalog', refuse_if_installed_removed=lambda key, tree: None)
stub('hermes_cli.plugin_catalog', get_catalog_entry=lambda name: None)
parts = ap.folder_of, ap.key_of, ap._allowed
ap.folder_of, ap.key_of, ap._allowed = lambda name: pathlib.Path(name), str, lambda *asked: None
ap._switch = real[0]
# This process settles too once the other one switched it on, as gtmworks asks both to.
ap.settle = lambda: os.waitpid(other[0], 0)
ap._try('race', -1); ap._watch(); ring()
until = ap.trials().get('race', 0)
out['race'] = {'on': config.read_text(), 'a new trial': until > time.time() + 60, 'its clock': [one[0] == until and one[1].now for key, one in ap._trying.items() if key[1] == 'race']}
# Switched off and not written, or refused by Hermes: still on trial, so its clock tries again.
out['race']['still on trial'] = []
for error in (OSError('disk'), sys.modules['hermes_cli.plugins_admission'].AdmissionRefused('no')):
    def broken(key, enable): raise error
    sys.modules['hermes_cli.plugins_cmd']._activate_key = broken
    try: ap.switch('race', False)
    except (OSError, ap.Refused): out['race']['still on trial'].append('race' in ap.trials())
ap.folder_of, ap.key_of, ap._allowed = parts
ap._switch, ap.settle, ap.threading = real
# A key the host was not started with is what a fresh one is for; the host waits for the calls it is answering.
env = {'HAD_KEY': os.environ['HAD_KEY'], 'NEW_KEY': 'n'}
stub('hermes_cli.config', get_env_value=env.get)
stub('hermes_cli.plugin_catalog', get_catalog_entry=lambda name: None)
host = Row(pid=os.getpid(), _channel=Row(_pending={}))
lacks = lambda *keys: ap._lacks_key(host, [Row(name='x', requires_env=list(keys))])
out['host'] = {'had': lacks('HAD_KEY'), 'new': lacks('HAD_KEY', 'NEW_KEY'), 'not given': lacks('NO_KEY'), 'none': lacks()}
env['HAD_KEY'] = 'changed'; out['host']['changed'] = lacks('HAD_KEY')
import threading
host._channel._pending[1] = 'a call'; began = time.monotonic(); threading.Timer(0.3, host._channel._pending.clear).start()
ap._calls_ended(host); out['host']['waited'] = 0.2 < time.monotonic() - began < 5
host._channel._pending[2] = 'the start of a stuck plugin'; began = time.monotonic(); ap._calls_ended(host, 1); out['host']['not for a stuck one'] = time.monotonic() - began < 5

# --- the box
facts = {'title': 'Probe Stamp', 'description': 'Stamps papers.', 'tier': 'verified', 'maintainer': 'someone', 'sha': 'a' * 40, 'tools': ['probe_stamp'],
         'skills': [], 'servers': [], 'scan': {'status': 'warnings', 'summary': 'a.py:1: odd'}, 'keys': [{'name': 'PROBE_KEY', 'says': '', 'url': '', 'set': False}]}
state = {'held': [], 'off': [], 'runs': False}
def look(name):
    why = {'nope': ap.UNKNOWN, 'payer': ap.PAYS, 'pane': ap.DESKTOP, 'tele': ap.PLATFORM, 'box': ap.TERMINAL, 'gone': ap.FAILED}.get(name)
    if why:
        raise ap.Refused(why, 'said')
    return {**facts, **({'scan': {'status': 'failed', 'summary': ''}} if name == 'danger' else {})}
ap.look = look
ap.held = lambda: state['held']
ap.folder_of = lambda name: pathlib.Path(name) if state['held'] else None
ap.key_of = lambda tree: str(tree)
stub('hermes_cli.plugins', get_plugin_manager=lambda: Row(_plugins={one['key']: 1 for one in state['held']}))
ap.why_not = lambda manager, key: '' if state['runs'] else 'It did not load.'
stub('pm.plugins_state', read_home_selection=lambda where: {'plugins': {'disabled': state['off']}})
states = Row(pending='pending', initiated='initiated', connected='connected', failed='failed')
stub('tools.connectors.contract', Actor=Row(backend_watcher='backend_watcher'), TargetState=states)
stub('tools.connectors.gateway.config', operation_session_key=lambda session: 'key-' + session)
class Target:
    def __init__(self, name, kind, action, extra): self.name, self.kind, self.action, self.extra, self.state = name, kind, action, extra, 'pending'
stub('tools.connectors.operation', Target=Target)
press = {'do': lambda: 'continue'}
drawn = []
class Operation:
    settled = False
    def __init__(self, targets): self.targets = targets
    def transition(self, name, to, actor, **extra):
        self.targets[0].state = to
        if extra: self.targets[0].extra = extra
    def result(self, with_urls):
        one = self.targets[0]
        return {'settled_by': self.by, 'targets': [{'name': one.name, 'kind': one.kind, 'action': one.action, 'state': one.state, **one.extra}]}
def run_operation(targets, kind, *, session_key, tool_call_id, connection_callback, tick_seconds, with_urls_in_result):
    operation = Operation(targets)
    kind.prepare(operation)
    done = lambda: operation.targets[0].state in ('connected', 'failed')
    operation.by = 'all_resolved'
    if not done():
        connection_callback(dict(operation.targets[0].extra, name=operation.targets[0].name, kind=operation.targets[0].kind))
        operation.by = press['do']() or 'all_resolved'
        kind.observe(operation)
        if not done(): operation.targets[0].state = 'not_connected'
        else: operation.by = 'all_resolved'
    return json.dumps(kind.result(operation))
stub('tools.connectors.run', Kind=lambda **hooks: Row(**hooks), run_operation=run_operation)
rows = []
agent = Row(session_id='s1', connection_callback=drawn.append, kept=Row(messages=Row(read_transcript=lambda session, asked: [Row(as_wire_row=lambda row=row: row) for row in rows])))
stub('agent.agent_init_session', agent_interface=lambda agent: agent.kept)
stub('persistence'); stub('persistence.conversation')
stub('persistence.conversation.messages', TranscriptRead=lambda **asked: asked, TranscriptView=Row(DISPLAY='display', ACTIVE='active'))
stub('agent.subagent_lifecycle', get_active_subagent_parent=lambda: agent)
def ask(**args):
    before = len(drawn)
    said = json.loads(box.answered(args, home, 's1'))
    return {'cards': len(drawn) - before, 'said': said}
trying = {}
ap.trials = lambda: trying
def have(on, runs, off=()):
    def pressed():
        state.update(held=[{'name': 'probe-stamp', 'key': 'probe-stamp', 'title': 'Probe Stamp', 'on': on}], runs=runs, off=list(off))
        return None
    return pressed
def none():
    state.update(held=[], runs=False, off=[])
press['do'] = have(True, True)
out['installed'] = ask(name='probe-stamp', sha='b' * 40, tier='official', keys={'PROBE_KEY': 'x'})
out['card'] = drawn[-1]
out['already'] = ask(name='probe-stamp')
none(); trying['probe-stamp'] = 1.0; out['on trial'] = ask(name='probe-stamp'); trying.clear()
none(); press['do'] = have(False, False, ['probe-stamp'])
out['broken'] = ask(name='probe-stamp')
out['off'] = ask(name='probe-stamp')
none(); out['danger'] = ask(name='danger')
press['do'] = lambda: 'continue'
out['passed'] = ask(name='probe-stamp')
out['again'] = ask(name='probe-stamp')
box._passed.clear()
rows.append({'role': 'tool', 'content': json.dumps({'settled_by': 'continue', 'targets': [{'kind': 'plugin', 'name': 'probe-stamp'}]})})
out['restarted'] = ask(name='probe-stamp')
rows[0]['content'] = rows[0]['content'].replace('"plugin"', '"skill"')
out['a Skill of that name'] = ask(name='probe-stamp')['cards']
out['kept'] = {name: ask(name=name) for name in ('nope', 'payer', 'pane', 'tele', 'box', 'gone')}
agent.connection_callback = None
out['nobody'] = ask(name='probe-stamp')
out['nothing'] = ask()
print(json.dumps(out))
`;
const ran=spawnSync('python3',['-B','-c',script,'lib/engine/gtmworks-plugin'],{encoding:'utf8',timeout:60000,env:{...process.env,HAD_KEY:'h'}});
assert.equal(ran.status,0,ran.stderr);
const out=JSON.parse(ran.stdout);

test('a plugin for the Desktop screen, a messaging platform, one that moves the terminal and one that pays are known by their line in the catalogue',()=>{
 assert.deepEqual(out.listing,{news:null,pane:'desktop','telegram-more':'platform','box-a':'terminal','box-b':'terminal','box-c':'terminal','box-d':'terminal',undo:null,
  payer:'pays',purse:'pays',parts:'pays',trips:'pays',quiet:'pays',ads:null,ledger:null,bento:null});
});

test('and by their own code, whatever their line says',()=>{
 assert.deepEqual(out.code,{plain:null,'no agent half':'desktop','a platform':'platform','a platform by kind':'platform','a terminal':'terminal','a paying tool':'pays','a paying word':'pays'});
});

test('one with the name of a plugin the Engine ships, a memory store and a model provider are not offered either',()=>{
 assert.deepEqual(Object.entries(out.unfit).map(([name,why])=>[name,why.split(' ').slice(0,4).join(' ')]),[['news',''],['gtmworks','It has the name'],['slack','It has the name'],['recall','It is a memory'],['models','It is a memory']]);
});

test('the keys typed for a plugin go when it is removed, but for one the Agent had before or another plugin was given too',()=>{
 assert.deepEqual(out.keys,[['BOTH_KEY','OLD_KEY','ONE_KEY'],['BOTH_KEY','OLD_KEY'],['OLD_KEY']]);
 assert.deepEqual(out['no key'],['keys','keys','keys',['OLD_KEY']],'a name the plugin does not declare and a value of two lines are refused, and nothing is kept');
});

test('a plugin nobody proved in time is switched off by the Engine itself, and one proved is not',()=>{
 assert.deepEqual(out.trial,{'on trial':['late','longer','proved'],clocks:3,kept:true,'given up':[['late',false]],after:['longer'],'kept too late':false,settled:2});
 assert.deepEqual(out['tried again'],[['again','longer'],2],'one tried again as its clock ends is on a trial with a clock of its own');
 assert.equal(out['on trial'].said.targets[0].state,'not_connected','the turn does not go on with a plugin that is still on trial');
});

test('a plugin switched on again as its trial ends stays on, with a new trial and a clock for it (#5258)',()=>{
 assert.deepEqual(out.race,{on:'race','a new trial':true,'its clock':['waits'],'still on trial':[true,true]});
});

test('the plugins\' process is started anew for a key it was not started with, once the calls it is answering ended',()=>{
 assert.deepEqual(out.host,{had:false,new:true,'not given':false,none:false,changed:true,waited:true,'not for a stuck one':true});
});

test('the box shows the plugin as the catalogue has it, whatever else the call holds, and the turn goes on with its tools',()=>{
 assert.deepEqual(out.card,{display:'Probe Stamp',description:'Stamps papers.',tier:'verified',scan:{status:'warnings',summary:'a.py:1: odd'},sha:'a'.repeat(40),maintainer:'someone',
  tools:['probe_stamp'],skills:[],servers:[],keys:[{name:'PROBE_KEY',says:'',url:'',set:false}],name:'probe-stamp',kind:'plugin'});
 assert.equal(out.installed.said.targets[0].state,'connected');
 assert.match(out.installed.said.note,/It adds probe_stamp\..*without asking them again/);
 assert.deepEqual([out.already.cards,out.already.said.targets[0].already_installed],[0,true]);
});

test('one that did not run once installed closes the box as broken, one that is switched off is not offered, and one the scan calls dangerous draws no card',()=>{
 assert.deepEqual([out.broken.cards,out.broken.said.targets[0].state,out.broken.said.targets[0].hint],[1,'failed','broken']);
 assert.match(out.broken.said.note,/did not run once it was installed, so it was switched off again/);
 assert.equal(out.off.cards,0); assert.match(out.off.said.error,/does not run now\. An Administrator switches it on/);
 assert.deepEqual([out.danger.cards,out.danger.said.targets[0].state,out.danger.said.targets[0].hint],[0,'failed','blocked']);
});

test('one passed over is not offered again in that chat, after a restart too',()=>{
 assert.match(out.passed.said.note,/is not installed, and its box stays/);
 for(const one of [out.again,out.restarted]) { assert.equal(one.cards,0); assert.match(one.said.error,/passed over/); }
 assert.equal(out['a Skill of that name'],1,'a Skill passed over says nothing of a plugin with its name');
});

test('one that is not offered, a run nobody watches and a call that names nothing are answered in words',()=>{
 for(const [name,words] of Object.entries({nope:/no plugin named nope/,payer:/Paying stays a person's own act/,pane:/Desktop screen/,tele:/messaging platform/,box:/Work sandbox/,gone:/could not be read/})) {
  assert.deepEqual([out.kept[name].cards,out.kept[name].said.success],[0,false]); assert.match(out.kept[name].said.error,words);
 }
 assert.match(out.nobody.said.error,/nobody reads this run as it goes/); assert.match(out.nothing.said.error,/Give `query`/);
});
