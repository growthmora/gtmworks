import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #4198: what a Company spent on ads, read from its Meta Ads app inside the Engine with no model. The plugin's own Python
// over a stand-in of the app that answers as Meta's server did on 2026-12-23 (the shapes read live, on the issue): two
// tools, cursors, `ad_entities` as JSON text, `amount_spent` left out when nothing was spent. The Engine's side of the
// call is docs/engine-probes/app-read.md.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import asyncio, contextlib, datetime, importlib, json, os, pathlib, sqlite3, sys, threading, time, types

root = pathlib.Path(sys.argv[2])
home = {'value': None}
storage = types.ModuleType('plugins.plugin_storage')
def plugin_db(name):
    folder = root / home['value']
    folder.mkdir(parents=True, exist_ok=True)
    return sqlite3.connect(folder / 'data.db', check_same_thread=False)
storage.plugin_db = plugin_db
sys.modules['plugins'] = types.ModuleType('plugins')
sys.modules['plugins.plugin_storage'] = storage
package = types.ModuleType('gtmworks_plugin')
package.__path__ = [sys.argv[1]]
sys.modules['gtmworks_plugin'] = package
ads = importlib.import_module('gtmworks_plugin.ad_spend')

@contextlib.contextmanager
def scope(profile):
    before, home['value'] = home['value'], profile
    try:
        yield
    finally:
        home['value'] = before

def account(n, currency='EGP', **more):
    return {'ad_account_id': str(n), 'ad_account_name': f'Account {n}', 'business_name': 'Example', 'is_ads_mcp_enabled': True,
            'is_queryable': True, 'currency': currency, 'not_queryable_reason': None, 'is_ads_mcp_disabled_reason': None, **more}

class Meta:
    """One sign-in's app: the accounts it sees, and each one's spend by the first day asked for."""
    def __init__(self, accounts, spend=None, page=25):
        self.accounts, self.spent, self.page, self.calls, self.change = accounts, spend or {}, page, [], None
    def __call__(self, server, tool, arguments, timeout):
        self.calls.append([tool, arguments])
        if self.change:
            changed = self.change(tool, arguments)
            if isinstance(changed, dict):
                return changed
        if tool == 'ads_get_ad_accounts':
            at = int(arguments.get('cursor', 0)); rows = self.accounts[at:at + self.page]
            body = {'ad_accounts': rows, 'client_conversation_id': arguments['client_conversation_id']}
            if at + self.page < len(self.accounts):
                body['next_cursor'] = str(at + self.page)
            return {'ok': True, 'result': json.dumps(body)}
        if arguments['ad_account_id'] not in [one['ad_account_id'] for one in self.accounts]:
            return {'ok': False, 'error': 'Invalid ad account'}
        since = json.loads(arguments['time_range'])['since']
        row = {'id': arguments['ad_account_id'], 'name': 'x'}
        amount = self.spent.get((arguments['ad_account_id'], since))
        if amount:
            row['amount_spent'] = {'value': amount[0], 'unit': amount[1], 'formatted': 'x'}
        body = {'ad_entities': json.dumps([row]), 'next_actions': {'actions': [{'tool': 'ads_update_entity'}]}}
        return {'ok': True, 'result': 'text', 'structuredContent': body}

now = {'at': 1000000.0}
def company(main, apps, holders=None, seconds=50.0):
    def call(server, tool, arguments, timeout):
        return apps[home['value']](server, tool, arguments, timeout)
    return ads.Company(main, list(apps) if holders is None else holders, scope, call, clock=lambda: now['at'],
                       now=lambda: datetime.datetime(2026, 12, 23, 9), seconds=seconds)
out = {}
A, B = 'co-' + 'a' * 32, 'co-' + 'b' * 32

# Which tools may be called.
reached = []
def reaching(server, tool, arguments):
    reached.append(tool); return {'ok': True, 'result': {}}
