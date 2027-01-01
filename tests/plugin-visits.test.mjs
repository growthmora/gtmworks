import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #5160: the visits and started checkouts of each campaign, read inside the Engine from the Google Analytics app with no
// model. The plugin's own Python over a stand-in of analytics-mcp 1.1.0, whose answers have the shapes its own code gives
// (its tools run over made-up Google answers, docs/engine-probes/app-read.md section 8). The stand-in holds events, so what
// is counted is the property's own doing: a session once, however many events it holds.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import contextlib, datetime, importlib, json, pathlib, sqlite3, sys, types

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
visits = importlib.import_module('gtmworks_plugin.visits')
visits.PAGE = 3

@contextlib.contextmanager
def scope(profile):
    before, home['value'] = home['value'], profile
    try:
        yield
    finally:
        home['value'] = before

now = {'at': 1000000.0}
later = lambda: now.update(at=now['at'] + visits.app_read.KEPT_FOR + 1)
def text(body):
    return {'ok': True, 'result': json.dumps(body, indent=2)}

class Analytics:
    """Properties {id: (account, name)} and events (property, session, campaign id, event name)."""
    def __init__(self, properties, events, zone='UTC'):
        self.properties, self.events, self.zone, self.calls, self.about, self.change = properties, events, zone, [], {}, None
    def __call__(self, tool, asked):
        self.calls.append([tool, asked])
        changed = self.change and self.change(tool, asked)
        if changed:
            return changed
        if tool == 'get_account_summaries':
            accounts = dict.fromkeys(account for account, _ in self.properties.values())
            return text([{'name': 'accountSummaries/1', 'account': 'accounts/1', 'display_name': account, 'property_summaries': [
                {'property': f'properties/{key}', 'display_name': name, 'property_type': 'PROPERTY_TYPE_ORDINARY', 'parent': 'accounts/1', 'can_edit': False}
                for key, (own, name) in self.properties.items() if own == account]} for account in accounts])
        assert asked['date_ranges'] == [{'start_date': '2026-12-16', 'end_date': '2026-12-22'}], asked
        assert (asked['dimensions'], asked['metrics']) == (['sessionCampaignId'], ['sessions']), asked
        only = asked.get('dimension_filter', {}).get('filter', {}).get('string_filter', {}).get('value')
        groups = {}
        for own, session, campaign, event in self.events:
            if own == asked['property_id'] and only in (None, event):
                groups.setdefault(campaign, set()).add(session)
        rows = [{'dimension_values': [{'value': key}], 'metric_values': [{'value': str(len(groups[key]))}]} for key in sorted(groups)]
        at = asked.get('offset', 0)
        return text({'dimension_headers': [{'name': 'sessionCampaignId'}], 'metric_headers': [{'name': 'sessions', 'type_': 'TYPE_INTEGER'}],
                     'rows': rows[at:at + asked['limit']], 'row_count': len(rows), 'kind': 'analyticsData#runReport',
                     'metadata': {'currency_code': 'EGP', 'time_zone': self.zone, 'data_loss_from_other_row': False, 'sampling_metadatas': [], 'data_truncation_reasons': [], **self.about}})

def company(app, main='co-a', holders=None, seconds=50.0, zone=datetime.timezone.utc):
    apps = app if isinstance(app, dict) else {}
    return visits.Company(main, [main] if holders is None else holders, scope,
                          lambda server, tool, arguments, timeout: (apps.get(home['value']) or app)(tool, arguments),
                          clock=lambda: now['at'], now=lambda: datetime.datetime(2026, 12, 23, 9, tzinfo=zone), seconds=seconds)
out = {}
site = {'12': ('Shop', 'Website')}
def visit(session, campaign, *events, of='12'):
    return [(of, session, campaign, event) for event in ('session_start', 'page_view', *events)]
events = [*visit('s1', '1202', 'begin_checkout', 'begin_checkout'), *visit('s2', '1202'), *visit('s3', '1202', 'begin_checkout'), *visit('s4', '1303'),
          *visit('s5', '(not set)', 'begin_checkout'), *visit('s6', 'spring sale'), *visit('s7', '99'), *visit('s8', '98')]
