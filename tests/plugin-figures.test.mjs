import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #5940: a Company's Saved figures and Targets, in the plugin's own Python over a stand-in of one App that keeps visits and answers a
// question over their days as the Engine's handler hands it on. The same calls over a real App and the pinned Engine are
// docs/engine-probes/saved-figure/run.sh.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const stand=join(dirname(fileURLToPath(import.meta.url)),'fake-figures.py');
const run=code=>{
 const folder=mkdtempSync(join(tmpdir(),'figures-'));
 try {
  const said=spawnSync('python3',['-I',stand,plugin,folder,code],{encoding:'utf8'});
  assert.equal(said.status,0,said.stderr);
  return JSON.parse(said.stdout);
 } finally { rmSync(folder,{recursive:true,force:true}); }
};
const pressed=`
for at, many in (('2026-11-20', 1), ('2026-12-22', 2), ('2026-12-29', 3), ('2027-01-05', 4), ('2027-01-12', 2)): day(at, many)
made = propose()['figure']
check(MAIN, 4)
on = call('press', press=press(1), do='switch_on', key=made['key'], version=1)
`;

test('an answer is one complete number, or it is not read and why is said, never zero', () => {
 const said=run(String.raw`
def number(answer, path=None, unit='visits'):
    try:
        return ask.written(ask.number_in(ask.body_in(answer if isinstance(answer, str) else json.dumps(answer)), path, unit))
    except ask.Unread as unread:
        return f'not read: {unread}'
result = lambda body: {'result': json.dumps(body)}
out['read'] = [number(result({'total': 2525.50}), ['total']), number(result({'total': '2525.50'}), ['total']), number(result({'total': 0}), ['total']), number(result(12)), number({'result': '12'}),
  number({'result': 'x', 'structuredContent': {'n': 7}}), number(result({'groups': [{'__count': 7, 'id': 3}]}), ['groups', '__count']), number(result({'sum': 0.1 + 0.2})), number(result({'sum': -3.5})),
  number(result({'currency_id': [1, 'EGP'], 'sum': 12.25}), ['sum'], 'EGP'), number('{"result": "{\\"n\\": 12345678901234567.25}"}')]
out['cut'] = [number('{"result": "{\\"total\\": 12'), number({'result': '{"total": 1', 'truncated': True}), number(result({'total': 5, 'has_more': True}), ['total']), number(result({'page': {'nextCursor': 'x'}, 'n': 5}))]
out['several'] = [number(result({'a': 1, 'b': 2})), number(result({'groups': [{'n': 1}, {'n': 2}]}), ['groups', 'n']), number(result([1, 2]))]
out['currency'] = [number(result({'currency_id': [2, 'USD'], 'sum': 12}), ['sum'], 'EGP'), number(result([{'currency': 'EGP', 'n': 1}, {'currency': 'USD', 'n': 1}]), ['n'], 'EGP')]
out['text'] = [number({'result': '42 visits'}), number(result({'total': '42 visits'}), ['total']), number(result({'total': True}), ['total']), number(result({'total': 'NaN'}), ['total']), number(result({'total': '1,200'}), ['total']), number('{"result": "{\\"total\\": NaN}"}', ['total'])]
out['none'] = [number(result({})), number({'result': ''}), number({}), number(result({'total': None}), ['total']), number(result({'other': 1}), ['total']), number(result({'rows': []}), ['rows', 'n'])]
out['signed_out'] = [number({'error': 'x', 'needs_reauth': True}), number({'error': "MCP server 'shop-books' is not connected"})]
out['app'] = number({'error': 'bad filter'})
zone = CAIRO
out['asked'] = ask.asked({'a': ['{first}', 'x {last} y'], 'b': {'from': '{start}', 'to': '{end}'}, 'n': 1, '{first}': 'k'}, '2027-01-04', '2027-01-10', zone)
out['dated'] = [ask.dated({'a': '{first}'}), ask.dated({'a': '{first} {end}'}), ask.dated({'a': '2027-01-01', 'b': '{last}'})]
`);
 assert.deepEqual(said.read,['2525.5','2525.5','0','12','12','7','7','0.3','-3.5','12.25','12345678901234567.25']);
 for(const why of ['cut','several','currency','text','none','signed_out']) assert.deepEqual([...new Set(said[why])],[`not read: ${why}`],why);
 assert.equal(said.app,'not read: app');
 // The week begins at midnight in Cairo, two hours before it does in UTC.
 assert.deepEqual(said.asked,{a:['2027-01-04','x 2027-01-10 y'],b:{from:'2027-01-03T22:00:00',to:'2027-01-10T22:00:00'},n:1,'{first}':'k'});
 assert.deepEqual(said.dated,[false,true,false]);
});