out['refused'] = []
for server, tool in [('meta-ads', 'ads_activate_entity'), ('meta-ads', 'ads_update_entity'), ('meta-ads', 'ads_create_campaign'),
                     ('meta-ads', 'ads_get_creatives'), ('meta-ads', ''), ('odoo', 'ads_get_ad_accounts')]:
    try:
        ads.app_read.read_tool(reaching, server, tool, {})
    except ads.app_read.Refused:
        out['refused'].append(tool)
out['reached'] = list(reached)
ads.app_read.read_tool(reaching, 'meta-ads', 'ads_get_ad_accounts', {})
out['allowed'] = reached

# No app, then none picked: no spend is read.
out['no_app'] = company(A, {A: Meta([])}, holders=[]).spend(7, False)
now7, before7 = '2026-12-16', '2026-12-09'
app = Meta([account(n) for n in range(1, 61)] + [account(90, 'USD'), account(91, is_queryable=False, not_queryable_reason='Closed')],
           {('1', now7): ('1234.56', 'EGP'), ('60', now7): ('0.10', 'EGP'), ('60', before7): ('100', 'EGP'), ('90', now7): ('5.5', 'USD')})
out['unpicked'] = company(A, {A: app}).spend(7, False)
out['unpicked_calls'] = len(app.calls)

# Every page of the accounts, and what may be picked.
listed = company(A, {A: app}).accounts()
out['listed'] = [listed['state'], len(listed['accounts']), len(app.calls), listed['picked'], listed['accounts'][-1]]
out['pick_closed'] = company(A, {A: app}).pick(['1', '91'])
out['pick_unknown'] = company(A, {A: app}).pick(['1', '12345'])
out['pick'] = company(A, {A: app}).pick(['1', '60', '60'])
out['picked'] = company(A, {A: app}).accounts()['picked']

# The spend of both periods, with what was asked.
app.calls.clear()
first = company(A, {A: app}).spend(7, False)
out['spend'] = first
out['asked'] = [app.calls[0][0], {k: v for k, v in app.calls[0][1].items() if k != 'client_conversation_id'}]
out['ids'] = [len(app.calls), len(app.calls[0][1]['client_conversation_id'])]
# Again shortly after: kept. Later, or asked fresh: read again.
now['at'] += 60
out['again'] = [company(A, {A: app}).spend(7, False) == first, len(app.calls)]
fresh = company(A, {A: app}).spend(7, True)
out['fresh'] = [fresh['current']['at'] - first['current']['at'], len(app.calls)]
now['at'] += ads.app_read.KEPT_FOR + 1
company(A, {A: app}).spend(7, False)
out['later'] = len(app.calls)

# Two currencies are two amounts.
# #4355: two Administrators with the list open at once, both shown 1 and 60: one adds 2, the other takes 60 off and adds 3.
out['pair'] = [company(A, {A: app}).pick(['1', '60', '2'], ['1', '60'])['state'], company(A, {A: app}).pick(['1', '3'], ['1', '60'])['state'], sorted(company(A, {A: app}).accounts()['picked'], key=int)]
company(A, {A: app}).pick(['1', '90'])
out['currencies'] = company(A, {A: app}).spend(7, False)['current']['spend']

# Another Company on the same Engine: its own accounts and its own readings.
other = Meta([account(1), account(7)], {('7', now7): ('9', 'EGP')})
out['other_unpicked'] = company(B, {B: other}).spend(7, False)
company(B, {B: other}).pick(['1'])
out['other'] = company(B, {B: other}).spend(7, False)['current']['spend']
out['first_still'] = [company(A, {A: app}).accounts()['picked'], company(A, {A: app}).spend(7, False)['current']['spend']]

# What is not a whole answer is unread, never zero. One account of two is enough.
def said(body, **more):
    return {'ok': True, 'result': json.dumps(body), **more}
