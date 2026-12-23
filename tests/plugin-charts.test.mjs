import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #4201: the spend, the leads and the sales by day and by channel, each the whole of the figure the top of Numbers shows.
// The plugin's own Python over a stand-in of each App that groups as it does: Odoo's days start at the asked time zone's
// midnight, in UTC, written as Odoo 19 and as the ones before it write them; Meta leaves out a day with nothing. The same
// module over a real Odoo is docs/engine-probes/app-read/odoo/run.sh.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import collections, contextlib, importlib, json, pathlib, sqlite3, sys, types
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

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
sales = importlib.import_module('gtmworks_plugin.sales')
ads = importlib.import_module('gtmworks_plugin.ad_spend')

@contextlib.contextmanager
def scope(profile):
    before, home['value'] = home['value'], profile
    try:
        yield
    finally:
        home['value'] = before

clock = {'at': 1000000.0}
def tick():
    clock['at'] += 1
    return clock['at']
made = iter(range(1000))
def company(kind, app, zone=ZoneInfo('Africa/Cairo'), main=None, holders=True):
    main = main or f'co-{next(made)}'
    return kind(main, [main] if holders else [], scope, lambda server, tool, arguments, timeout: app(server, tool, arguments), clock=tick,
                now=lambda: datetime(2026, 12, 23, 9, tzinfo=zone))
WROTE = '%Y-%m-%d %H:%M:%S'
failed = {'ok': False, 'error': 'gone'}

class Odoo:
    """Orders and leads as rows of when (UTC), a channel or None, and an order's payments; 'before' is an Odoo before 19."""
    zones = ('Africa/Cairo',)
    def __init__(self, orders=(), leads=(), before=False, page=100):
        self.rows, self.before, self.page, self.calls, self.change = {'sale.order': list(orders), 'crm.lead': list(leads)}, before, page, [], None
    def holds(self, row, term):
        name, how, wanted = term
        if name == 'pays':
            return any(all(self.holds({'day': day}, one) for one in wanted) for day in row['pays']) == (how == 'any')
        return {'in': lambda: row['state'] in wanted, '=': lambda: row[name] == wanted, '>=': lambda: row[name] >= wanted, '<': lambda: row[name] < wanted}[how]()
    def __call__(self, server, tool, asked):
        assert server == 'odoo'
        self.calls.append([tool, asked])
        changed = self.change and self.change(tool, asked)
        if changed:
            return changed
        if tool == 'get_fields':
            kind = {'pays': ('one2many', 'pay'), 'day': ('date', None)}[asked['field_names'][0]]
            return self.said({'fields': [{'name': asked['field_names'][0], 'type': kind[0], 'relation': kind[1]}]})
        found = [row for row in self.rows[asked['model']] if all(self.holds(row, term) for term in asked['domain'])]
        by = collections.OrderedDict()
        for row in found:
            by.setdefault(self.key(row, asked), []).append(row)
        groups = [self.group(key, rows, asked) for key, rows in by.items()] if asked.get('groupby') else [{'__count': len(found)}]
        at = asked.get('offset', 0)
        page = groups[at:at + min(self.page, asked['limit'])]
        return self.said({'groups': page, 'has_more': at + len(page) < len(groups)})
    def key(self, row, asked):
        by = (asked.get('groupby') or [None])[0]
        if by == 'source_id':
            return row['source']
        if by and by.endswith(':day'):
            when, zone = row[by[:-4]], asked['context'].get('tz')
            if len(when) == 10:
                return when
            here = ZoneInfo(zone) if zone in self.zones else timezone.utc
            start = datetime.strptime(when, WROTE).replace(tzinfo=timezone.utc).astimezone(here).replace(hour=0, minute=0, second=0)
            return start.astimezone(timezone.utc).strftime(WROTE)
        return None
    def group(self, key, rows, asked):
        by, group = asked['groupby'][0], {'__count': len(rows), 'amount_total:sum': len(rows) * 10.0}
        if by == 'currency_id':
            return {**group, by: [1, 'EGP']}
        if by == 'source_id':
            return {**group, by: [7, key] if key else False}
        if self.before:
            return {**group, by: '١٩ ديسمبر', '__range': {by: {'from': key, 'to': 'x'}}}
        return {**group, by: [key, '19 Dec 2026']}
    @staticmethod
    def said(body):
        return {'ok': True, 'result': 'text', 'structuredContent': body}