ga = Analytics(site, events)
out['no_app'] = [company(ga, holders=[]).campaigns(7), company(ga, holders=[]).properties(), company(ga, holders=[]).pick('12')]
read = company(ga).campaigns(7)
out['read'] = read
out['asked'] = [[tool, asked.get('offset'), bool(asked.get('dimension_filter'))] for tool, asked in ga.calls]
out['filter'] = next(asked['dimension_filter'] for _, asked in ga.calls if 'dimension_filter' in asked)
count = len(ga.calls); now['at'] += 60
out['again'] = [company(ga).campaigns(7) == read, len(ga.calls) - count]
# The Agents' tool's visits (#5940, figure_five.py) are the page's own, all its rows together.
out['tool'] = importlib.import_module('gtmworks_plugin.figure_five').Five(lambda kind: company(ga)).read('visits', {name: read[name] for name in ('since', 'until')})
out['one_in_use'] = company(ga).properties()
# No such event in the period, and a property nobody visited.
out['no_event'] = company(Analytics(site, [*visit('s1', '1202'), *visit('s2', '(not set)')]), 'co-none').campaigns(7)
out['no_visits'] = company(Analytics(site, []), 'co-quiet').campaigns(7)

# Several properties: none is read until one is picked.
two = Analytics({'12': ('Shop', 'Website'), '34': ('Another business', 'Other site')}, [*visit('s1', '1202', of='12'), *visit('s2', '1303', of='34'), *visit('s3', '1303', of='34')])
many = lambda **more: company(two, 'co-two', **more)
out['pick'] = [many().campaigns(7), many().properties(), [tool for tool, _ in two.calls]]
out['picks'] = [many().pick('56'), many(seconds=0).pick('34'), many().campaigns(7)['state'], many().pick('34')]
got = many().campaigns(7)
out['picked'] = [got['rows'], many().properties()['picked'], sorted({asked['property_id'] for tool, asked in two.calls if tool == 'run_report'})]
out['other_company'] = company(two, 'co-three').campaigns(7)
# The one picked is no longer listed: it stays in use until a person picks another, and is never swapped for the one left.
two.properties = {'12': ('Shop', 'Website')}
out['gone'] = many().properties()

# Two Agents' sign-ins: a property of each is two, and one that cannot be read leaves nobody sure there is one alone.
other = Analytics({'34': ('Shop', 'Shop app')}, visit('s1', '1303', of='34'))
out['two_sign_ins'] = company({'co-pair': ga, 'ag-b': other}, 'co-pair', ['co-pair', 'ag-b']).campaigns(7)
other.change = lambda tool, asked: {'ok': False, 'error': 'signed out'}
pair = lambda: company({'co-half': ga, 'ag-b': other}, 'co-half', ['co-half', 'ag-b'])
out['half'] = [pair().campaigns(7), pair().properties(), pair().pick('12'), pair().campaigns(7)['state']]
# A reading is not given once the App is off for the Agent whose sign-in made it.
out['turned_off'] = company({'ag-b': other}, 'co-half', ['ag-b']).campaigns(7)

# Days cut elsewhere than the Company's midnight are said, and a zone not known here too.
zones = {}
for name in ('Africa/Cairo', 'UTC', 'Etc/UTC', 'Mars/Base', ''):
    ga.zone = name; later(); zones[name] = company(ga).campaigns(7)['zones']
out['zones'] = zones; ga.zone = 'UTC'