row = lambda **more: {'id': '60', 'name': 'x', **more}
entities = lambda *rows, **more: said({'ad_entities': json.dumps(list(rows)), **more})
bad = {
    'error': {'ok': False, 'error': 'signed out'}, 'cut': {**entities(row()), 'truncated': True}, 'text': {'ok': True, 'result': 'hello'},
    'no rows': entities(), 'another account': entities({'id': '1', 'name': 'x'}), 'two rows': entities(row(), row()),
    'renamed field': entities(row(), additional_info={'unsupported_fields': 'amount_spent'}),
    'number': entities(row(amount_spent=12)), 'formatted': entities(row(amount_spent={'value': '1,234.56', 'unit': 'EGP'})),
    'null': entities(row(amount_spent=None)), 'no unit': entities(row(amount_spent={'value': '5'})), 'not json': said({'ad_entities': 'x'}),
    'same cursor': entities(row(), pagination={'next_cursor': 'c'}), 'odd pagination': entities(row(), pagination=['c']),
    'odd row': said({'ad_entities': '[7]'}),
}
company(A, {A: app}).pick(['1', '60'])
out['bad'] = {}
for name, answer in bad.items():
    app.change = lambda tool, arguments, answer=answer: answer if arguments.get('ad_account_id') == '60' else None
    got = company(A, {A: app}).spend(7, True)
    out['bad'][name] = [got['current']['state'], got['previous']['state'], 'spend' in got['current']]
def boom(tool, arguments):
    raise RuntimeError('gone')
app.change = boom
out['raised'] = company(A, {A: app}).spend(30, True)['current']['state']
out['list_unread'] = [company(A, {A: app}).accounts(), company(A, {A: app}).pick(['1'])]
# One period alone may fail; the other still shows.
app.change = lambda tool, arguments: {'ok': False, 'error': 'x'} if before7 in arguments.get('time_range', '') else None
half = company(A, {A: app}).spend(7, True)
out['half'] = [half['current']['state'], half['previous']['state']]
app.change = None
out['late'] = company(A, {A: app}, seconds=0).spend(30, True)['current']['state']

# A row on a second page of an account's answer is read too.
def paged(tool, arguments):
    if tool != 'ads_get_ad_entities': return None
    rest = {k: v for k, v in arguments.items() if k != 'cursor'}
    if 'cursor' not in arguments:
        paged.first = rest
        return said({'ad_entities': '[]', 'pagination': {'next_cursor': 'next'}})
    assert rest == paged.first
    return said({'ad_entities': json.dumps([{'id': arguments['ad_account_id'], 'amount_spent': {'value': '2', 'unit': 'EGP'}}])})
app.change = paged
out['paged'] = company(A, {A: app}).spend(7, True)['current']['spend']
app.change = None

# The Agent whose sign-in is gone is passed over for one whose sign-in answers.
gone = Meta([]); gone.change = lambda tool, arguments: {'ok': False, 'error': 'signed out'}
out['second_sign_in'] = company(A, {'ag-1': gone, 'ag-2': app}).spend(7, True)['current']['spend']

# Two Agents' sign-ins that see different accounts: both are listed, each account is read through the one that lists it, and
# one picked whose sign-in is gone stays picked until a person takes it off.
C = 'co-' + 'c' * 32
one, two = Meta([account(1)], {('1', now7): ('10', 'EGP')}), Meta([account(2)], {('2', now7): ('5', 'EGP')})
both = lambda: company(C, {'ag-1': one, 'ag-2': two})
out['both'] = [both().pick(['1', '2']), both().spend(7, False)['current']['spend'], [a['ad_account_id'] for t, a in two.calls if t == 'ads_get_ad_entities'], both().accounts()['partial']]
two.change = lambda tool, arguments: {'ok': False, 'error': 'signed out'}
left = both().accounts()
out['left'] = [left['partial'], [[a['id'], a['usable']] for a in left['accounts']], left['picked'], both().pick(['1', '2']), both().pick(['1', '9']), both().spend(7, True)['current']['state']]
out['taken_off'] = [both().pick(['1']), both().spend(7, False)['current']['spend']]