test('a proposal is asked before it is kept, worked out for eight windows, and waits for a check and a press', () => {
 const said=run(String.raw`
for at, many in (('2026-11-20', 1), ('2026-12-29', 3), ('2027-01-05', 4), ('2027-01-12', 2)): day(at, many)
why = lambda said: [said['state'], said.get('why'), said.get('said')]
out['refused'] = {name: why(propose(**given)) for name, given in {
  'writes': {'tool': 'wipe'}, 'unmarked': {'tool': 'plain'}, 'no_tool': {'tool': 'other'}, 'no_days': {'question': {'from': '2027-01-01', 'to': '2027-01-07'}}, 'not_held': {'app': 'billing'}, 'not_own': {'by': B},
  'broken': {'question': {**QUESTION, 'kind': 'broken'}}, 'own': {'name': 'Leads'}, 'window': {'window': 'day'}, 'left': {'leaves_out': {'words': 'Staff'}}}.items()}
out['nothing_kept'] = page()['figures']
shop.instead = json.dumps({'error': 'Sign in again', 'needs_reauth': True})
out['signed_out'] = why(propose())
shop.instead = None
day('2027-01-06', 2, 'staff')
made = propose(leaves_out={'words': 'Visits of the staff.', 'question': {**QUESTION, 'kind': 'staff'}})
figure = made['figure']
out['made'] = [made['state'], figure['in_use'], figure['value'], [one['value'] for one in figure['waiting']['windows']], figure['waiting']['windows'][-1], figure['waiting']['wants'], figure['looks_after'] == A, figure['waiting']['reader'] == A]
out['first_asked'] = shop.asked[-16:][0]
out['again'] = why(propose(name='shop VISITS'))
press_it = lambda: call('press', press=press(1), do='switch_on', key=figure['key'], version=1)
out['unchecked'] = why(press_it())
out['acts'] = [why(call('agent', by=by, do=do, figure='Shop visits', key=figure['key'], version=1, press=press(1))) for by in (MAIN, A) for do in ('switch_on', 'put_in_place', 'target', 'looks_after', 'take_off')]
checked = check(MAIN, '4')
out['checked'] = [checked['figure']['checked'], checked['figure']['waiting']['checks'][0]['by'] == MAIN, checked['figure']['waiting']['wants']]
out['stale'] = call('press', press=press(1), do='switch_on', key=figure['key'], version=2)
out['on'] = press_it()
on = shown()
out['value'] = [on['value']['values'], on['value']['left_out'], on['window'], on['in_use']['placed_on'], on['in_use']['press'], on['waiting'], on['looks_after'] == A]
day('2027-01-13')
out['kept_a_while'] = shown()['value']['values']
out['fresh'] = next(iter(call('page', fresh=figure['key'])['figures']))['value']['values']
out['twice'] = press_it()
one = call('agent', by=B, do='read', figure='shop visits')['figure']
out['whole'] = [one['in_use']['question'], len(one['readings']), sorted(one['readings'][0])]
`);
 assert.deepEqual(said.refused,{writes:['refused','not_reading',null],unmarked:['refused','not_reading',null],no_tool:['refused','no_tool',null],no_days:['refused','no_days',null],not_held:['refused','no_app',null],not_own:['refused','no_app',null],
  broken:['refused','app','no such kind'],own:['refused','own_figure',null],window:['refused','window',null],left:['refused','leaves_out',null]});
 assert.deepEqual(said.nothing_kept,[]);
 assert.deepEqual(said.signed_out,['refused','signed_out',null]);
 assert.deepEqual(said.made,['done',null,null,['1','0','0','0','0','0','3','4'],{since:'2027-01-04',until:'2027-01-10',value:'4'},'unchecked',true,true]);
 assert.deepEqual(said.again,['refused','name_taken',null]);
 assert.deepEqual(said.unchecked,['refused','unchecked',null]);
 // The main Agent is refused as every other is.
 assert.deepEqual(said.acts,Array(10).fill(['refused','person_only',null]));
 assert.deepEqual(said.checked,[{version:1,since:'2027-01-04',until:'2027-01-10',ours:'4',theirs:'4',agrees:true},true,null]);
 assert.deepEqual(said.stale,{state:'changed'});
 assert.deepEqual(said.on,{state:'saved'});
 assert.deepEqual(said.value,[[{value:'2',unit:'visits'}],'0',{kind:'week',since:'2027-01-11',until:'2027-01-17',days_left:4},'2027-01-13','00000000-0000-4000-8000-000000000001',null,true]);
 // One planted row moves it by exactly one, once the App is asked again.
 assert.deepEqual([said.kept_a_while,said.fresh],[[{value:'2',unit:'visits'}],[{value:'3',unit:'visits'}]]);
 assert.deepEqual(said.twice,{state:'changed'});
 assert.deepEqual(said.whole[0],{from:'{first}',to:'{last}',kind:'visit'});
 assert.ok(said.whole[1]>=10);
 assert.deepEqual(said.whole[2],['at','left_out','n','since','source','until','value','version']);
});

