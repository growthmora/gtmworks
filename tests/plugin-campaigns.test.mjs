import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #4200: a Company's campaigns, each with its spend from the Meta Ads app and its leads and sales from the Odoo app, and a
// campaign's ads, read inside the Engine with no model. The plugin's own Python over a stand-in of each app: Meta's leaves an
// archived campaign or ad out unless its status is asked for, and says nothing of it (read live, on the issue); Odoo's
// groups answer in the shapes mcp-server-odoo 0.9.0 gave over Odoo 19 (docs/engine-probes/app-read/odoo/run.sh).
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import contextlib, datetime, importlib, json, pathlib, sqlite3, sys, types
from decimal import Decimal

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
ads, sales = (importlib.import_module(f'gtmworks_plugin.{name}') for name in ('ad_spend', 'sales'))

@contextlib.contextmanager
def scope(profile):
    before, home['value'] = home['value'], profile
    try:
        yield
    finally:
        home['value'] = before

now = {'at': 1000000.0}
def company(kind, app, main='co-a', profiles=None, seconds=50.0):
    return kind.Company(main, profiles or [main], scope, lambda server, tool, arguments, timeout: app(tool, arguments),
                        clock=lambda: now['at'], now=lambda: datetime.datetime(2026, 12, 23, 9, tzinfo=datetime.timezone.utc), seconds=seconds)
def said(body):
    return {'ok': True, 'result': json.dumps(body), 'structuredContent': body}

class Meta:
    """Campaigns {id: (account, name, status)} and ads {id: (campaign, name, status, spent)}; 'lost' is what an account spent on
    what is listed nowhere. An archived row is listed only when its status is asked for. Three rows a page."""
    currency = {'1': 'EGP', '2': 'EGP', '3': 'USD'}
    def __init__(self, campaigns, ads, lost=()):
        self.campaigns, self.ads, self.lost, self.calls, self.change = campaigns, ads, dict(lost), [], None
    def amount(self, account, rows):
        value = sum((Decimal(row[3]) for row in rows), Decimal(0))
        return {'amount_spent': {'value': str(value), 'unit': self.currency[account], 'formatted': 'x'}} if value else {}
    def __call__(self, tool, asked):
        self.calls.append([tool, asked])
        changed = self.change and self.change(tool, asked)
        if changed:
            return changed
        if tool == 'ads_get_ad_accounts':
            return said({'ad_accounts': [{'ad_account_id': one, 'ad_account_name': one, 'currency': unit, 'is_ads_mcp_enabled': True, 'is_queryable': True} for one, unit in self.currency.items()]})
        account, level = asked['ad_account_id'], asked['level']
        assert json.loads(asked['time_range']) == {'since': '2026-12-16', 'until': '2026-12-22'} or level == 'ad_account'
        own = {key: row for key, row in self.campaigns.items() if row[0] == account}
        if level == 'ad_account':
            assert 'filtering' not in asked and 'limit' not in asked
            rows = [row for row in self.ads.values() if row[0] in own] + [('', '', '', self.lost.get(account, '0'))]
            return said({'ad_entities': json.dumps([{'id': account, 'name': 'x', **self.amount(account, rows)}])})
        filters = {one['field']: one['value'] for one in asked.get('filtering', []) if one['operator'] == 'IN'}
        shown = lambda status: status in filters.get('effective_status', ['ACTIVE', 'PAUSED'])
        if level == 'campaign':
            rows = [{'id': key, 'name': name, **self.amount(account, [row for row in self.ads.values() if row[0] == key])} for key, (_, name, status) in own.items() if shown(status)]
        else:
            rows = [{'id': key, 'name': row[1], **self.amount(account, [row])} for key, row in self.ads.items() if row[0] in own and row[0] in filters.get('campaign.id', own) and shown(row[2])]
        at = int(asked.get('cursor', 0))
        return said({'ad_entities': json.dumps(rows[at:at + 3]), 'next_actions': {'actions': [{'tool': 'ads_update_entity'}]}, **({'pagination': {'next_cursor': str(at + 3)}} if at + 3 < len(rows) else {})})