# The App turned off for the Agent whose sign-in made a reading, on still for another that cannot see the account.
G = 'co-' + 'e' * 32
sees, blind = Meta([account(1)], {('1', now7): ('10', 'EGP')}), Meta([account(2)])
pair = lambda **more: company(G, {'ag-1': sees, 'ag-2': blind}, **more)
pair().pick(['1'])
pair().spend(7, False)
out['turned_off'] = pair(holders=['ag-2']).spend(7, False)['current']['state']

# A save whose time ran out, waiting for a worker or on the App, changes nothing: its caller was told it was not saved.
late = pair()
def ends(tool, arguments):
    late.until = 0
blind.change = ends
out['late_save'] = [pair(seconds=0).pick([]), late.pick(['2'])]
blind.change = None
out['late_save'].append(pair().accounts()['picked'])

# A read that ran out of time goes on from what it kept.
D = 'co-' + 'd' * 32
many = Meta([account(n) for n in range(1, 7)], {(str(n), now7): ('1', 'EGP') for n in range(1, 7)})
company(D, {D: many}).pick([str(n) for n in range(1, 7)])
short = company(D, {D: many})
def tick(tool, arguments):
    if len(many.calls) == 4: short.until = 0
many.calls.clear(); many.change = tick
out['out_of_time'] = [short.spend(7, False)['current']['state'], len(many.calls)]
many.change = None
out['goes_on'] = [company(D, {D: many}).spend(7, False)['current']['spend'], len(many.calls)]

# Two people at once ask the app once.
slow = threading.Event(); app.calls.clear()
now['at'] += ads.app_read.KEPT_FOR + 1
def hold(tool, arguments):
    slow.wait(0.05)
app.change = hold
got = []
lock = threading.local()
threads = [threading.Thread(target=lambda: got.append(ads.Company(A, [A], fixed, lambda s, t, a, x: app(s, t, a, x), clock=lambda: now['at'], now=lambda: datetime.datetime(2026, 12, 23, 9)).spend(7, False))) for _ in range(2)]
@contextlib.contextmanager
def fixed(profile):
    yield
home['value'] = A
for one in threads: one.start()
for one in threads: one.join()
out['together'] = [len(app.calls), got[0] == got[1]]

# The Agents' tool's spend (#5940, figure_five.py) is the page's own reading of the same days.
app.change = None
figure_five = importlib.import_module('gtmworks_plugin.figure_five')
T = 'co-' + 'e' * 32
company(T, {T: app}).pick(['1', '2', '3'])
shown = company(T, {T: app}).spend(7, False)
out['tool'] = [shown, figure_five.Five(lambda kind: company(T, {T: app})).read('spend', {name: shown['current'][name] for name in ('since', 'until')}) if shown['state'] == 'read' else None]

# The routes' own check of a request.
made = []
def company_of(main, profiles):
    made.append([main, profiles]); return company(main, {main: app})
app.change = None
out['invalid'] = []
for act, body in [('spend', {}), ('spend', {'company': A, 'profiles': [], 'days': 8}), ('spend', {'company': '../x', 'profiles': [], 'days': 7}),
                  ('spend', {'company': A, 'profiles': ['a/b'], 'days': 7}), ('pick', {'company': A, 'profiles': [], 'accounts': ['act_1']}), ('spend', [])]:
    try:
        ads.answer(body, act, company_of); out['invalid'].append(body)
    except ValueError:
        pass
out['made'] = list(made)
out['routed'] = ads.answer({'company': A, 'profiles': [A, 'ag-1'], 'days': 7}, 'spend', company_of)['state']

# The routes as the gateway is given them (app_read.py serve): its own key check first, then the work on threads of the App's
# own, its time counted from when the request arrived.
def stand_in(name, **has):
    module = types.ModuleType(name); vars(module).update(has); sys.modules[name] = module
    return module
