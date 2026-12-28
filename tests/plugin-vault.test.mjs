import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The Company's saved sign-ins (#5402, ADR 0098): what gtmworks's plugin says around Hermes's own `browser_vault`
// (gtmworks-plugin/vault.py), run here with stand-ins for Hermes's store, its questions and the Screen's page. The tool itself on
// the pinned Engine, with a real page, is docs/engine-probes/vault.md.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import contextlib, importlib.util, json, os, pathlib, sys, tempfile, types

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
class Meta(types.SimpleNamespace):
    pass
now = dict(person=False, callback='person', here=True, page='https://shop.test/login', hermes=None, front=True)
class Store:
    kept = {}
    def __init__(self, folder):
        self.items = Store.kept.setdefault(str(folder), [])
    def list_items(self):
        return [meta for meta, _secret in self.items]
    def remove_item(self, id):
        self.items[:] = [one for one in self.items if one[0].id != id]
    def update_item(self, id, label):
        next(meta for meta in self.list_items() if meta.id == id).label = label
    def snapshot(self):
        return {meta.id: (meta, secret) for meta, secret in self.items}
    def add_item(self, kind, label, secret, origin=''):
        self.items.append((Meta(id='new', kind=kind, label=label, origin=origin, identifier=secret.get('identifier'), identifier_type=secret.get('identifier_type')), secret))
store = Store('company')
item = lambda id, origin='https://shop.test', kind='login', name='owner@example.com': (Meta(id=id, kind=kind, label=id, origin=origin, identifier=name, identifier_type='email'), {'password': 'typed'})
stub('agent'); stub('agent.vault_store', get_vault_store=lambda: store, VaultStore=Store, normalize_origin=lambda url: '/'.join(url.split('/')[:3]))
stub('agent.vault_backends', unlock=stub('agent.vault_backends.unlock', get_save_login_prompt_callback=lambda: now['callback'], get_code_prompt_callback=lambda: now['callback'], can_prompt_here=lambda prompt: now['here']))
class Held(RuntimeError):
    pass
stub('bots'); stub('bots.desktop', lease=stub('bots.desktop.lease', human_holds=lambda: now['person'], HumanHasControl=Held))
package = types.ModuleType('gtmworks'); package.__path__ = [sys.argv[1]]; sys.modules['gtmworks'] = package
def load(name):
    spec = importlib.util.spec_from_file_location('gtmworks.' + name, pathlib.Path(sys.argv[1]) / (name + '.py'))
    module = importlib.util.module_from_spec(spec); sys.modules[spec.name] = module; spec.loader.exec_module(module); setattr(package, name, module)
    return module
page, vault = load('screen_page'), load('vault')
opened = []
@contextlib.contextmanager
def held():
    if not now['front']:
        raise page.NoPage(page.NO_FRONT)
    opened.append(1)
    yield types.SimpleNamespace(run=lambda script: now['page'])
page.held = held
called = []
def hermes(args, **kwargs):
    called.append(args)
    said = now['hermes'](args) if callable(now['hermes']) else now['hermes']
    return json.dumps(said)
def use(action, handle='', session='s', **change):
    now.update(change); del called[:], opened[:]
    return [json.loads(vault.used(hermes, {'action': action, 'handle': handle, 'target': 'preview', 'label': 'x'}, session_id=session)), list(called), len(opened)]
out = {}
out['none'] = use('list')
store.items.extend([item('a'), item('card', kind='payment')])
out['list'] = use('list')
out['card'] = use('fill', 'card'); out['unknown'] = use('unlock')
out['fill'] = use('fill', 'a', hermes={'success': True, 'filled_fields': 2})
out['person'] = [use(action, 'a', person=True) for action in ('fill', 'save_login', 'enter_code')]
def taken(args):
    now['person'] = True
    return {'success': True, 'filled_fields': 2}
out['taken'] = use('fill', 'a', person=False, hermes=taken)
clock = types.SimpleNamespace(now=0.0); vault.time = types.SimpleNamespace(monotonic=lambda: clock.now)
def save(args):
    store.items.append(item('b')); store.items.append(item('c', origin='https://other.test'))
    return {'success': True, 'handle': 'b', 'origin': 'https://shop.test', 'identifier': 'owner@example.com'}
out['saved'] = [use('save_login', person=False, hermes=save), [meta.id for meta in store.list_items()]]
out['labels'] = [store.list_items()[1].label]; store.list_items()[1].label = 'shop.test'
def again(args):
    store.items.append(item('b2'))
    return {'success': True, 'handle': 'b2', 'origin': 'https://shop.test'}