class Odoo:
    """Orders and leads as (campaign, currency, amount) rows, a campaign being [id, name] or False. Two groups a page."""
    def __init__(self, orders, leads, known):
        self.rows, self.known, self.calls, self.change = {'sale.order': orders, 'crm.lead': leads}, known, [], None
    def __call__(self, tool, asked):
        self.calls.append([tool, asked])
        changed = self.change and self.change(tool, asked)
        if changed:
            return changed
        groups = {}
        if asked['model'] == 'utm.campaign':
            assert asked['groupby'] == ['title'] and asked['context'] == {'active_test': False}
            groups = [{'title': name, '__count': 1} for name in self.known]
        else:
            for campaign, currency, amount in self.rows[asked['model']]:
                key = {'campaign_id': campaign, 'currency_id': [7, currency]}
                key = {name: key[name] for name in asked.get('groupby', [])}
                groups.setdefault(json.dumps(key), []).append(amount)
            groups = [{**json.loads(key), '__count': len(own), 'amount_total:sum': float(sum(own))} for key, own in groups.items()] or ([] if asked.get('groupby') else [{'__count': 0}])
        at = asked.get('offset', 0)
        return said({'groups': groups[at:at + 2], 'has_more': at + 2 < len(groups)})

out = {}
winter, summer, copy, quiet = 'Winter sale – save 20%', 'Summer', 'Two of a name', 'Quiet'
meta = Meta(
    {'c1': ('1', winter, 'ACTIVE'), 'c2': ('1', summer, 'PAUSED'), 'c3': ('1', copy, 'ACTIVE'), 'c4': ('1', copy, 'ACTIVE'), 'c5': ('1', quiet, 'PAUSED'),
     'c6': ('1', 'Archived', 'ARCHIVED'), 'c7': ('2', copy, 'ACTIVE'), 'c8': ('2', 'summer', 'ACTIVE'), 'c9': ('3', winter, 'ACTIVE')},
    {'a1': ('c1', 'Video 1', 'ACTIVE', '100.10'), 'a2': ('c1', 'Video 1', 'PAUSED', '50.05'), 'a3': ('c1', 'Old one', 'ARCHIVED', '700'), 'a4': ('c1', 'Never ran', 'PAUSED', '0'), 'a5': ('c1', 'Fifth', 'ACTIVE', '1'),
     'a6': ('c2', 'S', 'ACTIVE', '10'), 'a7': ('c3', 'first', 'ACTIVE', '3'), 'a8': ('c4', 'second', 'ACTIVE', '4'), 'a9': ('c7', 'third', 'ACTIVE', '5'),
     'a10': ('c6', 'x', 'ARCHIVED', '20'), 'a11': ('c8', 'x', 'ACTIVE', '6'), 'a12': ('c9', 'x', 'ACTIVE', '9.5'), 'a13': ('c4', 'gone', 'DELETED BY META', '2.5')}, {'2': '0.75'})
adv = lambda **more: company(ads, meta, **more)
out['before'] = [ads.Company('co-a', [], scope, None).campaigns(7), adv().campaigns(7), adv().ads(7, winter)]
adv().pick(['1', '2', '3'])
top = adv().spend(7, False)['current']
read = adv().campaigns(7)
out['campaigns'] = read
def adds(top, read):
    return ads.total([one for row in read['rows'] for one in row['spend']] + read['other']) == ads.total(top['spend'])
out['spend_adds'] = [adds(top, read), top['spend']]
asked = [one for tool, one in meta.calls if one.get('level') == 'campaign' and one['ad_account_id'] == '1']
out['asked'] = [[one.get('filtering'), one.get('cursor')] for one in asked]

# Given again without asking the app; after a newer total, read again.
count = len(meta.calls)
now['at'] += 60
out['again'] = [adv().campaigns(7) == read, len(meta.calls) - count]
meta.ads['a6'] = ('c2', 'S', 'ACTIVE', '11')
top = adv().spend(7, True)['current']
later = adv().campaigns(7)
out['newer'] = [later['at'] - read['at'], adds(top, later)]
# What Meta counted more for since the total was read is read again, and the total kept with it.
now['at'] += ads.app_read.KEPT_FOR - 1
adv().spend(7, True); meta.ads['a6'] = ('c2', 'S', 'ACTIVE', '12')
later = adv().campaigns(7)
out['caught_up'] = [adds(adv().spend(7, False)['current'], later), [row['spend'] for row in later['rows'] if row['campaign'] == summer]]