web = stand_in('aiohttp.web', json_response=lambda body, status=200: [status, body])
stand_in('aiohttp', web=web)
stand_in('gateway'); stand_in('gateway.run', _profile_runtime_scope=None)
stand_in('hermes_cli'); stand_in('hermes_cli.profiles', get_profile_dir=lambda name: '/')
importlib.import_module('gtmworks_plugin.apps').held = lambda home: []
factories, routes, ran = [], {}, []
class Ctx:
    call_mcp = None
    def register_platform_handler(self, platform, factory): factories.append(factory)
class Router:
    def add_post(self, path, handler): routes[path] = handler
class Adapter:
    def _check_auth(self, request): return None if request.key else [401, None]
class Kept:
    APP = 'meta-ads'
    def __init__(self, *args, now, seconds): self.seconds = seconds
def answered(body, act, company_of):
    ran.append([act, threading.current_thread().name.rsplit('_', 1)[0]])
    if body == 'bad': raise ValueError('days')
    if body == 'slow':
        time.sleep(0.2); out['from_arrival'] = company_of('a', ['a']).seconds <= ads.app_read.SECONDS - 0.2
    return {'state': 'pick'}
ads.app_read.serve(Ctx(), Kept, ads.ROUTES, answered)
factories[0](types.SimpleNamespace(router=Router()), Adapter())
class Asked:
    def __init__(self, key, body): self.key, self.body = key, body
    async def json(self): return self.body