test('a figure that cannot be read says since when and why, and gives no value', () => {
 const said=run(String.raw`${pressed}
shown()
later(hours=1)
shop.instead = json.dumps({'error': 'x', 'needs_reauth': True})
out['off'] = shown()['value']
later(hours=2)
shop.instead = '{"result": "{\\"total\\": 1'
out['cut'] = shown()['value']
out['tool'] = next(one for one in call('agent', by=B, do='read')['figures'] if one['name'] == 'Shop visits')['value']
held[A] = []
later(hours=1)
out['no_app'] = shown()['value']['why']
held[A] = ['shop-books']
shop.instead = None
later(hours=1)
out['back'] = shown()['value']
shop.marks['count'] = None
later(hours=1)
out['unmarked'] = [shown()['value'][name] for name in ('state', 'why', 'began')]
# Read a moment ago, then asked again by a person: what failed stays told on the next look, and the value of a moment ago is not.
shop.marks['count'] = True
later(hours=1)
shown()
shop.instead = json.dumps({'error': 'x', 'needs_reauth': True})
later(seconds=10)
call('page', fresh=page()['figures'][0]['key'])
out['after'] = shown()['value']['state']
`);
 assert.deepEqual(said.off,{state:'unread',why:'signed_out',said:null,began:'2027-01-13T10:00:00+02:00'});
 assert.deepEqual(said.cut,{state:'unread',why:'cut',said:null,began:'2027-01-13T10:00:00+02:00'});
 assert.deepEqual(said.tool,said.cut);
 assert.equal(said.no_app,'no_app');
 assert.deepEqual(said.back,{state:'read',values:[{value:'2',unit:'visits'}],at:'2027-01-13T14:00:00+02:00',left_out:null});
 assert.deepEqual(said.unmarked,['unread','not_reading','2027-01-13T15:00:00+02:00']);
 assert.equal(said.after,'unread');
});

test('a figure the main Agent looks after wants another Agent\'s check beside its own', () => {
 const said=run(String.raw`
day('2027-01-05', 4)
made = propose(by=MAIN)['figure']
check(MAIN, 4)
press_it = lambda: call('press', press=press(1), do='switch_on', key=made['key'], version=1)
out['alone'] = press_it()
check(B, 4)
out['second'] = press_it()
other = propose(name='Other')['figure']
check(MAIN, 4, 'Other')
out['other_on'] = call('press', press=press(2), do='switch_on', key=other['key'], version=1)
give = lambda profile: call('press', press=press(3), do='looks_after', key=other['key'], profile=profile)
out['to_main'] = give(MAIN)
out['to_b'] = [give(B), shown('Other')['looks_after'] == B]
check(A, 4, 'Other')
out['to_main_then'] = [give(MAIN), shown('Other')['looks_after'] == MAIN]
`);
 assert.deepEqual(said.alone,{state:'refused',why:'second'});
 assert.deepEqual([said.second,said.other_on],[{state:'saved'},{state:'saved'}]);
 assert.deepEqual(said.to_main,{state:'refused',why:'second'});
 assert.deepEqual([said.to_b,said.to_main_then],[[{state:'saved'},true],[{state:'saved'},true]]);
});