def order(when, source=None, pays=()):
    return {'state': 'sale', 'date_order': when, 'source': source, 'pays': list(pays)}
def lead(when, source=None):
    return {'create_date': when, 'source': source}
def one(figure):
    return [figure['series'][0]['days'], figure['series'][0]['channels']] if figure['state'] == 'read' else figure['state']
def named(channels):
    return channels and [[each['name'], each['value']] for each in channels]
out = {}

# A second before the Company's midnight and at it: two days, for a sale and for a lead, on either Odoo.
edge = lambda **more: Odoo([order('2026-12-18 21:59:59', 'Facebook'), order('2026-12-18 22:00:00', 'مجموعة'), order('2026-12-19 08:00:00'), order('2026-12-15 21:59:59'), order('2026-12-22 22:00:00')],
                           [lead('2026-12-18 21:59:59'), lead('2026-12-18 22:00:00', 'Facebook'), lead('2026-12-18 22:00:01', 'Facebook')], **more)
out['whole'] = company(sales.Company, edge()).charts(7)
out['midnight'] = []
for app in (edge(), edge(before=True), edge(page=1)):
    read = company(sales.Company, app).charts(7)
    out['midnight'].append([one(read['sales']), one(read['leads'])])
# A Company in a zone this Odoo does not know, and one whose clock names no zone: each day is asked by itself.
app = edge(); app.zones = ()
unknown = company(sales.Company, app).charts(7)
fixed = company(sales.Company, edge(), zone=timezone(timedelta(hours=2))).charts(7)
out['unknown'] = [one(unknown['sales'])[0], one(unknown['leads'])[0], one(fixed['sales'])[0], len([1 for tool, asked in app.calls if (asked.get('groupby') or [''])[0] in ('', 'currency_id')])]

# The very reading the top row shows, and its whole, over 30 days and many channels.
many = Odoo([order(f'2026-12-{1 + n % 22:02d} 10:00:00', f'Source {n % 13}' if n % 5 else None) for n in range(200)], [lead(f'2026-12-{1 + n % 9:02d} 10:00:00', 'Site' if n % 2 else None) for n in range(90)], page=4)
main = company(sales.Company, many, main='co-many')
top = main.sales(30, False)['current']
charts = main.charts(30)
out['adds'] = [[name, top[name]['count'], sum(charts[name]['series'][0]['days']), sum(each['value'] for each in charts[name]['series'][0]['channels']), charts[name]['at'] == top[name]['at'], len(charts[name]['series'][0]['days'])] for name in ('sales', 'leads')]
calls = len(many.calls)
out['kept'] = [main.charts(30) == charts, len(many.calls) - calls]
# An order put in that period since: the figure is read again with its days, and is the figure then given.
many.rows['sale.order'].append(order('2026-12-20 10:00:00', 'Late'))
main.sales(30, False)
clock['at'] += sales.app_read.KEPT_FOR - 60
main.sales(30, True)
many.rows['sale.order'].append(order('2026-12-20 10:00:00', 'Later'))
changed = main.charts(30)
again = main.sales(30, False)['current']['sales']
out['changed'] = [sum(changed['sales']['series'][0]['days']), sum(each['value'] for each in changed['sales']['series'][0]['channels']), again['count'], again['at'] == changed['sales']['at']]

# A sale by its payments: a day asked at a time, one paid twice counted once on the first, and a day Odoo would not give.
paid = Odoo([order('2026-08-01 10:00:00', 'Site', ['2026-12-17']), order('2026-08-01 10:00:00', None, ['2026-12-18', '2026-12-20'])])
payer = company(sales.Company, paid, main='co-paid')
payer.save({'filter': '[]', 'date': 'pays.day'}, None)
out['paid'] = one(payer.charts(7)['sales'])
def no_day(tool, asked):
    return failed if '"2026-12-18"' in json.dumps(asked['domain']) and '"2026-12-19"' in json.dumps(asked['domain']) else None
