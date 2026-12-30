import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Hermes's own connections tool, as the plugin's hooks change it on every profile (#4561, ADR 0083): a call that names Apps
// becomes the card that waits for a press, and no call reaches the Nous portal, whoever asks (#1361; Omar, vault decision
// 0125: hosted connectors are locked). Which of the tool's calls reach the portal is read from the pinned Engine's source
// (docs/engine-probes/connections-tool.md, "With a route out"): every hosted action (`display`, `status` and the default,
// `connect`, `reconnect`, `rename`), and an MCP action naming a server the profile does not have. The plugin's own Python on a
// real profile folder with stand-ins for the Engine's modules; docs/engine-probes/app-box/ asks the same of the pinned Engine.
const script=String.raw`
import copy, importlib.util, json, pathlib, sys, tempfile, threading, time, types
import yaml
plugin = pathlib.Path(sys.argv[1])
home = pathlib.Path(tempfile.mkdtemp()) / ('ag-' + 'c' * 32)
(home / 'mcp-tokens').mkdir(parents=True)
config = home / 'config.yaml'
config.write_text(yaml.safe_dump({'model': 'x', 'mcp_servers': {
    'meta-ads': {'url': 'https://mcp.facebook.com/ads', 'auth': 'oauth', 'enabled': True},
    'switched-off': {'url': 'https://off.example/mcp', 'enabled': False},
}}), encoding='utf-8')
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
read = lambda path: yaml.safe_load(pathlib.Path(path).read_text(encoding='utf-8')) if pathlib.Path(path).exists() else {}
def write(path, held, **_):
    # Whole or not at all, as the Engine's own: the watch reads the file from another thread.
    beside = pathlib.Path(str(path) + '.new')
    beside.write_text(yaml.safe_dump(held, sort_keys=False), encoding='utf-8')
    beside.replace(path)
stub('hermes_cli', profiles=stub('hermes_cli.profiles'))
stub('hermes_cli.config', read_user_config_raw=read)
stub('hermes_cli.config_backend', CONFIG_MUTATION_LOCK=threading.Lock())
probed = []
stub('hermes_cli.mcp_config', _probe_single_server=lambda name, entry, **_: probed.append(name))
import contextlib
stub('tools')
stub('tools.mcp'); stub('tools.mcp.auth'); stub('tools.mcp.auth.flows', suppress_interactive_oauth=contextlib.nullcontext)
stub('hermes_constants', get_hermes_home=lambda: home)
stub('utils', atomic_yaml_write=write)
surface = {'is': 'card'}
stub('tools.connectors')
stub('tools.connectors.turn', connection_surface=lambda: surface['is'])
stub('tools.connectors.gateway')
stub('tools.connectors.gateway.config', operation_session_key=lambda session: 'key-' + session)
class Target:
    def __init__(self, name): self.name, self.state = name, types.SimpleNamespace(value='pending')
class Card:
    def __init__(self, call, names): self.tool_call_id, self.settled, self.deadline_at, self.targets = call, False, time.time() + 600, {n: Target(n) for n in names}
    def target(self, name): return self.targets.get(name)
cards = {}
live = stub('tools.connectors.live', current=lambda key, profile_home=None: cards.get(key))
sys.modules['tools.connectors'].live = live
approved = []
def respond(card, answer):
    for one in json.loads(answer)['targets']:
        approved.append(one); card.targets[one['name']].state.value = 'connected'
    card.settled = True
stub('tools.connectors.run', respond=respond)
# Hermes's own re-read of the profile's secrets into the turn's: which card had been approved by then.
reread = []
stub('agent'); stub('agent.secret_scope', refresh_installed_secret_scope=lambda of: reread.append([str(of) == str(home), len(approved)]))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
module.app_box.EVERY = 0.02
def ask(args, session='s', call='c1'):
    return module._pre_tool_call(tool_name='manage_connections', args=args, session_id=session, tool_call_id=call)
def until(check):
    end = time.time() + 10
    while not check():
        assert time.time() < end, 'it never came'
        time.sleep(0.01)
servers = lambda: read(config).get('mcp_servers')
`;
const python=(code,...args)=>{ const run=spawnSync('python3',['-c',script+code,'lib/engine/gtmworks-plugin',...args],{encoding:'utf8'}); assert.equal(run.status,0,run.stderr); return JSON.parse(run.stdout.trim().split('\n').at(-1)); };
/** @param {any[]} calls */
const hook=calls=>python(String.raw`
out = []
for at, args in enumerate(json.loads(sys.argv[2])):
    out.append(ask(args, call=f'c{at}'))
    module._post_tool_call(tool_name='manage_connections', session_id='s', tool_call_id=f'c{at}')
print(json.dumps(out))
`,JSON.stringify(calls));
const box=(...names)=>({action:'modify',args:{action:'enable',connectors:names.map(name=>({name,mcp:true}))}});

test('a call that names an App becomes its box, whatever action and spelling it was written with, never a hosted connector', () => {
 const calls=[
  [{action:'enable',connectors:[{name:'canva',mcp:true}]},['canva']],
  [{action:'connect',connectors:['Canva']},['canva']],
  [{action:'CONNECT ',connectors:'google analytics'},['google-analytics']],
  [{action:'reconnect',connectors:['github'],force:true},['github']],
  [{action:'install',connectors:[{name:'GitHub'}]},['github']],
  [{action:'authorize',connectors:[{name:' Meta-Ads ',mcp:true}]},['meta-ads']],
  [{action:'enable',connectors:[{name:'switched-off',mcp:true}]},['switched-off']],
  [{action:'enable',connectors:[{name:'canva',mcp:true},{name:'Canva'},{name:'notion'}]},['canva','notion']],
 ];
 hook(calls.map(([args])=>args)).forEach((answer,at)=>assert.deepEqual(answer,box(...calls[at][1]),JSON.stringify(calls[at][0])));
});

test('every call that reaches the Nous portal is refused, and told the truth about the Agent\'s own Apps', () => {
 for(const answer of hook([{action:'status'},{action:'status',connectors:['gmail']},{},{action:'display',connectors:['gmail']},{action:'rename',connectors:[{name:'gmail',alias:'work',to:'home'}]}])) {
  assert.equal(answer.action,'block');
  assert.match(answer.message,/^This tool only puts a box in the chat/);
  assert.match(answer.message,/This Agent has meta-ads, switched-off\./);
  assert.match(answer.message,/"meta-ads" waits for an Administrator's sign-in/,'#3336: a waiting App is said to wait, never to be missing');
 }
});

test('an App gtmworks does not have is refused by its name with the ones it has, and so is a call that names none; one unknown name opens no box for the others', () => {
 const [unknown,both,none]=hook([{action:'connect',connectors:['canva_mcpx']},{action:'enable',connectors:[{name:'canva',mcp:true},{name:'nothing-such',mcp:true}]},{action:'enable'}]);
 assert.equal(unknown.action,'block');
 assert.match(unknown.message,/gtmworks has no App called canva_mcpx\..*GitHub/);
 assert.match(both.message,/no App called nothing-such/);
 assert.match(none.message,/^Name the App to connect/);
});

test('an App the company added itself, called by a near name, is named first in the refusal, and no box opens for it; a profile with no Apps reads the catalogue alone (#4860)', () => {
 const {near,held,empty}=python(String.raw`
def having(own):
    write(config, {'model': 'x', 'mcp_servers': own})
    return ask({'action': 'enable', 'connectors': [{'name': 'acme', 'mcp': True}]})
near = having({'acme-mcp': {'url': 'https://acme.example/mcp', 'auth': 'oauth', 'enabled': True}, 'left-behind': dict(module.app_box.PLACE)})
print(json.dumps({'near': near, 'held': list(servers()), 'empty': having({})}))
`);
 assert.equal(near.action,'block');
 assert.match(near.message,/^This Agent already has: acme-mcp; use one of these names if it is the one meant\. .*no App called acme\..*GitHub/);
 assert.deepEqual(held,['acme-mcp','left-behind'],'nothing is written for a near name');
 assert.equal(empty.action,'block');
 assert.match(empty.message,/^gtmworks has no App called acme\. The Apps it can connect: /);
});

test('where nobody reads the reply as it goes, no box is opened and nothing is written', () => {
 const {said,held}=python(String.raw`
surface['is'] = 'plain'
said = ask({'action': 'enable', 'connectors': [{'name': 'canva', 'mcp': True}]})
print(json.dumps({'said': said, 'held': list(servers())}))
`);
 assert.equal(said.action,'block');
 assert.match(said.message,/nobody reads this run as it goes.*Canva still has to be connected/);
 assert.deepEqual(held,['meta-ads','switched-off']);
});

test('a hook that fails refuses the call: the Engine would go on with it', () => {
 const said=python(String.raw`
def broken(*_a, **_k): raise RuntimeError('x')
module.app_box.opened = broken
print(json.dumps(ask({'action': 'connect', 'connectors': ['gmail']})))
`);
 assert.equal(said.action,'block');
});

test('the App\'s place stands only until the card is open, and the card is approved once the profile has the App on and it answers', () => {
 const out=python(String.raw`
ask({'action': 'enable', 'connectors': [{'name': 'canva', 'mcp': True}]})
out = {'placed': servers().get('canva')}
card = cards['key-s'] = Card('c1', ['canva'])
until(lambda: 'canva' not in servers())
out['taken'] = list(servers())
time.sleep(0.1)
out['early'] = [list(approved), list(probed)]
held = read(config)
held['mcp_servers']['canva'] = {'url': 'https://mcp.canva.com/mcp', 'auth': 'oauth', 'enabled': True}
write(config, held)
time.sleep(0.1)
out['unsigned'] = [list(approved), list(probed)]
(home / 'mcp-tokens' / 'canva.json').write_text('{}')
until(lambda: card.settled)
out['approved'], out['probed'], out['reread'] = approved, probed, reread
print(json.dumps(out))
`);
 assert.deepEqual(out.placed,{url:'https://gtmworks.invalid/',enabled:false},'off, at an address that is nobody\'s');
 assert.deepEqual(out.taken,['meta-ads','switched-off']);
 assert.deepEqual(out.early,[[],[]],'nobody is asked anything before the press');
 assert.deepEqual(out.unsigned,[[],[]],'an App whose sign-in is not made still waits');
 assert.deepEqual([out.approved,out.probed],[[{name:'canva',status:'approved'}],['canva']]);
 assert.deepEqual(out.reread,[[true,0]],'the turn knows the key just saved before its card is answered, or it loses the App\'s tools (#4864)');
});

test('a card that ends unpressed ends its watch and leaves no place behind, a press after it included', () => {
 const out=python(String.raw`
ask({'action': 'enable', 'connectors': [{'name': 'canva', 'mcp': True}]})
module._post_tool_call(tool_name='manage_connections', session_id='s', tool_call_id='c1')
until(lambda: 'canva' not in servers())
until(lambda: not [one for one in threading.enumerate() if one.name == 'gtmworks-app-box'])
print(json.dumps({'held': list(servers()), 'approved': approved, 'kept': len(module.app_box._ended)}))
`);
 assert.deepEqual(out,{held:['meta-ads','switched-off'],approved:[],kept:0});
});

test('a card nobody presses ends after a minute and a half, and one whose sign-in began keeps the Engine\'s ten minutes', () => {
 const [quiet,begun]=python(String.raw`
out = []
for call, began in (('c1', False), ('c2', True)):
    ask({'action': 'enable', 'connectors': [{'name': 'canva', 'mcp': True}]}, call=call)
    card = cards['key-s'] = Card(call, ['canva'])
    until(lambda: card.deadline_at < time.time() + 100)
    if began:
        # What a sign-in writes first: the client it registers, long before its token.
        (home / 'mcp-tokens' / 'canva.client.json').write_text('{}')
        until(lambda: card.deadline_at > time.time() + 500)
    time.sleep(0.1)
    out.append(round(card.deadline_at - time.time(), -1))
    module._post_tool_call(tool_name='manage_connections', session_id='s', tool_call_id=call)
print(json.dumps(out))
`);
 assert.deepEqual([quiet,begun],[90,600]);
});

test('a press as gtmworks makes it, whose files are links to a sign-in not there yet, is seen to have begun and connects the App in the same Turn (#4927)', () => {
 const out=python(String.raw`
held = read(config)
held['mcp_servers']['canva'] = {'url': 'https://mcp.canva.com/mcp', 'auth': 'oauth', 'enabled': True}
write(config, held)
out = []
shared = home.parent / 'shared'
shared.mkdir()
# The second card is for an App whose links an earlier press left, with nobody signed in.
for call in ('c1', 'c2'):
    approved.clear()
    (shared / 'canva.json').unlink(missing_ok=True)
    ask({'action': 'enable', 'connectors': [{'name': 'canva', 'mcp': True}]}, call=call)
    card = cards['key-s'] = Card(call, ['canva'])
    until(lambda: card.deadline_at < time.time() + 100)
    # As the press's join gives an Agent the shared sign-in, whether or not its files are there.
    module.app_sign_ins._link(home, 'canva', shared / 'canva')
    until(lambda: card.deadline_at > time.time() + 500)
    (shared / 'canva.json').write_text(json.dumps({'access_token': 'x'}))
    until(lambda: card.settled)
    out.append(list(approved))
    module._post_tool_call(tool_name='manage_connections', session_id='s', tool_call_id=call)
print(json.dumps(out))
`);
 assert.deepEqual(out,[[{name:'canva',status:'approved'}],[{name:'canva',status:'approved'}]]);
});

test('the card\'s answer tells the Agent to carry on, that the person chose Not now, or what still waits; any other tool\'s answer is left alone', () => {
 const settled=(state,note,by='deadline')=>JSON.stringify({status:'settled',settled_by:by,targets:[{name:'canva',state}],note});
 const [done,open,left,other,text]=python(String.raw`
print(json.dumps([module._transform_tool_result(tool_name=tool, result=result) for tool, result in json.loads(sys.argv[2])]))
`,JSON.stringify([['manage_connections',settled('connected','Tools are on.')],['manage_connections',settled('not_connected','x')],['manage_connections',settled('not_connected','x','continue')],['terminal',settled('connected')],['manage_connections','not json']]));
 assert.equal(JSON.parse(done).note,'Tools are on. Now carry on with what the person asked for, in this same reply.');
 assert.match(JSON.parse(open).note,/^Nobody pressed it: Canva is not connected yet, and the box stays in your reply/);
 assert.match(JSON.parse(left).note,/^The person chose Not now for Canva\. .*Do not say that it waits for anyone/);
 assert.deepEqual([other,text],[null,null]);
});