# An answer that is not whole is no visit's.
row = lambda ident, value: {'dimension_values': [{'value': ident}], 'metric_values': [{'value': value}]}
report = lambda rows, **more: text({'rows': rows, 'row_count': len(rows), 'metadata': {'time_zone': 'UTC'}, **more})
broken = {'error': {'ok': False, 'error': 'quota'}, 'cut': {'ok': True, 'result': '{"rows": [', 'truncated': True}, 'prose': {'ok': True, 'result': 'Sorry'}, 'a list': text([]),
          'no rows': text({'row_count': 0, 'metadata': {}}), 'no count of rows': report([row('1', '2')], row_count=None), 'fewer than said': report([row('1', '2')], row_count=5),
          'a number': report([row('1', 2)]), 'a part': report([row('1', '2.5')]), 'less than none': report([row('1', '-1')]), 'no name': report([row(None, '1')]), 'twice': report([row('1', '1'), row('1', '1')])}
out['broken'] = {}
for event in (False, True):
    for name, answer in broken.items():
        later()
        ga.change = lambda tool, asked, answer=answer, event=event: answer if tool == 'run_report' and ('dimension_filter' in asked) == event else None
        out['broken'][f'{name} {event}'] = company(ga).campaigns(7)
ga.change = None
for name, value in (('data_loss_from_other_row', True), ('subject_to_thresholding', True), ('data_truncation_reasons', [{'data_truncation_message': 'x'}])):
    later(); ga.about = {name: value}; out['broken'][name] = company(ga).campaigns(7)
ga.about = {}
later(); out['late'] = company(ga, seconds=0).campaigns(7)
later()
def raises(tool, asked): raise PermissionError('not allowed')
ga.change = raises; out['refused'] = [company(ga).campaigns(7), company(ga).properties()]; ga.change = None
odd = [text({}), text([{'display_name': 'x'}]), text([{'property_summaries': [{'property': 'accounts/1'}]}]), text(['x'])]
out['odd_lists'] = []
for answer in odd:
    ga.change = lambda tool, asked, answer=answer: answer; out['odd_lists'].append(company(ga, 'co-odd').properties())
ga.change = None
out['no_property'] = company(Analytics({}, []), 'co-empty').campaigns(7)

out['tools'] = sorted({tool for app in (ga, two, other) for tool, _ in app.calls})
out['allowed'] = {app: list(tools) for app, tools in visits.app_read.READS.items()}
out['invalid'] = []
for act, body in [('campaigns', {'days': 8}), ('campaigns', {}), ('pick', {}), ('pick', {'property': 12}), ('pick', {'property': 'properties/12'}), ('pick', {'property': ''})]:
    try:
        visits.answer({'company': 'co-a', 'profiles': [], **body}, act, lambda main, profiles: 1 / 0); out['invalid'].append(body)
    except ValueError:
        pass