paid = Odoo(paid.rows['sale.order']); paid.change = no_day
gap = company(sales.Company, paid, main='co-gap')
paid.change = None; gap.save({'filter': '[]', 'date': 'pays.day'}, None); paid.change = no_day
out['gap'] = one(gap.charts(7)['sales'])

# What could not be read is said for its own part, and never as a zero.
def fails(*models_by):
    return lambda tool, asked: failed if (asked['model'], (asked.get('groupby') or [''])[0]) in models_by else None
broken = edge(); broken.change = fails(('sale.order', 'source_id'))
read = company(sales.Company, broken).charts(7)
out['no_channels'] = [one(read['sales'])[0] is not None, one(read['sales'])[1], one(read['leads'])[1] is not None]
broken = edge(); broken.change = fails(('crm.lead', ''))
read = company(sales.Company, broken).charts(7)
out['no_leads'] = [read['leads'], read['sales']['state']]
short = edge()
short.change = lambda tool, asked: Odoo.said({'groups': [{asked['groupby'][0]: ['2026-12-18 22:00:00', 'x'] if ':' in asked['groupby'][0] else [1, 'Facebook'], '__count': 1}], 'has_more': False}) if (asked.get('groupby') or [''])[0] in ('date_order:day', 'source_id') and asked['model'] == 'sale.order' else None
out['not_whole'] = one(company(sales.Company, short).charts(7)['sales'])
odd = edge(before=True)
odd.change = lambda tool, asked: Odoo.said({'groups': [{asked['groupby'][0]: '19 Dec', '__count': 3}], 'has_more': False}) if asked.get('groupby') and asked['groupby'][0] != 'currency_id' else None
out['odd'] = one(company(sales.Company, odd).charts(7)['sales'])
out['nothing'] = one(company(sales.Company, Odoo()).charts(7)['sales'])
out['no_app'] = [company(sales.Company, Odoo(), holders=False).charts(7), company(ads.Company, None, holders=False).charts(7)]

class Meta:
    """The accounts' spend: by account, a day's amount by channel."""
    def __init__(self, spent, currency=None, zones=None):
        self.spent, self.currency, self.zones, self.calls, self.change = spent, currency or {}, zones or {}, [], None
    def __call__(self, server, tool, asked):
        assert server == 'meta-ads'
        self.calls.append([tool, asked])
        changed = self.change and self.change(tool, asked)
        if changed:
            return changed
        if tool == 'ads_get_ad_accounts':
            return {'ok': True, 'result': json.dumps({'ad_accounts': [{'ad_account_id': ident, 'currency': self.currency.get(ident, 'EGP'), 'is_ads_mcp_enabled': True, 'is_queryable': True} for ident in self.spent]})}
        ident, span = asked['ad_account_id'], json.loads(asked['time_range'])
        if 'timezone_name' in asked['fields']:
            return self.said([{'id': ident, 'name': 'x', 'timezone_name': self.zones.get(ident, 'Africa/Cairo')}])
        rows = {}
        for day, channels in self.spent[ident].items():
            if span['since'] <= day <= span['until']:
                for channel, cents in channels.items():
                    key = ('date_start', day) if asked.get('time_increment') else ('publisher_platform', channel) if asked.get('breakdowns') else ('name', 'x')
                    rows[key] = rows.get(key, 0) + cents
        if not rows and not asked.get('time_increment') and not asked.get('breakdowns'):
            rows = {('name', 'x'): 0}
        return self.said([{'id': ident, key: value, **({'date_stop': value} if key == 'date_start' else {}), **({'amount_spent': {'value': f'{cents // 100}.{cents % 100:02d}'.rstrip('0').rstrip('.'), 'unit': self.currency.get(ident, 'EGP')}} if cents else {})} for (key, value), cents in rows.items()])
    @staticmethod
    def said(rows, **more):
        return {'ok': True, 'result': json.dumps({'ad_entities': json.dumps(rows), **more})}

def spender(app, pick=None):
    made = company(ads.Company, app)
    made.pick(pick or list(app.spent))
    app.calls.clear()
    return made