test('a person decides by eight windows that were asked for, checks of those and the very version they saw', () => {
 const said=run(String.raw`
day('2027-01-05', 4)
made = propose()['figure']
press_it = lambda version=1, do='switch_on', n=1: call('press', press=press(n), do=do, key=made['key'], version=version)
# An empty week of years ago says nothing of the question, and neither does a later check of it end a doubt.
out['old'] = check(MAIN, 0, day='2019-03-05')
check(MAIN, 7)
out['differs'] = press_it()
out['old_again'] = check(MAIN, 0, day='2020-03-03')['why']
check(MAIN, 0, day='2026-12-29')
out['still_doubted'] = press_it()
check(MAIN, 4)
# A window nobody has asked the App for yet is waited for; one that was asked and failed is told with why.
with company()._db() as db: db.execute("DELETE FROM figure_readings WHERE since = '2026-12-07'")
out['working'] = press_it()
shop.instead = json.dumps({'error': 'x', 'needs_reauth': True})
company().watch()
shop.instead = None
waits = shown()['waiting']
out['told'] = [waits['wants'], [[one['since'], one['value'], one.get('unread')] for one in waits['windows']][3]]
out['on'] = press_it()
fix = lambda **more: call('agent', by=A, do='correct', figure='Shop visits', path=['total'], why='Counted once.', **more)
fix(question={**QUESTION, 'each': 2})
out['declined'] = press_it(2, 'take_off', 2)
out['next'] = fix(question={**QUESTION, 'each': 3})['figure']['waiting']['version']
check(MAIN, 12)
out['stale'] = press_it(2, 'put_in_place', 3)
with company()._db() as db: out['kept'] = len(store.rows(db, 'SELECT n FROM figure_readings WHERE version = 2')) >= 8
# An Agent that proposes names nobody to look after it.
out['after'] = propose(name='Other', looks_after=MAIN)['figure']['looks_after'] == A
out['empty_left'] = propose(name='Third', leaves_out={}).get('why')
`);
 assert.deepEqual(said.old,{state:'refused',why:'old'});
 assert.deepEqual([said.differs,said.old_again,said.still_doubted],[{state:'refused',why:'doubted'},'old',{state:'refused',why:'doubted'}]);
 assert.deepEqual(said.working,{state:'refused',why:'working'});
 assert.deepEqual(said.told,[null,['2026-12-07',null,{why:'signed_out',said:null}]]);
 assert.deepEqual([said.on,said.declined],[{state:'saved'},{state:'saved'}]);
 assert.deepEqual([said.next,said.stale,said.kept],[3,{state:'changed'},true]);
 assert.deepEqual([said.after,said.empty_left],[true,'leaves_out']);
});

test('time that ran out before the App was asked is no failure of the App', () => {
 const said=run(String.raw`${pressed}
out['read'] = shown()['value']['state']
later(hours=1)
late = company(seconds=0)
out['late'] = [late.page()['figures'][0]['value']['state'], len(shop.asked)]
with company()._db() as db: out['failed'] = store.rows(db, 'SELECT why FROM figure_unread')
out['then'] = shown()['value']['state']
`);
 assert.deepEqual([said.read,said.late[0],said.failed,said.then],['read','read',[],'read']);
});

test('a Company whose main Agent has no time zone has one pair of midnights for the page, the Agents and the watch', () => {
 const said=run(String.raw`
clock['at'] = datetime.datetime(2027, 1, 18, 2, tzinfo=CAIRO).timestamp()
at = lambda kind, **body: routes.answer({'company': MAIN, 'profiles': list(ALL), **body}, kind, lambda main, profiles, zone: company(zone=routes.zone_kept(scope, main, zone) or ZoneInfo('UTC')))
out['days'] = [at('page', zone='America/New_York')['today'], at('agent', by=A, do='read')['today'], at('page', zone='Africa/Cairo')['today']]
`);
 assert.deepEqual(said.days,['2027-01-17','2027-01-17','2027-01-17']);
});