out['routes'] = sorted(visits.ROUTES)
print(json.dumps(out))
`;
const folder=mkdtempSync(join(tmpdir(),'visits-'));
const ran=spawnSync('python3',['-c',script,plugin,folder],{encoding:'utf8'});
rmSync(folder,{recursive:true,force:true});
const said=()=>{ assert.equal(ran.status,0,ran.stderr); return JSON.parse(ran.stdout); };
const unread={state:'unread'},rowsOf=read=>Object.fromEntries(read.rows.map(({id,visits,checkout})=>[id,[visits,checkout]]));

test('visits are sessions, and a session with two begin_checkout events is one started checkout',()=>{
 const {read}=said(); const {rows:_,...rest}=read;
 assert.deepEqual(rest,{state:'read',app:'google-analytics',since:'2026-12-16',until:'2026-12-22',at:1000000,recorded:true,zones:[]});
 assert.deepEqual(rowsOf(read)['1202'],[3,2],'s1 began checkout twice, and s3 once');
 assert.deepEqual(rowsOf(read)['1303'],[1,0]);
});

test('the Agents\' tool gives every visit the page shows (#5940)',()=>{
 const {read,tool}=said();
 assert.deepEqual([tool.state,tool.at,tool.values],['read',read.at,[{value:String(read.rows.reduce((sum,row)=>sum+row.visits,0)),unit:'visits'}]]);
 assert.equal(tool.values[0].value,'8');
});

test('visits with no campaign id, and those a link names in words, are together under no id, and nothing is left out',()=>{
 const {read}=said();
 assert.deepEqual(rowsOf(read),{98:[1,0],99:[1,0],1202:[3,2],1303:[1,0],null:[2,1]});
 assert.equal(read.rows.reduce((sum,row)=>sum+row.visits,0),8);
});

test('every page of both reports is read, over the event\'s own name alone, and a reading is given again for a while',()=>{
 const out=said();
 assert.deepEqual(out.asked,[['get_account_summaries',null,false],['run_report',null,false],['run_report',3,false],['run_report',null,true]]);
 assert.deepEqual(out.filter,{filter:{field_name:'eventName',string_filter:{match_type:'EXACT',value:'begin_checkout',case_sensitive:true}}});
 assert.deepEqual(out.again,[true,0]);
});

test('a property that recorded no begin_checkout at all says so',()=>{
 const out=said();
 assert.deepEqual([out.no_event.recorded,rowsOf(out.no_event)],[false,{1202:[1,0],null:[1,0]}]);
 assert.deepEqual([out.no_visits.state,out.no_visits.recorded,out.no_visits.rows],['read',false,[]]);
});

test('the only property is used unasked; of several none is read until one is picked, and that one alone is',()=>{
 const out=said(),website={id:'12',name:'Website',account:'Shop'},another={id:'34',name:'Other site',account:'Another business'};
 assert.deepEqual(out.one_in_use,{state:'read',partial:false,picked:'12',properties:[website]});
 assert.deepEqual(out.pick,[{state:'pick'},{state:'read',partial:false,picked:null,properties:[website,another]},['get_account_summaries','get_account_summaries']]);
 assert.deepEqual(out.picks,[{state:'unknown'},unread,'pick',{state:'saved'}],'one that is not listed is not kept, nor one whose time is over');
 assert.deepEqual(out.picked,[[{id:'1303',visits:2,checkout:0}],'34',['34']]);
 assert.deepEqual(out.other_company,{state:'pick'},'another Company has picked none');
 assert.deepEqual(out.gone,{state:'read',partial:false,picked:'34',properties:[website,another]});
});

test('two sign-ins with a property each are several, and one that cannot be read leaves the only one listed unsure',()=>{
 const out=said();
 assert.deepEqual(out.two_sign_ins,{state:'pick'});
 assert.deepEqual(out.half,[unread,{state:'read',partial:true,picked:null,properties:[{id:'12',name:'Website',account:'Shop'}]},{state:'saved'},'read']);
 assert.deepEqual(out.turned_off,unread);
});

test('a property that cuts its days elsewhere than the Company\'s midnight says its time zone',()=>{
 assert.deepEqual(said().zones,{'Africa/Cairo':['Africa/Cairo'],UTC:[],'Etc/UTC':[],'Mars/Base':[null],'':[null]});
});

test('a report that could not be read whole is unread, never a part and never zero',()=>{
 const out=said();
 for(const [name,got] of Object.entries(out.broken)) assert.deepEqual(got,unread,name);
 assert.equal(Object.keys(out.broken).length,27);
 assert.deepEqual([out.late,out.refused,out.odd_lists,out.no_property],[unread,[unread,unread],[unread,unread,unread,unread],unread]);
});

test('with no Google Analytics app there is nothing to read',()=>assert.deepEqual(said().no_app,[{state:'no_app'},{state:'no_app'},{state:'no_app'}]));

test('two read tools of Google Analytics are allowed and no other App is new, and a request that is not whole is refused before anything is read',()=>{
 const out=said();
 assert.deepEqual(out.tools,['get_account_summaries','run_report']);
 assert.deepEqual([Object.keys(out.allowed),out.allowed['google-analytics']],[['meta-ads','odoo','google-analytics'],['get_account_summaries','run_report']]);
 assert.deepEqual(out.invalid,[]);
 assert.deepEqual(out.routes,['/gtmworks/analytics/campaigns','/gtmworks/analytics/properties','/gtmworks/analytics/properties/pick']);
});