two = Meta({'1': {'2026-12-16': {'facebook': 10, 'instagram': 20}, '2026-12-19': {'facebook': 100000}, '2026-12-10': {'facebook': 5}},
            '2': {'2026-12-16': {'instagram': 20, 'unknown': 7}}, '3': {'2026-12-22': {'facebook': 550}}, '4': {}}, {'3': 'USD'})
main = spender(two)
top = main.spend(7, False)['current']
charts = main.charts(7)
out['spend'] = charts
out['spend_top'] = [top['spend'], top['at'] == charts['spend']['at']]
out['spend_asked'] = [{key: asked.get(key) for key in ('level', 'fields', 'time_range', 'time_increment', 'breakdowns')} for tool, asked in two.calls if asked.get('ad_account_id') == '1' and 'amount_spent' in asked['fields']][-2:]
calls = len(two.calls)
out['spend_kept'] = [main.charts(7) == charts, len(two.calls) - calls]

first = lambda read: read['spend']['series'][0] if read['spend']['state'] == 'read' else read['spend']['state']
lone = lambda: Meta({'1': {'2026-12-16': {'facebook': 1000}, '2026-12-19': {'facebook': 2000}}})
def days(rows):
    return lambda tool, asked: Meta.said([{'id': '1', 'date_stop': row['date_start'], **row} for row in rows]) if asked.get('time_increment') else None
amount = lambda value, unit='EGP': {'amount_spent': {'value': value, 'unit': unit}}
out['spend_gap'] = {}
for name, rows in {'a day left out': [{'date_start': '2026-12-16', **amount('10')}], 'an amount that is none': [{'date_start': '2026-12-16', **amount('10')}, {'date_start': '2026-12-19', **amount('1,000')}],
                   'another currency': [{'date_start': '2026-12-16', **amount('10')}, {'date_start': '2026-12-19', **amount('20', 'USD')}],
                   'none': [], 'twice': [{'date_start': '2026-12-16', **amount('10')}] * 2, 'outside': [{'date_start': '2026-12-01', **amount('30')}], 'no day': [{'date_start': None}],
                   'too much': [{'date_start': f'2026-12-{day}', **amount('9')} for day in range(16, 23)]}.items():
    app = lone(); lone_company = spender(app); app.change = days(rows)
    said = first(lone_company.charts(7)); out['spend_gap'][name] = [said['days'], named(said['channels'])]
app = lone(); lone_company = spender(app)
app.change = lambda tool, asked: Meta.said([{'id': '1', **amount('30')}], additional_info={'row_limit_capped': 'x'}) if asked.get('breakdowns') else None
out['capped'] = first(lone_company.charts(7))['channels']
app = lone(); lone_company = spender(app)
app.change = lambda tool, asked: Meta.said([{'id': '1', **amount('30')}]) if asked.get('breakdowns') else None
out['no_platform'] = first(lone_company.charts(7))['channels']
app.change = lambda tool, asked: failed
clock['at'] += 10000
out['spend_unread'] = lone_company.charts(7)
# Yesterday's spend grew between the figure and its days.
app = lone(); lone_company = spender(app); lone_company.spend(7, False)
app.spent['1']['2026-12-22'] = {'facebook': 100}
said = first(lone_company.charts(7)); out['grew'] = [said['days'], named(said['channels']), lone_company.spend(7, False)['current']['spend']]
# One of two accounts could not give a day: that day is none for the two together, and the other currency's chart is whole.
app = Meta({'1': {'2026-12-16': {'facebook': 1000}}, '2': {'2026-12-16': {'facebook': 100}, '2026-12-17': {'facebook': 100}}, '3': {'2026-12-16': {'facebook': 100}}}, {'3': 'USD'})
both = spender(app)
app.change = lambda tool, asked: Meta.said([{'id': '2', 'date_start': '2026-12-16', 'date_stop': '2026-12-16', **amount('1')}]) if asked.get('time_increment') and asked['ad_account_id'] == '2' else None
out['one_of_two'] = [[each['unit'], each['days']] for each in both.charts(7)['spend']['series']]
# The channels a hair short of the total, and by more than one in a thousand; and more than it.
out['short'] = {}
for short, value in {'a hair': '29.99', 'too much': '29.9', 'over': '30.01'}.items():
    app = lone(); lone_company = spender(app)
    app.change = lambda tool, asked: Meta.said([{'id': '1', 'publisher_platform': 'facebook', **amount(value)}]) if asked.get('breakdowns') else None
    out['short'][short] = named(first(lone_company.charts(7))['channels'])