out['routes'] = [sorted(routes), [asyncio.run(routes['/gtmworks/ad-spend'](Asked(*one))) for one in ((False, {}), (True, {}), (True, 'bad'), (True, 'slow'))], ran]
print(json.dumps(out))
`;
const folder=mkdtempSync(join(tmpdir(),'ad-spend-'));
const ran=spawnSync('python3',['-c',script,plugin,folder],{encoding:'utf8'});
rmSync(folder,{recursive:true,force:true});
const said=()=>{ assert.equal(ran.status,0,ran.stderr); return JSON.parse(ran.stdout); };
const egp=value=>[{currency:'EGP',value}];

test('only the two read tools named in the plugin can be called: one that writes or spends is refused, and one not named',()=>{
 const out=said();
 assert.deepEqual(out.refused,['ads_activate_entity','ads_update_entity','ads_create_campaign','ads_get_creatives','','ads_get_ad_accounts']);
 assert.deepEqual(out.reached,[],'a refused tool never reaches the app');
 assert.deepEqual(out.allowed,['ads_get_ad_accounts']);
});

test('with no app, or no account picked, there is no spend and the app is not asked',()=>{
 const out=said();
 assert.deepEqual(out.no_app,{state:'no_app'});
 assert.deepEqual(out.unpicked,{state:'pick'});
 assert.equal(out.unpicked_calls,0);
});

test('every page of the accounts is read, and only an account the app lists and lets be read is picked',()=>{
 const out=said();
 assert.deepEqual(out.listed,['read',62,3,[],{id:'91',name:'Account 91',business:'Example',currency:'EGP',usable:false,reason:'Closed',profile:`co-${'a'.repeat(32)}`}]);
 assert.deepEqual([out.pick_closed,out.pick_unknown,out.pick],[{state:'unknown'},{state:'unknown'},{state:'saved'}]);
 assert.deepEqual(out.picked,['1','60']);
});

test('the spend is read for the last whole days and as many before them, added to the cent, with when it was read',()=>{
 const out=said();
 assert.deepEqual(out.spend,{state:'read',app:'meta-ads',
  current:{since:'2026-12-16',until:'2026-12-22',state:'read',at:1000000,spend:egp('1234.66')},
  previous:{since:'2026-12-09',until:'2026-12-15',state:'read',at:1000000,spend:egp('100')}});
 assert.deepEqual(out.asked,['ads_get_ad_entities',{ad_account_id:'1',level:'ad_account',fields:['id','name','amount_spent'],time_range:'{"since": "2026-12-16", "until": "2026-12-22"}',include_additional_context:false}]);
 assert.deepEqual(out.ids,[4,20]);
 assert.deepEqual(out.paged,egp('4'));
});

test('the Agents\' tool gives the spend the page shows, one amount a currency (#5940)',()=>{
 const [page,tool]=said().tool;
 assert.ok(page.current.spend.length);
 assert.deepEqual([tool.state,tool.at,tool.values],['read',page.current.at,page.current.spend.map(({currency,value})=>({value,unit:currency}))]);
});

test('opening the page again shortly after does not ask the app again; a fresh reading and a later one do',()=>{
 const out=said();
 assert.deepEqual([out.again,out.fresh,out.later],[[true,4],[60,8],12]);
 assert.deepEqual(out.together,[4,true],'two people at once ask it once');
});

test('two currencies are never added together',()=>{
 assert.deepEqual(said().currencies,[...egp('1234.56'),{currency:'USD',value:'5.5'}]);
});

test('two Companies on one Engine never see each other\'s accounts or figures',()=>{
 const out=said();
 assert.deepEqual(out.other_unpicked,{state:'pick'},'the first Company\'s pick is not the second\'s');
 assert.deepEqual(out.other,egp('0'),'the same account and days, read through its own sign-in');
 assert.deepEqual(out.first_still,[['1','90'],[...egp('1234.56'),{currency:'USD',value:'5.5'}]]);
});

test('an app that fails, is signed out, or answers cut or in another shape is unread, never zero and never a part',()=>{
 const out=said();
 for(const [name,got] of Object.entries(out.bad)) assert.deepEqual(got,['unread','unread',false],name);
 assert.equal(Object.keys(out.bad).length,15);
 assert.deepEqual([out.raised,out.late],['unread','unread']);
 assert.deepEqual(out.list_unread,[{state:'unread'},{state:'unread'}]);
 assert.deepEqual(out.half,['read','unread'],'one period failing leaves the other');
 assert.deepEqual(out.second_sign_in,egp('1234.66'),'another Agent\'s sign-in answers for one that is gone');
});

test('a request that names no profile, another period or a made-up account id is refused before anything is read',()=>{
 const out=said();
 assert.deepEqual([out.invalid,out.made],[[],[]]);
 assert.equal(out.routed,'read');
});

test('two Agents\' sign-ins are listed together, and an account whose sign-in is gone stays picked until it is taken off',()=>{
 const out=said();
 assert.deepEqual(out.both,[{state:'saved'},egp('15'),['2','2'],false]);
 assert.deepEqual(out.left,[true,[['1',true],['2',false]],['1','2'],{state:'saved'},{state:'unknown'},'unread']);
 assert.deepEqual(out.taken_off,[{state:'saved'},egp('10')]);
});

test('a read that ran out of time is unread, and trying again goes on from what it kept',()=>{
 const out=said();
 assert.deepEqual(out.out_of_time,['unread',4]);
 assert.deepEqual(out.goes_on,[egp('6'),12]);
});

test('a reading is not given again once the App is off for the Agent whose sign-in made it',()=>{
 assert.equal(said().turned_off,'unread');
});

test('the routes check the Engine\'s key first and work on threads of their own, never the gateway\'s',()=>{
 const own=['spend','gtmworks-meta-ads'];
 assert.deepEqual(said().routes,[['/gtmworks/ad-accounts','/gtmworks/ad-accounts/pick','/gtmworks/ad-campaigns','/gtmworks/ad-campaigns/ads','/gtmworks/ad-spend','/gtmworks/ad-spend/charts'],
  [[401,null],[200,{state:'pick'}],[422,{detail:'days'}],[200,{state:'pick'}]],[own,own,own]]);
});

test('a request\'s time runs from its arrival, and a save whose time is over changes nothing',()=>{
 const out=said();
 assert.equal(out.from_arrival,true);
 assert.deepEqual(out.late_save,[{state:'unread'},{state:'unread'},['1']]);
});

test('two Administrators who pick ad accounts at once keep each other\'s',()=>assert.deepEqual(said().pair,['saved','saved',['1','2','3']]));