test('a doubt of the main Agent or a checker holds the verdict, and one of the Agent that looks after it does not', () => {
 const said=run(String.raw`${pressed}
target = lambda number, n, **more: call('press', press=press(n), do='target', key=made['key'], window='week', number=number, **more)
out['target'] = target('5', 2)
doubt = lambda by: call('agent', by=by, do='doubt', figure='Shop visits', value='9', words='The door log has nine.')
out['not_checker'] = doubt(B)
out['own'] = [[one['by'] == A, one['holds'], one['value']] for one in doubt(A)['figure']['doubts']]
day('2027-01-16', 4)
later(days=5)
company().watch()
out['verdict'] = shown()['targets'][0]['verdicts']
doubt(MAIN)
out['both'] = [one['holds'] for one in shown()['doubts']]
out['tool'] = [one['holds'] for one in next(one for one in call('agent', by=B, do='read')['figures'] if one['name'] == 'Shop visits')['doubts']]
later(days=7)
company().watch()
out['held'] = len(shown()['targets'][0]['verdicts'])
# The main Agent's own later check that agrees ends its doubt, when it is of the window it doubted.
check(MAIN, 0)
out['another_window'] = [one['holds'] for one in shown()['doubts']]
check(MAIN, 6, day='2027-01-13')
later(hours=2)
company().watch()
out['given'] = [[one['since'], one['value'], one['reached'], one['missed']] for one in shown()['targets'][0]['verdicts']]
# A checker's.
check(B, 1)
out['checker'] = [[one['by'] == B, one['holds'], one['value']] for one in shown()['doubts']]
out['check_kept'] = {name: shown()['in_use']['checks'][0][name] for name in ('ours', 'theirs', 'words')}
`);
 assert.deepEqual(said.target,{state:'saved'});
 assert.deepEqual(said.not_checker,{state:'refused',why:'not_checker'});
 assert.deepEqual(said.own,[[true,false,'9']]);
 assert.deepEqual(said.verdict,[{since:'2027-01-11',until:'2027-01-17',number:'5',unit:'visits',way:'least',value:'6',missed:'0',version:1,reached:true,read_at:'2027-01-18T09:00:00+02:00'}]);
 assert.deepEqual([said.both,said.tool],[[false,true],[false,true]]);
 assert.equal(said.held,1);
 assert.deepEqual(said.another_window,[false,true]);
 assert.deepEqual(said.given,[['2027-01-18','0',false,'5'],['2027-01-11','6',true,'0']]);
 assert.deepEqual(said.checker,[[false,false,'9'],[true,true,'1']]);
 assert.deepEqual(said.check_kept,{ours:'0',theirs:'1',words:'Counted the rows in the door log.'});
});