# The accounts' time zones: the Company's midnight by another name is no other day.
def zones(name, **more):
    app = Meta({'1': {}, '2': {}}, zones={'1': 'Africa/Tripoli', '2': name}); own = spender(app)
    app.change = more.get('change')
    return own.charts(7)['spend']['zones']
out['zones'] = [zones('Africa/Cairo'), zones('America/Los_Angeles'), zones('Nowhere/Here'), zones(None),
                zones('x', change=lambda tool, asked: Meta.said([], additional_info={'unsupported_fields': 'timezone_name'}) if 'timezone_name' in asked['fields'] else None)]
# Two accounts, one of them spent on since the figure: only it is read again, and the chart says what the two now come to.
app = Meta({'1': {'2026-12-16': {'facebook': 1000}}, '2': {'2026-12-16': {'facebook': 2000}}}); both = spender(app); before = both.spend(7, False)['current']
app.spent['2']['2026-12-17'] = {'facebook': 500}
said = both.charts(7)['spend']; after = both.spend(7, False)['current']
out['one_changed'] = [before['spend'][0]['value'], said['series'][0]['total'], said['series'][0]['days'][:2], after['spend'][0]['value'], before['at'] == said['at'] == after['at']]
# Channels that never come to the total are not asked for each time the page opens.
app = lone(); lone_company = spender(app)
app.change = lambda tool, asked: Meta.said([{'id': '1', 'publisher_platform': 'facebook', **amount('20')}]) if asked.get('breakdowns') else None
once = lone_company.charts(7); calls = len(app.calls)
out['never_whole'] = [first(once)['channels'], lone_company.charts(7) == once, len(app.calls) - calls]
out['pick'] = company(ads.Company, lone()).charts(7)

out['tools'] = sorted({tool for app in (two, many, paid) for tool, _ in app.calls})
seen = []
class Asked:
    def __init__(self, *_): pass
    def charts(self, days): seen.append(days); return {'state': 'x'}
body = {'company': 'co-a', 'profiles': []}
for module in (sales, ads):
    module.answer({**body, 'days': 30}, 'charts', Asked)
    try:
        module.answer({**body, 'days': 8}, 'charts', Asked)
    except ValueError:
        seen.append('refused')