# The ads of a campaign, archived ones included, with what its ads leave out.
out['ads'] = adv().ads(7, winter)
out['ads_adds'] = ads.total(out['ads']['ads']) == [row['spend'] for row in later['rows'] if row['campaign'] == winter][0]
pair = adv().ads(7, copy)
out['pair'] = [[row['name'] for row in pair['ads']], pair['other']]
out['ads_asked'] = [one['filtering'] for tool, one in meta.calls if one.get('level') == 'ad' and one['ad_account_id'] == '1' and 'cursor' not in one]
count = len(meta.calls); out['ads_again'] = [adv().ads(7, copy) == pair, len(meta.calls) - count]
out['unknown'] = adv().ads(7, 'summer ')
# Meta counted more for an ad since its campaign was read.
meta.ads['a11'] = ('c8', 'x', 'ACTIVE', '8')
out['ads_caught_up'] = [adv().ads(7, 'summer')['ads'][0]['value'], adv().ads(7, 'summer')['other']]
# A filter the app takes no notice of gives every ad of the account: more than the campaign spent, so none is shown.
now['at'] += ads.app_read.KEPT_FOR + 1
plain = meta.__call__
def all_of_them(tool, asked):
    if asked.get('level') != 'ad' or 'filtering' not in asked: return None
    meta.change = None
    try:
        return meta(tool, {**asked, 'filtering': [one for one in asked['filtering'] if one['field'] != 'campaign.id']})
    finally:
        meta.change = all_of_them
meta.change = all_of_them
out['ignored'] = adv().ads(7, summer)['state']
meta.change = None

# An answer that is not whole is no campaign's.
row = lambda **more: said({'ad_entities': json.dumps([{'id': 'c1', 'name': 'x', **more}])})
broken = {'error': {'ok': False, 'error': 'gone'}, 'cut': {**row(), 'truncated': True}, 'no name': row(name=None), 'no id': row(id=None), 'number': row(amount_spent=5),
          'renamed': said({'ad_entities': '[]', 'additional_info': {'unsupported_fields': 'amount_spent'}}), 'more than the account': row(amount_spent={'value': '99999', 'unit': 'EGP'})}
out['broken'] = {}
for name, answer in broken.items():
    now['at'] += ads.app_read.KEPT_FOR + 1
    meta.change = lambda tool, asked, answer=answer: answer if asked.get('level') == 'campaign' and asked['ad_account_id'] == '1' else None
    out['broken'][name] = [adv().campaigns(7), adv().ads(7, winter)['state'], adv().spend(7, False)['current']['state']]
# The archived ones failing alone is no list either.
now['at'] += ads.app_read.KEPT_FOR + 1
meta.change = lambda tool, asked: broken['error'] if 'effective_status' in json.dumps(asked.get('filtering', '')) else None
out['half'] = adv().campaigns(7)
meta.change = None
out['late'] = adv(seconds=0).campaigns(7)
# #4357: an account of more campaigns than one request has time for: each try goes on from where the one before it ran out, through
# the same sign-in, and the campaigns are the whole account's in the end. Here the time is over after four pages.
crowd = Meta({f'm{n}': ('1', f'Campaign {n}', 'ARCHIVED' if n % 3 == 0 else 'ACTIVE') for n in range(40)}, {f'x{n}': (f'm{n}', 'x', 'ACTIVE', '1.25') for n in range(40)})
crew = lambda **more: company(ads, crowd, 'co-crowd', **more)
crew().pick(['1'])
left = {'n': 0}
def over(tool, asked):
    if asked.get('level') != 'campaign': return None
    left['n'] -= 1
    return {'ok': False, 'error': 'too slow'} if left['n'] < 0 else None
crowd.change = over; tries = []
for _ in range(8):
    left['n'] = 4; tries.append(crew().campaigns(7)); now['at'] += 60
    if tries[-1]['state'] == 'read': break
listed = [one for tool, one in crowd.calls if one.get('level') == 'campaign']
out['crowd'] = [[one['state'] for one in tries], len(tries[-1].get('rows', [])), tries[-1].get('other'), adds(crew().spend(7, False)['current'], tries[-1]) if tries[-1]['state'] == 'read' else None,
                len({one['client_conversation_id'] for one in listed})]