test('a correction waits with eight windows of both, and once in place breaks the chart and leaves the verdicts', () => {
 const said=run(String.raw`${pressed}
call('press', press=press(2), do='target', key=made['key'], window='week', number='5')
later(days=5)
company().watch()
before = shown()['targets'][0]['verdicts']
doubled = {**QUESTION, 'each': 2}
fix = lambda by, **more: call('agent', by=by, do='correct', figure='Shop visits', question=doubled, path=['total'], why='A couple is two visits.', **more)
one = fix(MAIN)['figure']
out['windows'] = one['waiting']['windows']
out['still'] = [one['value']['values'], one['in_use']['version'], one['waiting']['version'], one['waiting']['wants'], one['waiting']['why']]
out['others'] = fix(B)
out['unchecked'] = call('press', press=press(3), do='put_in_place', key=made['key'], version=2)
check(MAIN, 4)
out['as_new'] = call('press', press=press(3), do='switch_on', key=made['key'], version=2)
out['placed'] = call('press', press=press(3), do='put_in_place', key=made['key'], version=2)
day('2027-01-18', 1)
now = next(iter(call('page', fresh=made['key'])['figures']))
out['now'] = [now['value']['values'], now['in_use']['version'], now['in_use']['placed_on'], now['in_use']['press'], now['waiting']]
out['series'] = [[one['since'], one['version'], one['value']] for one in now['series']]
out['verdicts'] = [now['targets'][0]['verdicts'] == before, [one['value'] for one in before]]
bad = call('agent', by=A, do='correct', figure='Shop visits', question=QUESTION, why='The first was right.')['figure']
out['declined'] = [call('press', press=press(4), do='take_off', key=made['key'], version=3), shown()['waiting'], shown()['in_use']['version']]
out['off'] = [call('press', press=press(5), do='take_off', key=made['key'], version=2), page()['figures']]
`);
 assert.deepEqual(said.windows.map(one=>[one.since,one.was,one.value]),[['2026-11-23','0','0'],['2026-11-30','0','0'],['2026-12-07','0','0'],['2026-12-14','0','0'],['2026-12-21','2','4'],['2026-12-28','3','6'],['2027-01-04','4','8'],['2027-01-11','2','4']]);
 assert.deepEqual(said.still,[[{value:'0',unit:'visits'}],1,2,'unchecked','A couple is two visits.']);
 assert.deepEqual(said.others,{state:'refused',why:'waits'});
 assert.deepEqual(said.unchecked,{state:'refused',why:'unchecked'});
 assert.deepEqual([said.as_new,said.placed],[{state:'changed'},{state:'saved'}]);
 assert.deepEqual(said.now,[[{value:'2',unit:'visits'}],2,'2027-01-18','00000000-0000-4000-8000-000000000003',null]);
 assert.deepEqual(said.series.slice(-3),[['2027-01-04',1,'4'],['2027-01-11',1,'2'],['2027-01-18',2,'2']]);
 assert.deepEqual(said.verdicts,[true,['2']]);
 assert.deepEqual(said.declined,[{state:'saved'},null,2]);
 assert.deepEqual(said.off,[{state:'saved'},[]]);
});

test('a Target by the week and one by the month each close at their own midnight where the Company is', () => {
 const said=run(String.raw`${pressed}
call('press', press=press(2), do='target', key=made['key'], window='week', number='5')
out['own_way'] = [call('press', press=press(3), do='target', key=key, **given) for key, given in (
  ('leads', {'window': 'month', 'number': '100'}), ('costPerLead', {'window': 'month', 'number': '4.5'}), ('costPerLead', {'window': 'month', 'number': '4.5', 'unit': 'EGP'}),
  ('spend', {'window': 'month', 'number': '1'}), (made['key'], {'window': 'month', 'number': '1'}), ('leads', {'window': 'week', 'number': '30', 'only': True}))]
def said(key, span):
    value = {'leads': '90', 'costPerLead': '4.25'}.get(key)
    return {'state': 'read', 'at': clock['at'], 'values': [{'value': value, 'unit': 'EGP' if key == 'costPerLead' else 'leads'}]} if value else {'state': 'unread', 'why': 'no_app'}
own.said = said
own.read = lambda key, span: {**said(key, span), 'sentence': 'x', 'source': 'Odoo'}
verdicts = lambda key, at=0: [[one['since'], one['until'], one['value'], one['reached'], one['missed'], one['way']] for one in next((one for one in [*page()['figures'], *page()['own']] if one['key'] == key))['targets'][at]['verdicts']]
# A minute before Monday in Cairo, and a minute after: it is still Sunday in UTC.
clock['at'] = datetime.datetime(2027, 1, 17, 23, 59, tzinfo=CAIRO).timestamp()
company().watch()
out['before'] = verdicts(made['key'])
later(minutes=2)
company().watch()
out['week'] = verdicts(made['key'])
leads = next(one for one in page()['own'] if one['key'] == 'leads')['targets']
out['leads_week'] = [[one['window'], one['target'] and one['target']['number'], len(one['verdicts'])] for one in leads]
clock['at'] = datetime.datetime(2027, 1, 31, 23, 55, tzinfo=CAIRO).timestamp()
company().watch()
out['month_before'] = [verdicts('leads', 1), verdicts('costPerLead')]
clock['at'] = datetime.datetime(2027, 2, 1, 0, 5, tzinfo=CAIRO).timestamp()
company().watch()
out['month'] = [verdicts('leads', 1), verdicts('costPerLead')]
out['still'] = verdicts(made['key'])[-1]
out['gone'] = call('press', press=press(4), do='target', key='leads', window='month', number=None)
leads = next(one for one in page()['own'] if one['key'] == 'leads')['targets'][1]
out['ended'] = [leads['target'], len(leads['verdicts'])]
`);
 assert.deepEqual(said.own_way,[{state:'saved'},{state:'refused',why:'number'},{state:'saved'},{state:'changed'},{state:'changed'},{state:'saved'}]);
 assert.deepEqual(said.before,[]);
 assert.deepEqual(said.week,[['2027-01-11','2027-01-17','2',false,'3','least']]);
 // For that week alone: the next one has none.
 assert.deepEqual(said.leads_week,[['week',null,1],['month','100',0]]);
 assert.deepEqual(said.month_before,[[],[]]);
 assert.deepEqual(said.month,[[['2027-01-01','2027-01-31','90',false,'10','least']],[['2027-01-01','2027-01-31','4.25',true,'0','most']]]);
 assert.deepEqual(said.still,['2027-01-11','2027-01-17','2',false,'3','least']);
 assert.deepEqual([said.gone,said.ended],[{state:'saved'},[null,1]]);
});