out['routes'] = [seen, [path for module in (sales, ads) for path, act in module.ROUTES.items() if act == 'charts']]
print(json.dumps(out))
`;
const folder=mkdtempSync(join(tmpdir(),'charts-'));
const ran=spawnSync('python3',['-c',script,plugin,folder],{encoding:'utf8'});
rmSync(folder,{recursive:true,force:true});
const said=()=>{ assert.equal(ran.status,0,ran.stderr); return JSON.parse(ran.stdout); };
const egp=(...days)=>({unit:'EGP',days});

test('a sale and a lead just before the Company\'s midnight are of the day it ends, and at it of the next',()=>{
 const out=said();
 const read=[[[0,0,1,2,0,0,0],[{name:'Facebook',value:1},{name:'مجموعة',value:1},{name:null,value:1}]],[[0,0,1,2,0,0,0],[{name:'Facebook',value:2},{name:null,value:1}]]];
 assert.deepEqual(out.midnight,[read,read,read],'an Odoo 19, one before it, and one that gives a group a page');
 assert.deepEqual({...out.whole,sales:0,leads:0},{state:'read',app:'odoo',since:'2026-12-16',until:'2026-12-22',sales:0,leads:0});
 assert.deepEqual(out.unknown,[read[0][0],read[1][0],read[0][0],16],'an Odoo that would cut the days elsewhere is asked for each day by itself');
});

test('the days and the channels each add up to the figure at the top, and what has no channel is among them',()=>{
 const out=said();
 assert.deepEqual(out.adds,[['sales',200,200,200,true,30],['leads',90,90,90,true,30]]);
 assert.deepEqual(out.kept,[true,0],'the same reading shortly after');
 assert.deepEqual(out.changed,[202,202,202,true],'an order put in since is in the figure too, not in its chart alone');
 assert.deepEqual(out.nothing,[[0,0,0,0,0,0,0],[]]);
});

test('sales counted by a payment\'s date count once, on the first, and a day Odoo would not give is none, not a zero',()=>{
 const out=said();
 assert.deepEqual(out.paid,[[0,1,1,0,0,0,0],[{name:'Site',value:1},{name:null,value:1}]]);
 assert.deepEqual(out.gap[0],[0,1,null,0,0,0,0]);
});

test('leads or sales that could not be split leave the rest, and rows that are not the whole are not shown as it',()=>{
 const out=said();
 assert.deepEqual(out.no_channels,[true,null,true]);
 assert.deepEqual(out.no_leads,[{state:'unread'},'read']);
 assert.deepEqual(out.not_whole,[[null,null,null,1,null,null,null],null]);
 assert.deepEqual(out.odd,[null,null]);
 assert.deepEqual(out.no_app,[{state:'no_app'},{state:'no_app'}]);
});

test('the spend by day and by channel is the whole of the spend, one chart a currency, added to the cent',()=>{
 const out=said();
 assert.deepEqual(out.spend,{state:'read',app:'meta-ads',since:'2026-12-16',until:'2026-12-22',spend:{state:'read',at:out.spend.spend.at,zones:[],series:[
  {total:'1000.57',...egp('0.57','0','0','1000','0','0','0'),channels:[{name:'facebook',value:'1000.1'},{name:'instagram',value:'0.4'},{name:null,value:'0.07'}]},
  {unit:'USD',total:'5.5',days:['0','0','0','0','0','0','5.5'],channels:[{name:'facebook',value:'5.5'}]}]}});
 assert.deepEqual(out.spend_top,[[{currency:'EGP',value:'1000.57'},{currency:'USD',value:'5.5'}],true]);
 const asked={level:'ad_account',fields:['id','name','amount_spent'],time_range:'{"since": "2026-12-16", "until": "2026-12-22"}',time_increment:null,breakdowns:null};
 assert.deepEqual(out.spend_asked,[{...asked,time_increment:'1'},{...asked,breakdowns:['publisher_platform']}]);
 assert.deepEqual(out.spend_kept,[true,0]);
 assert.deepEqual(out.grew,[['10','0','0','20','0','0','1'],[['facebook','31']],[{currency:'EGP',value:'31'}]]);
});

test('a day Meta Ads left out is a zero only when the rest add up to the spend; otherwise it is none',()=>{
 const out=said(); const channels=[['facebook','30']]; const gap=['10',null,null,null,null,null,null];
 for(const name of ['a day left out','an amount that is none','another currency']) assert.deepEqual(out.spend_gap[name],[gap,channels],name);
 for(const name of ['none','twice','outside','no day','too much']) assert.deepEqual(out.spend_gap[name],[null,channels],name);
 assert.deepEqual([out.capped,out.no_platform],[null,null]);
 assert.deepEqual(out.short,{'a hair':[['facebook','29.99'],[null,'0.01']],'too much':null,over:null});
 assert.deepEqual(out.one_of_two,[['EGP',['11',null,null,null,null,null,null]],['USD',['1','0','0','0','0','0','0']]]);
 assert.deepEqual([out.spend_unread,out.pick],[{state:'unread'},{state:'pick'}]);
});

test('an account spent on since the figure is read again with the chart, which then says what the figure is now',()=>{
 const out=said();
 assert.deepEqual(out.one_changed,['30','35',['30','5'],'35',true],'the oldest reading is still the other account\'s');
 assert.deepEqual(out.never_whole,[null,true,0]);
});

test('a time zone that cuts the ad account\'s days elsewhere is named, and one that could not be read is none',()=>{
 assert.deepEqual(said().zones,[[],['America/Los_Angeles'],[null],[null],[null]]);
});

test('only the read tools are called, and a request for another period is refused',()=>{
 const out=said();
 assert.deepEqual(out.tools,['ads_get_ad_entities','aggregate_records','get_fields']);
 assert.deepEqual(out.routes,[[30,'refused',30,'refused'],['/gtmworks/sales/charts','/gtmworks/ad-spend/charts']]);
});