# A place the app no longer knows is not gone back to for good: the next try starts over.
now['at'] += ads.app_read.KEPT_FOR + 1; left['n'] = 4; crew().campaigns(7)
def lost(tool, asked): return {'ok': False, 'error': 'no such cursor'} if asked.get('cursor') == '12' else None
crowd.change = lost; stuck = crew().campaigns(7)['state']; start = len(crowd.calls); crowd.change = None
out['start_over'] = [stuck, crew().campaigns(7)['state'], crowd.calls[start][1].get('cursor')]
# The figures at the top do not wait for the campaigns, however slow they are.
import threading
def waits(kind, app, read, top):
    held, go = threading.Event(), threading.Event()
    app.change = lambda tool, asked: held.set() or go.wait(5) and None if asked.get('level') == 'campaign' or 'campaign_id' in (asked.get('groupby') or []) else None
    slow = threading.Thread(target=read); slow.start(); held.wait(5)
    said = top(); app.change = None; go.set(); slow.join(); return said
now['at'] += ads.app_read.KEPT_FOR + 1
out['top_waits'] = [waits(ads, crowd, lambda: crew().campaigns(7), lambda: crew(seconds=2).spend(7, False))['state']]

# Another Company on the same Engine has picked nothing.
out['other_company'] = company(ads, meta, 'co-b').campaigns(7)

# Odoo: two campaigns shown by one name, one with a name of a different case, orders in two currencies, and none.
A, B, C, D = [1, winter], [2, summer], [3, summer], [4, 'summer']
odoo = Odoo([(A, 'EGP', 1000.1), (A, 'EGP', 0.2), (A, 'USD', 5), (B, 'EGP', 10), (C, 'EGP', 20), (False, 'EGP', 300), (False, 'USD', 7)],
            [(A, 'EGP', 0)] * 3 + [(C, 'EGP', 0), (D, 'EGP', 0)] + [(False, 'EGP', 0)] * 5, [winter, summer, 'summer', quiet])
crm = lambda **more: company(sales, odoo, **more)
out['no_app'] = sales.Company('co-a', [], scope, None).campaigns(7)
top = crm().sales(7, False)['current']
read = crm().campaigns(7)
out['sold'] = read
def comes_to(read, top):
    return [sum(row['count'] for row in read[part]['rows']) == top[part]['count'] for part in ('sales', 'leads')] + [
        ads.total([one for row in read['sales']['rows'] for one in row['revenue']]) == ads.total(top['sales']['revenue'])]
out['sold_adds'] = comes_to(read, top)
grouped = [one for tool, one in odoo.calls if 'campaign_id' in one.get('groupby', [])]
plain = [one for tool, one in odoo.calls if one['model'] == 'sale.order' and one['groupby'] == ['currency_id']]
out['same_filter'] = [grouped[0]['domain'] == plain[0]['domain'], [[one['model'], one['groupby']] for one in grouped if not one.get('offset')], sorted({tool for tool, _ in odoo.calls})]
# An order sold since the total was read is in both.
odoo.rows['sale.order'].append((B, 'EGP', 50)); now['at'] += 60
out['kept'] = [crm().campaigns(7) == read]
top = crm().sales(7, True)['current']
now['at'] += 1; odoo.rows['sale.order'].append((False, 'EGP', 1))
later = crm().campaigns(7)
out['kept'] += [comes_to(later, crm().sales(7, False)['current']), crm().sales(7, False)['current']['sales']['count'] - top['sales']['count']]
# The rule an Administrator set is the one the campaigns are counted by.
with scope('co-a'):
    sales._keep_rule(sales.kept_rule(), 'co-a', {'text': 'x', 'filter': [['state', '=', 'sent']], 'path': [['date_order', False]], 'type': 'date'}, {'text': 'y', 'filter': [['type', '=', 'lead']]})
odoo.calls.clear(); crm().campaigns(7)
out['rule'] = [one['domain'] for tool, one in odoo.calls if one['model'] != 'utm.campaign' and not one.get('offset')]