test('the page\'s own figures come in the same shape, from the very reads the page makes', () => {
 const said=run(String.raw`
from decimal import Decimal
spans = []
class App:
    def __init__(self, kind, said): self.kind, self.said = kind, said
    def over(self, span):
        spans.append([self.kind, span['since'], span['until']])
        return {**span, **self.said}
amount = lambda value, currency='EGP': {'currency': currency, 'value': value}
said = {'meta-ads': {'state': 'read', 'at': 50, 'spend': [amount('1000')]}, 'google-analytics': {'state': 'read', 'at': 60, 'count': 321},
        'odoo': {'state': 'read', 'rule': {'sales': None, 'leads': None}, 'leads': {'state': 'read', 'at': 70, 'count': 3}, 'sales': {'state': 'read', 'at': 70, 'count': 8, 'revenue': [amount('2525.50')]}}}
def read():
    made = five.Five(lambda kind: App(kind.APP, said[kind.APP]))
    return {key: made.read(key, {'since': '2027-01-06', 'until': '2027-01-12'}) for key in five.FIVE}
brief = lambda found: {key: one.get('values') or one['why'] for key, one in found.items()}
out['all'], out['asked'] = brief(read()), len(spans)
out['sentence'] = read()['leads']['sentence']
said['odoo']['sales'] = {'state': 'read', 'at': 70, 'count': 0, 'revenue': []}
said['odoo']['leads'] = {'state': 'unread'}
out['none'] = brief(read())
said['odoo']['sales'] = {'state': 'read', 'at': 70, 'count': 2, 'revenue': [amount('1', 'USD')]}
said['meta-ads'] = {'state': 'pick'}
said['google-analytics'] = {'state': 'no_app'}
out['missing'] = brief(read())
said['meta-ads'] = {'state': 'read', 'at': 50, 'spend': [amount('1000')]}
out['currencies'] = brief(read())['costPerSale']
`);
 assert.deepEqual(said.all,{spend:[{value:'1000',unit:'EGP'}],visits:[{value:'321',unit:'visits'}],leads:[{value:'3',unit:'leads'}],sales:[{value:'8',unit:'sales'}],revenue:[{value:'2525.50',unit:'EGP'}],
  costPerLead:[{value:'333.3333',unit:'EGP'}],costPerSale:[{value:'125',unit:'EGP'}]});
 // Each App is asked once for all the figures made of it.
 assert.equal(said.asked,3);
 assert.match(said.sentence,/^Every lead in Odoo/);
 assert.deepEqual([said.none.sales,said.none.revenue,said.none.costPerSale,said.none.leads],[[{value:'0',unit:'sales'}],[{value:'0',unit:null}],'no_count','unread']);
 assert.deepEqual([said.missing.spend,said.missing.visits,said.missing.costPerSale,said.currencies],['pick','no_app','unread','currencies']);
});