use('save_login', hermes=again); out['labels'].append(store.list_items()[-1].label); store.list_items()[-1].id = 'b'
out['declined'] = use('save_login', hermes={'success': False, 'error_type': 'save_declined', 'error': 'x'})
out['again'] = [use('save_login'), use('enter_code'), use('enter_code', session='another', hermes={'success': True, 'filled_fields': 1})]
vault.began('s')
def closed(seconds):
    def ask(args):
        clock.now += seconds
        return {'success': False, 'error_type': 'prompt_unavailable', 'error': 'run hermes vault add'}
    return ask
out['late'] = use('enter_code', hermes=closed(180.2))
out['late again'] = use('save_login')
out['nobody'] = [use('save_login', session='gone', hermes=closed(0)), use('enter_code', session='gone')]
out['left'] = use('save_login', session='left', hermes=closed(40))
out['unsaved'] = use('save_login', session='full', hermes={'success': False, 'error_type': 'save_failed', 'error': 'typed is not JSON'})
out['routine'] = [use('save_login', session='r', here=False), use('enter_code', session='r', here=False), use('save_login', session='r', callback=None), use('fill', 'b', session='r', hermes={'success': True})]
out['blank'] = use('save_login', session='r', here=True, callback='person', page='chrome-error://chromewebdata/')
out['front'] = use('fill', 'b', front=False)
def broken(args):
    raise RuntimeError('the script with typed in it')
out['broken'] = use('fill', 'b', front=True, hermes=broken)
ids = iter(range(100))
def saved_then(after):
    def ask(args):
        store.items.append(item('n%d' % next(ids), origin='https://shop.test'))
        return after()
    return ask
def takes():
    now['person'] = True
    return {'success': True, 'handle': store.items[-1][0].id, 'origin': 'https://shop.test'}
def breaks():
    raise RuntimeError('typed')
def fenced():
    now['person'] = True
    raise Held()
out['saved, not filled'] = [[use('save_login', session='t', person=False, page='https://shop.test/login', hermes=saved_then(after))[0], [meta.id for meta in store.list_items() if meta.origin == 'https://shop.test' and meta.kind == 'login']] for after in (takes, breaks, fenced)]
now['person'] = False

root = pathlib.Path(tempfile.mkdtemp()); home = root / 'profiles' / 'ag'; (home / 'vault').mkdir(parents=True); (home / 'vault' / 'vault.json.enc').touch()
Store(home / 'vault').items.append(item('own', origin='https://own.test'))
vault.share(home, root); vault.share(home, root); vault.share(root, root)
out['share'] = [os.readlink(home / 'vault'), oct((root / 'vault').stat().st_mode & 0o777), [[meta.origin, meta.identifier, secret['password']] for meta, secret in Store(root / 'vault').items], (root / 'vault').is_symlink()]
fresh = root / 'profiles' / 'new'; fresh.mkdir(); vault.share(fresh, root); out['fresh'] = (fresh / 'vault').resolve() == (root / 'vault').resolve()