now['at'] += ads.app_read.KEPT_FOR + 1
fails = lambda model: lambda tool, asked: {'ok': False, 'error': 'x'} if asked['model'] == model else None
out['parts'] = {}
for model in ('sale.order', 'crm.lead', 'utm.campaign'):
    odoo.change = fails(model); now['at'] += ads.app_read.KEPT_FOR + 1
    got = crm().campaigns(7)
    out['parts'][model] = [got[part]['state'] for part in ('sales', 'leads', 'known')]
out['odd'] = []
for group in ({'currency_id': [7, 'EGP'], '__count': 1, 'amount_total:sum': 1.0}, {'campaign_id': 5, 'currency_id': [7, 'EGP'], '__count': 1, 'amount_total:sum': 1.0}, {'campaign_id': False, 'currency_id': False, '__count': 1, 'amount_total:sum': 1.0}):
    odoo.change = lambda tool, asked, group=group: said({'groups': [group], 'has_more': False}); now['at'] += ads.app_read.KEPT_FOR + 1
    out['odd'].append(crm().campaigns(7)['sales'])

out['tools'] = sorted({tool for tool, _ in meta.calls})
out['invalid'] = []
for kind, act, body in [(ads, 'campaigns', {'days': 8}), (ads, 'ads', {'days': 7}), (ads, 'ads', {'days': 7, 'campaign': 5}), (ads, 'ads', {'days': 7, 'campaign': 'x' * 1001}), (sales, 'campaigns', {})]:
    try:
        kind.answer({'company': 'co-a', 'profiles': [], **body}, act, lambda main, profiles: 1 / 0); out['invalid'].append(body)
    except ValueError:
        pass
slow_odoo = Odoo([([1, 'x'], 'EGP', 1)], [], ['x']); shop = lambda **more: company(sales, slow_odoo, 'co-crowd', **more)
out['top_waits'].append(waits(sales, slow_odoo, lambda: shop().campaigns(7), lambda: shop(seconds=2).sales(7, False))['state'])
print(json.dumps(out))
`;
const folder=mkdtempSync(join(tmpdir(),'campaigns-'));
const ran=spawnSync('python3',['-c',script,plugin,folder],{encoding:'utf8'});
rmSync(folder,{recursive:true,force:true});
const said=()=>{ assert.equal(ran.status,0,ran.stderr); return JSON.parse(ran.stdout); };
const winter='Winter sale – save 20%';
const egp=value=>({currency:'EGP',value}),usd=value=>({currency:'USD',value});

test('every campaign of the picked accounts is read, archived ones too, and those of one exact name are one row',()=>{
 const out=said();
 assert.deepEqual(out.before,[{state:'no_app'},{state:'pick'},{state:'pick'}]);
 const {rows,...rest}=out.campaigns;
 assert.deepEqual(rows,[{campaign:winter,ids:['c1','c9'],spend:[egp('851.15'),usd('9.5')]},{campaign:'Summer',ids:['c2'],spend:[egp('10')]},{campaign:'Two of a name',ids:['c3','c4','c7'],spend:[egp('14.5')]},
  {campaign:'Quiet',ids:['c5'],spend:[egp('0')]},{campaign:'Archived',ids:['c6'],spend:[egp('20')]},{campaign:'summer',ids:['c8'],spend:[egp('6')]}],'letter for letter: another case is another campaign');
 assert.deepEqual(rest,{state:'read',app:'meta-ads',since:'2026-12-16',until:'2026-12-22',at:1000000,other:[egp('0.75')]});
 const gone=[{field:'effective_status',operator:'IN',value:['ARCHIVED','DELETED']}];
 assert.deepEqual(out.asked,[[null,null],[null,'3'],[gone,null]],'every page, and the archived ones asked for');
});

test('the campaigns add up to the spend of the top row, also when the app counted more in between',()=>{
 const out=said();
 assert.deepEqual(out.spend_adds,[true,[egp('902.40'),usd('9.5')]]);
 assert.deepEqual(out.again,[true,0],'opened again shortly after, the app is not asked');
 assert.deepEqual(out.newer,[60,true],'a newer total of the top row is followed');
 assert.deepEqual(out.caught_up,[true,[[egp('12')]]]);
});

test('a campaign opens to every ad of the campaigns of its name, and what its ads leave out is said',()=>{
 const out=said();
 const {ads,...rest}=out.ads;
 assert.deepEqual(ads.map(one=>[one.name,one.currency,one.value]),[['Video 1','EGP','100.10'],['Video 1','EGP','50.05'],['Never ran','EGP','0'],['Fifth','EGP','1'],['Old one','EGP','700'],['x','USD','9.5']]);
 assert.deepEqual([rest.state,rest.app,rest.since,rest.until,rest.other],['read','meta-ads','2026-12-16','2026-12-22',[]]);
 assert.equal(out.ads_adds,true);
 const within=ids=>({field:'campaign.id',operator:'IN',value:ids}),gone={field:'effective_status',operator:'IN',value:['ARCHIVED','DELETED']};
 assert.deepEqual(out.ads_asked.slice(0,4),[[within(['c1'])],[within(['c1']),gone],[within(['c3','c4'])],[within(['c3','c4']),gone]]);
 assert.deepEqual(out.pair,[['first','second','third'],[egp('2.5')]],'both campaigns of the name, in both accounts');
 assert.deepEqual(out.ads_again,[true,0]);
 assert.deepEqual(out.unknown,{state:'unread'});
 assert.deepEqual(out.ads_caught_up,['8',[]]);
 assert.equal(out.ignored,'unread','ads that come to more than their campaign are not its ads');
});

test('campaigns that could not be read whole are unread, never a part and never zero',()=>{
 const out=said();
 for(const [name,got] of Object.entries(out.broken)) assert.deepEqual(got,[{state:'unread'},'unread','read'],name);
 assert.equal(Object.keys(out.broken).length,7);
 assert.deepEqual([out.half,out.late],[{state:'unread'},{state:'unread'}]);
 assert.deepEqual(out.other_company,{state:'pick'});
});

test('Odoo\'s orders and leads come by campaign name, those with none in a row of their own, one amount a currency',()=>{
 const out=said();
 assert.deepEqual(out.no_app,{state:'no_app'});
 const at=out.sold.sales.at;
 assert.deepEqual(out.sold,{state:'read',app:'odoo',since:'2026-12-16',until:'2026-12-22',
  sales:{state:'read',at,rows:[{campaign:winter,count:3,revenue:[egp('1000.3'),usd('5.0')]},{campaign:'Summer',count:2,revenue:[egp('30.0')]},{campaign:null,count:2,revenue:[egp('300.0'),usd('7.0')]}]},
  leads:{state:'read',at,rows:[{campaign:winter,count:3},{campaign:'Summer',count:1},{campaign:'summer',count:1},{campaign:null,count:5}]},
  known:{state:'read',at,names:[winter,'Summer','summer','Quiet']}});
});

test('Odoo\'s campaigns add up to the top row, counted by the same rule, also when an order came in between',()=>{
 const out=said();
 assert.deepEqual(out.sold_adds,[true,true,true]);
 assert.deepEqual(out.same_filter,[true,[['sale.order',['campaign_id','currency_id']],['crm.lead',['campaign_id']]],['aggregate_records']]);
 assert.deepEqual(out.kept,[true,[true,true,true],1]);
 assert.deepEqual(out.rule,[[['state','=','sent'],['date_order','>=','2026-12-16'],['date_order','<','2026-12-23']],
  [['type','=','lead'],['create_date','>=','2026-12-16 00:00:00'],['create_date','<','2026-12-23 00:00:00']]]);
});

test('one part of Odoo that could not be read leaves the others, and a group in another shape is unread',()=>{
 const out=said();
 assert.deepEqual(out.parts,{'sale.order':['unread','read','read'],'crm.lead':['read','unread','read'],'utm.campaign':['read','read','unread']});
 assert.deepEqual(out.odd,[{state:'unread'},{state:'unread'},{state:'unread'}]);
});

test('only the read tools are called, and a request that names no period or no campaign is refused before anything is read',()=>{
 const out=said();
 assert.deepEqual(out.tools,['ads_get_ad_accounts','ads_get_ad_entities']);
 assert.deepEqual(out.invalid,[]);
});

test('an account of more campaigns than one request has time for is read whole in the tries it takes',()=>{
 const out=said();
 assert.deepEqual(out.crowd,[['unread','unread','unread','read'],40,[],true,1]);
 assert.deepEqual(out.start_over,['unread','read',null]);
});

test('the figures at the top do not wait for a slow list of campaigns',()=>assert.deepEqual(said().top_waits,['read','read']));