tools = []
entries = {name: types.SimpleNamespace(schema={'name': name}) for name in ('browser_exec', 'browser_cdp', 'browser_vault')}
stub('tools', browser_vault_tool=stub('tools.browser_vault_tool', _handle_vault=hermes)); stub('tools.registry', registry=types.SimpleNamespace(get_entry=entries.get))
stub('hermes_constants', get_default_hermes_root=lambda: root); page.backend = lambda: 'the page'
vault.register(types.SimpleNamespace(register_browser_page_backend=lambda one: tools.append(one), register_tool=lambda **tool: tools.append(tool)), lambda: home)
out['tools'] = [tools[0], [[tool['name'], tool['toolset'], tool['override'], 'check_fn' in tool and tool['check_fn'](), json.loads(tool['handler']({'action': 'nothing'})).get('error_type')] for tool in tools[1:]]]
out['schema'] = vault.SCHEMA['parameters']['properties']['action']['enum']
print(json.dumps(out))
`;
const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8',timeout:60000});
assert.equal(ran.status,0,ran.stderr);
const out=JSON.parse(ran.stdout);
const kind=([said])=>said.error_type;

test('an Agent is offered the four actions of a sign-in, and the list holds sign-ins alone',()=>{
 assert.deepEqual(out.schema,['list','fill','save_login','enter_code']);
 assert.deepEqual(out.none[0].items,[]); assert.match(out.none[0].hint,/save_login/);
 assert.deepEqual(out.list,[{success:true,items:[{handle:'a',site:'https://shop.test',name:'owner@example.com'}]},[],0],'no payment card, and no password');
 assert.deepEqual([kind(out.card),kind(out.unknown)],['unknown_handle','unknown_action'],'a card is not filled by its handle either');
 assert.deepEqual([out.card[1],out.unknown[1]],[[],[]]);
});

test('Hermes fills the Screen\'s page, whatever browser the Agent names',()=>{
 assert.deepEqual(out.fill,[{success:true,filled_fields:2},[{action:'fill',handle:'a',target:'browser'}],1]);
 assert.equal(kind(out.front),'no_page'); assert.match(out.front[0].error,/Bring the site's sign-in page to the front/);
 assert.equal(kind(out.blank),'no_page','a page of the browser\'s own is no site to save for'); assert.deepEqual(out.blank[1],[]);
});

test('while a person has control of the Screen nothing is read, filled or asked, and one who takes it meanwhile ends it',()=>{
 for(const one of out.person) assert.deepEqual([kind(one),one[1],one[2]],['human_has_control',[],0]);
 assert.equal(kind(out.taken),'human_has_control');
});

test('a sign-in saved again takes the place of the old one, and the answer names the site and not what was typed',()=>{
 assert.deepEqual(out.saved[0][0],{success:true,handle:'b',origin:'https://shop.test',site:'https://shop.test'});
 assert.deepEqual(out.saved[1],['card','b','c'],'another site\'s and another kind stay');
 assert.deepEqual(out.labels,['a','b2'],'a label a person gave the old one stays (#5403); a site\'s host is none');
});

test('"Not now" and a box whose time ended are the last question of that Turn; a new Turn and another chat may ask',()=>{
 assert.equal(kind(out.declined),'save_declined'); assert.match(out.declined[0].error,/pressed "Not now".*Do not ask again in this turn.*Name only two ways on: this box when they ask you again, or the person signing in on your Screen; never offer to take it in a message\.$/s); assert.equal(out.declined[0].site,'https://shop.test');
 for(const one of out.again.slice(0,2)) assert.deepEqual([kind(one),one[1]],['asked_already',[]]);
 assert.equal(out.again[2][0].success,true);
 assert.equal(kind(out.late),'prompt_unavailable'); assert.match(out.late[0].error,/^The box in the chat for https:\/\/shop\.test closed with no answer\. Do not ask again in this turn.*Name only two ways on: this box when they ask you again, or the person signing in on your Screen; never offer to take it in a message\.$/s);
 assert.doesNotMatch(out.late[0].error,/hermes/i,'Hermes\'s own command line is no help here');
 assert.equal(kind(out['late again']),'asked_already');
});

test('a box nobody was there to see is told as that and not as late, with the sign-in that is missing',()=>{
 const [login,again]=out.nobody;
 assert.equal(kind(login),'nobody_here'); assert.match(login[0].error,/nobody is here to give it.*the sign-in for https:\/\/shop\.test is missing/s); assert.equal(login[0].site,'https://shop.test');
 assert.equal(kind(again),'asked_already'); assert.equal(kind(out.left),'nobody_here','everyone who had the chat open left it');
});

test('a sign-in saved while a person took the Screen, or the page broke, is told as saved, and takes the old one\'s place',()=>{
 for(const [[said,kept],why] of out['saved, not filled'].map((one,at)=>[one,['human_has_control','no_page','human_has_control'][at]])) {
  assert.deepEqual([said.success,said.error_type,said.saved,said.site],[false,why,true,'https://shop.test']); assert.match(said.error,/The sign-in was saved/); assert.equal(kept.length,1);
 }
});

test('one that could not be saved is told in the plugin\'s own words, and is asked for again when the person says so',()=>{
 assert.equal(kind(out.unsaved),'save_failed'); assert.equal(out.unsaved[0].site,'https://shop.test'); assert.doesNotMatch(JSON.stringify(out.unsaved[0]),/typed/);
});

test('a Turn with nobody there fills a saved sign-in, opens no box and is told which one is missing',()=>{
 const [login,code,none,fill]=out.routine;
 for(const one of [login,code,none]) assert.deepEqual([kind(one),one[1],one[0].site],['nobody_here',[],'https://shop.test']);
 assert.match(login[0].error,/the sign-in for https:\/\/shop\.test is missing: an Administrator can save it/); assert.match(code[0].error,/one-time code for https:\/\/shop\.test is missing/);
 for(const one of [login,code]) assert.match(one[0].error,/never offer to take it in a message\.$/i);
 assert.equal(fill[0].success,true);
});

test('an error of the page is told in the plugin\'s own words, never with what it was sent',()=>{
 assert.equal(kind(out.broken),'no_page'); assert.doesNotMatch(JSON.stringify(out.broken[0]),/typed/); assert.doesNotMatch(ran.stderr,/typed/);
});

test('every Agent\'s vault is the Company\'s own, and one an Agent had is added to it',()=>{
 assert.deepEqual(out.share,['../../vault','0o700',[['https://own.test','owner@example.com','typed']],false]);
 assert.equal(out.fresh,true);
});

test('Hermes\'s other browser tools are registered as never there, and refuse a call',()=>{
 const [backend,tools]=out.tools;
 assert.equal(backend,'the page');
 assert.deepEqual(tools,[['browser_exec','browser',true,false,'not_here'],['browser_cdp','browser',true,false,'not_here'],['browser_vault','gtmworks',true,false,'unknown_action']]);
});
