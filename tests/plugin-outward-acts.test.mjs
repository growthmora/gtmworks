import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// #5939 (ADR 0113 item 10): what Agents changed outside and what was refused, as gtmworks's plugin writes it down around each
// call of an App (outward.py), through the plugin's own hooks over a stand-in for the Engine's Apps, rules, requests and
// redaction. docs/engine-probes/outward-acts.md holds the pinned Engine's own answers.
const script=String.raw`
import contextlib, hashlib, importlib.util, json, logging, pathlib, re, sqlite3, sys, time, types
plugin, base = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
company = 'c' * 32
main, ads, seo = base / ('co-' + company), base / ('ag-' + 'a' * 32), base / ('ag-' + 'b' * 32)
for home in (main, ads, seo): home.mkdir()
now_home = [ads]
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items(): setattr(module, key, value)
    sys.modules[name] = module
    return module
class Var:
    value = None
    def get(self): return self.value
author, viewer, scopes, queue, fire, rules, broken = Var(), Var(), {}, {}, {}, set(), [False]
def enter(home): before = now_home[0]; now_home[0] = pathlib.Path(home); return before
def leave(token): now_home[0] = token
def db(name):
    if broken[0]: raise sqlite3.OperationalError('disk I/O error')
    return sqlite3.connect(now_home[0] / 'data.db')
def digest(tool, args): return hashlib.sha256(json.dumps({'tool': tool, 'args': args}, sort_keys=True).encode()).hexdigest()[:16]
def redact(text, force=False):
    text = re.sub(r'sk-[a-z0-9]{8,}', '[hidden]', str(text))
    return re.sub(r'("(?:api_key|password)": ")[^"]+', r'\1***', text)
names = {main: 'Lead', ads: 'Ads', seo: 'Search'}
listed = lambda: [types.SimpleNamespace(name=home.name, display_name=name) for home, name in names.items()]
stub('hermes_cli', profiles=stub('hermes_cli.profiles', list_profiles=listed, read_profile_meta=lambda home: {'display_name': names[pathlib.Path(home)]}))
stub('hermes_cli.config', read_user_config_raw=lambda path: {}, load_config_readonly=lambda: {'skills': {'external_dirs': ['/opt/data/shared/cs-' + company + '/skills']}})
stub('hermes_constants', get_hermes_home=lambda: now_home[0], set_hermes_home_override=enter, reset_hermes_home_override=leave); stub('utils')
stub('plugins'); stub('plugins.plugin_storage', plugin_db=db)
stub('agent'); stub('agent.redact', redact_approval_display=redact)
class Sessions:
    def get(self, session): return types.SimpleNamespace(parent_session_id='')
stub('persistence_assembly', open_persistence_reader=lambda home: contextlib.nullcontext(types.SimpleNamespace(sessions=Sessions())))
stub('gateway'); stub('gateway.session_ingress', admission_author=author, viewer_turn=viewer)
policy = lambda authority, source: types.SimpleNamespace(request_json=json.dumps({'cron_job': {'id': fire['job']}, 'extra_prompt': None}))
stub('gateway.session_cron', _local_cron_policy=policy, current_execution=lambda: (types.SimpleNamespace(sessions={fire['session']: types.SimpleNamespace(source=None)}), fire['session'], fire['job'], 'run-1') if fire else None)
stub('cron'); stub('cron.jobs', get_job=lambda job: {'id': job})
hints = {'meta-ads': {'update_entities': False, 'get_insights': True, 'set_daily_spend': False}, 'mail': {'send_email': False}, 'sheets': {'write_cells': False}}
annotated = {'update_entities': {'readOnlyHint': False}, 'send_email': {'readOnlyHint': False, 'destructiveHint': True}}
wire = lambda app, tool: 'mcp__' + app.replace('-', '_') + '__' + tool
store = types.SimpleNamespace(lock=contextlib.nullcontext(), tool_read_only_hints=hints, tool_server_names={wire(app, tool): app for app, held in hints.items() for tool in held},
    servers={app: types.SimpleNamespace(_tools=[types.SimpleNamespace(name=tool, annotations=annotated.get(tool)) for tool in held]) for app, held in hints.items()})
stub('tools'); stub('tools.arg_coercion', coerce_tool_args=lambda tool, args: args); stub('tools.mcp')
stub('tools.mcp.models', _store=store, _resolve_server_key=lambda name: name); stub('tools.mcp.schema', mcp_prefixed_tool_name=wire)
stub('tools.mcp.policy', _untrusted=lambda app: app == 'sheets')
stub('approval', context=stub('approval.context', get_current_session_key=lambda default='': 'key'),
     gate=stub('approval.gate', is_approved=lambda session, key: key in scopes, _approval_scope=lambda session, key: scopes.get(key), list_gateway_approvals=lambda session: list(queue.get(session, []))),
     tool_policy=stub('approval.tool_policy', _invocation_digest=digest, evaluate_tool_policy=lambda tool, args: ('ask' if tool in rules else None, [], [])))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec); sys.modules['gtmworks'] = module; spec.loader.exec_module(module)
checked = [None]
module._checked = lambda **kwargs: checked[0]
logged = []
logging.getLogger('gtmworks').addHandler(type('H', (logging.Handler,), {'emit': lambda self, record: logged.append(record.getMessage())})())
outward, out, calls = module.outward, {}, [0]
hooks, tools = {}, {}
ctx = types.SimpleNamespace(register_hook=lambda name, hook: hooks.__setitem__(name, hook), register_tool=lambda **tool: tools.__setitem__(now_home[0], tool['handler']))
for home in (main, ads, seo): now_home[0] = home; outward.register(ctx)
now_home[0] = ads
def turn(how, session='s1'):
    author.value, fire_now = None, None
    fire.clear()
    if how == 'person': module.askers.began(session_id=session, turn_id='t-' + session, user_message='please', conversation_history=[{'role': 'user', module.presses.SENT: {'by': 1}, '_row_id': 7, 'message_uid': 'uid-7'}], platform='tui'); module.results.began(session, 'tui')
    elif how == 'routine': fire.update(session=session, job='job-9'); module.askers.began(session_id=session, turn_id='t-' + session, user_message='[cron]', conversation_history=[], platform='cron')
    elif how == 'team': author.value = {'id': 'gtmworks:' + '1' * 8 + '-1111-4111-8111-' + '1' * 12 + ':' + '2' * 8 + '-2222-4222-8222-' + '2' * 12}; module.askers.began(session_id=session, turn_id='t-' + session, user_message='hi', conversation_history=[], platform='cli')
def begin(tool, args, session='s1'):
    calls[0] += 1; call = f'call-{calls[0]}'
    said = module._pre_tool_call(tool_name=tool, args=args, session_id=session, tool_call_id=call, turn_id='t-' + session, task_id=session)
    return call, said
def end(tool, args, call, result, session='s1', status='ok', **more):
    module._post_tool_call(tool_name=tool, args=args, result=result if isinstance(result, str) else json.dumps(result), session_id=session, tool_call_id=call, turn_id='t-' + session, task_id=session, status=status, duration_ms=5, **more)
def act(tool, args, result, session='s1', **more):
    call, _said = begin(tool, args, session); end(tool, args, call, result, session, **more); return last()
def all_rows(**more): return outward.listed(str(main), 200, **more)['acts']
def last(): return all_rows()[0]
update, insights, spend, send, cells = wire('meta-ads', 'update_entities'), wire('meta-ads', 'get_insights'), wire('meta-ads', 'set_daily_spend'), wire('mail', 'send_email'), wire('sheets', 'write_cells')
exec(sys.argv[3])
print(json.dumps(out))
`;
const scenario=String.raw`
turn('person')
change = {'campaign_id': '120', 'fields': {'status': 'PAUSED', 'daily_budget': 5000}, 'currency': 'EGP'}
call, _ = begin(update, change); out['started'] = last()
end(update, change, call, {'result': json.dumps({'success': True, 'previous': {'status': 'ACTIVE', 'daily_budget': 4000}, 'permalink': 'https://ads.example.com/campaigns/120?act=1'})}); out['done'] = last()
out['failed'] = act(update, change, {'error': 'Campaign 120 was not found'}, status='error')
out['lost'] = act(update, change, {'error': 'MCP call failed: TimeoutError: timed out after 120 seconds'}, status='error')
out['uncertain'] = act(update, change, {'error': 'the session expired', 'outcome_uncertain': True}, status='error')
out['stopped'] = act(update, change, '', status='cancelled', cancellation={'issuer': 'user', 'phase': 'started'})
out['before the tool'] = act(update, change, {'error': 'BLOCKED: this \'x\' call matches the user\'s approvals.tools deny rule "mcp__meta_ads__*". Do NOT retry.'}, status='blocked', error_type='tool_policy_block')
checked[0] = {'action': 'block', 'message': 'no'}
out['by the plugin'] = act(update, change, {'error': 'Nothing was sent. This is not allowed here.'}, status='blocked', error_type='plugin_block')
checked[0] = None
out['inside its answer'] = act(cells, {'sheet_id': 'x', 'value': 1}, {'error': "The user did not approve running MCP tool 'write_cells' on untrusted server 'sheets'. The command was NOT run. Do not retry without explicit user direction."}, status='error')
out['by the App'] = act(update, change, {'error': 'Permission denied for this ad account'}, status='error')
out['says no inside'] = act(update, change, {'result': json.dumps({'success': False, 'error': 'Budget too low'})})
out['no mark'] = act(spend, {'campaign_id': '9', 'amount': '12.50', 'currency': 'USD'}, {'result': 'ok'})
counted = len(all_rows())
act(insights, {'campaign_id': '120'}, {'result': '{}'}); act('terminal', {'command': 'ls'}, 'x'); act(wire('sheets', 'list_resources'), {}, {'result': '[]'})
out['only reads'] = len(all_rows()) - counted

secret, hello = 'sk-abcdefgh12345678', 'Hello Mona, your order is on its way and arrives on Tuesday.'
mail = {'to': 'mona@example.com', 'subject': 'Your order', 'body': hello, 'thread_id': 't9', 'api_key': 'plain-secret-77', 'note': secret}
out['message'] = act(send, mail, {'result': json.dumps({'id': 'm1', 'url': 'https://mail.example.com/m1?text=' + hello, 'echo': hello})})
out['message failed'] = act(send, mail, {'error': 'Bad request: ' + hello + ' ' + secret}, status='error')
out['message refused'] = act(send, mail, {'error': 'Not authorized to send: ' + hello[:40]}, status='error')
act(update, {'campaign_id': '1', 'note': 'key ' + secret, 'password': 'hunter2-long'}, {'error': 'bad key hunter2-long and ' + secret}, status='error')

old = 'plain-secret-88'
out['old secret'] = act(update, {'campaign_id': '1', 'api_key': 'plain-secret-77'}, {'result': json.dumps({'previous': {'api_key': old}, 'url': 'http://[bad'})})
out['message not sent'] = act(send, mail, {'error': "MCP server 'mail' is not connected: " + hello[:12]}, status='error')
out['message lost'] = act(send, mail, {'error': 'MCP call failed: timeout of ' + hello[:12]}, status='error')
cell = wire('sheets', 'write_cells')
out['to a person'] = act(cell, {'user_id': 'u1', 'content': hello}, {'result': '1'})
out['inside a body'] = act(update, {'campaign_id': '1', 'body': {'blocks': [{'paragraph': hello, 'type': 'p'}]}}, {'result': '1'})
two = {'entities': [{'id': 'A', 'status': 'PAUSED'}, {'id': 'B', 'status': 'PAUSED'}]}
out['two things'] = act(update, two, {'result': json.dumps({'entities': [{'id': 'A', 'previous': {'status': 'ACTIVE'}}, {'id': 'B', 'previous': {'status': 'DELETED'}}]})})
out['two with their own'] = act(update, {'entities': [{'status': 'PAUSED', 'old_status': 'ACTIVE'}, {'status': 'PAUSED', 'old_status': 'DELETED'}]}, {'result': '1'})
out['one without'] = act(update, {'entities': [{'id': 'B', 'old_status': 'DELETED'}, {'id': 'A', 'old_status': 'ACTIVE', 'status': 'PAUSED'}]}, {'result': '1'})
out['only another'] = act(update, {'entities': [{'id': 'B', 'old_status': 'DELETED'}, {'id': 'A', 'status': 'PAUSED'}]}, {'result': json.dumps({'previous': {'status': 'DELETED'}})})
said_of = lambda args, answer: act(update, args, {'result': json.dumps(answer)})
out['another named'] = said_of({'A': {'id': 'A', 'status': 'PAUSED'}, 'B': {'id': 'B'}}, {'B': {'id': 'B', 'previous': {'status': 'DELETED'}}})
out['another id'] = said_of({'id': 'A', 'status': 'PAUSED'}, {'data': {'id': 'B', 'previous': {'status': 'DELETED'}}})
out['another name'] = said_of({'A': {'status': 'PAUSED'}}, {'B': {'previous': {'status': 'DELETED'}}})
out['owner id'] = said_of({'id': 'A', 'owner_id': 'B', 'status': 'PAUSED'}, {'id': 'B', 'previous': {'status': 'DELETED'}})
out['either id'] = said_of({'campaign_id': 'A', 'owner_id': 'B', 'status': 'PAUSED'}, {'id': 'B', 'previous': {'status': 'DELETED'}})
out['only an owner'] = said_of({'campaign_slug': 'A', 'owner_id': 'B', 'status': 'PAUSED'}, {'id': 'B', 'previous': {'status': 'DELETED'}})
out['own beside an account'] = act(wire('meta-ads', 'update_campaign'), {'campaign_id': 'A', 'account_id': 'B', 'status': 'PAUSED'}, {'result': json.dumps({'id': 'A', 'previous': {'status': 'ACTIVE'}})})
out['another campaign'] = said_of({'campaign_id': 'A', 'status': 'PAUSED'}, {'campaign_id': 'B', 'previous': {'status': 'DELETED'}})
out['several ids'] = said_of({'campaign_ids': ['A', 'B'], 'status': 'PAUSED'}, {'previous': {'status': 'DELETED'}})
out['own among ids'] = said_of({'id': 'A', 'owner_id': 'B', 'status': 'PAUSED'}, {'id': 'A', 'owner_id': 'B', 'previous': {'status': 'ACTIVE'}})
out['own id'] = said_of({'campaign_id': '120', 'fields': {'status': 'PAUSED'}}, {'campaign': {'id': 120, 'changes': [{'field': 'status', 'from': 'ACTIVE', 'to': 'PAUSED'}]}})
out['by name'] = act(update, {'B': {'old_status': 'DELETED'}, 'A': {'status': 'PAUSED'}}, {'result': '1'})
out['above it'] = act(update, {'old_status': 'ACTIVE', 'fields': {'status': 'PAUSED'}}, {'result': '1'})
out['long'] = act(update, {'campaign_id': '77', 'status': 'PAUSED', 'password': 'hunter2-long', 'rows': [{'cell': 'x' * 900}] * 300}, {'result': '1'})
act(update, change, {'result': '1'}); out['direct'] = last()

turn('person', 'p1'); out['on a message'] = act(update, change, {'result': '1'}, 'p1')
turn('team', 'g1'); out['in a team chat'] = act(update, change, {'result': '1'}, 'g1')
turn('routine', 'r1'); out['of a routine'] = act(update, change, {'result': '1'}, 'r1'); fire.clear()
rules.add(update); turn('person', 'a1')
key = f'tool_policy:{update}:{digest(update, change)}'
def asked(choice, session):
    call, _ = begin(update, change, session)
    queue['key'] = [{'request_id': 'req-5', 'pattern_key': key}]; hooks['pre_approval_request'](pattern_key=key, session_key='key', tool_call_id='')
    queue.clear(); hooks['post_approval_response'](pattern_key=key, session_key='key', tool_call_id='', choice=choice)
    return call
call = asked('once', 'a1'); end(update, change, call, {'result': '1'}, 'a1'); out['answered'] = last()
call = asked('deny', 'a1'); end(update, change, call, {'error': 'BLOCKED: User denied this action (approvals.tools rule "mcp__meta_ads__update_entities").'}, 'a1', status='blocked'); out['denied'] = last()
call, _ = begin(update, change, 'a1'); broken[0] = True; queue['key'] = [{'request_id': 'req-6', 'pattern_key': key}]
hooks['pre_approval_request'](pattern_key=key, session_key='key', tool_call_id=''); hooks['post_approval_response'](pattern_key=key, session_key='key', tool_call_id='', choice='once')
broken[0] = False; queue.clear(); end(update, change, call, {'result': '1'}, 'a1'); out['answered late'] = last()
scopes[key] = 'permanent'; out['standing'] = act(update, change, {'result': '1'}, 'a1'); scopes.clear(); rules.clear()
import os; os.environ['HERMES_KANBAN_TASK'], os.environ['HERMES_KANBAN_BOARD'] = 't_abc', 'launch'
out['in a task'] = act(update, change, {'result': '1'}, 'nobody'); del os.environ['HERMES_KANBAN_TASK']

counted, broken[0] = len(all_rows()), True
logged.clear(); call, said = begin(update, change); end(update, change, call, {'result': '1'}); out['unwritten'] = [said, [line for line in logged if 'Activity log may be missing' in line]]
broken[0] = False; turn('person'); act(update, change, {'result': '1'})
out['after it'] = [one['state'] for one in all_rows()[:len(all_rows()) - counted]]

now_home[0] = seo; turn('person', 'q1'); act(update, {'campaign_id': 'seo-1'}, {'result': '1'}, 'q1')
def ask(home, args): now_home[0] = home; return json.loads(tools[home](args))
team = ask(main, {'limit': 200}); out['main reads'] = sorted({one['agent'] for one in team['acts']})
out['main reads one'] = {one['agent'] for one in ask(main, {'agent': 'search'})['acts']} == {'Search'}
out['own'] = sorted({one['agent'] for one in ask(seo, {})['acts']}); out['own by name'] = ask(seo, {'agent': 'Search'})['success']
out['colleague'] = ask(seo, {'agent': 'Ads'}); out['refusals'] = sorted({one['state'] for one in ask(main, {'state': 'refused'})['acts']})
raw = (main / 'data.db').read_bytes().decode('utf8', 'ignore')
out['leaks'] = [[word, where] for word in (secret, hello, hello[:30], 'hunter2-long', 'plain-secret-77', old, hello[:12]) for where, text in (('row', raw), ('tool', json.dumps(team, ensure_ascii=False)), ('log', ' '.join(logged))) if word in text]
out['elsewhere'] = [home.name for home in (ads, seo) for db_ in [sqlite3.connect(home / 'data.db')] if db_.execute("SELECT 1 FROM sqlite_master WHERE name = 'outward_acts'").fetchone()]
`;
const many=String.raw`
turn('person')
for n in range(1005): act(update, {'campaign_id': str(n)}, {'result': '1'})
db_ = sqlite3.connect(main / 'data.db')
seen, older = [], None
while True:
    page = outward.listed(str(main), 200, older); seen += [one['target'] for one in page['acts']]; older = page['next']
    if older is None: break
out['all'] = [len(seen), len(set(seen)), page['count'], page['total'], seen[0]]
day = 86400
with db_:
    db_.execute("UPDATE outward_acts SET at = ? WHERE target = 'campaign_id 0'", (time.time() - 398 * day,))
    db_.execute("UPDATE outward_acts SET at = ? WHERE target = 'campaign_id 1'", (time.time() - 390 * day,))
    db_.execute("UPDATE outward_acts SET at = ?, state = 'started' WHERE target = 'campaign_id 2'", (time.time() - 2 * day,))
out['read when old'] = outward.listed(str(main))['total']
act(update, {'campaign_id': 'new'}, {'result': '1'})
out['left'] = [row[0] for row in db_.execute("SELECT target FROM outward_acts WHERE target IN ('campaign_id 0', 'campaign_id 1')")]
out['never ended'] = next(one['state'] for one in outward.listed(str(main), 200, 5)['acts'] if one['target'] == 'campaign_id 2')
out['a period'] = outward.listed(str(main), since=time.time() - 3 * day, until=time.time() - day)['count']
out['of others'] = outward.listed(str(main), agents=[seo.name])
`;
/** @param {string} steps */
const run=steps=>{
 const folder=mkdtempSync(join(tmpdir(),'plugin-outward-'));
 try {
  const ran=spawnSync('python3',['-c',script,'lib/engine/gtmworks-plugin',folder,steps],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr||ran.stdout);
  return JSON.parse(ran.stdout);
 } finally { rmSync(folder,{recursive:true,force:true}); }
};
/** @type {any} */ let said; /** @type {any} */ let kept;
before(()=>{ said=run(scenario); kept=run(many); });
const ads=`ag-${'a'.repeat(32)}`;

test('a call that may change something is a row as it begins, and says how it ended with the values before and after',()=>{
 assert.equal(said.started.state,'started');
 const {done}=said;
 assert.equal(done.id,said.started.id,'the same row');
 assert.equal(done.agent_name,'Ads','kept with the row, for when the Agent is gone');
 assert.deepEqual([done.state,done.agent,done.app,done.tool,done.target,done.marked],['done',ads,'meta-ads','update_entities','campaign_id 120',true]);
 assert.deepEqual(done.fields,[{name:'fields.status',after:'PAUSED',before:'ACTIVE'},{name:'fields.daily_budget',after:'5000',before:'4000'}]);
 assert.deepEqual(done.amount,{name:'fields.daily_budget',value:'5000',currency:'EGP'});
 assert.equal(done.link,'https://ads.example.com/campaigns/120?act=1');
 assert.deepEqual([done.place,done.place_id],['chat','s1']);
});

test('a call that failed, one whose answer was lost and one with no mark each say so',()=>{
 assert.deepEqual([said.failed.state,said.failed.why],['failed','Campaign 120 was not found']);
 for(const lost of ['lost','uncertain','stopped']) assert.equal(said[lost].state,'unknown',lost);
 assert.deepEqual([said['says no inside'].state,said['says no inside'].why],['failed','Budget too low']);
 assert.deepEqual([said['no mark'].state,said['no mark'].marked],['done',false]);
 assert.deepEqual(said['no mark'].amount,{name:'amount',value:'12.50',currency:'USD'});
});

test('a refused call is a row with its rule, refused before the tool or inside its answer',()=>{
 assert.deepEqual([said['before the tool'].state,said['before the tool'].why],['refused','approvals.tools "mcp__meta_ads__*"']);
 assert.deepEqual([said['by the plugin'].state,said['by the plugin'].why],['refused','Nothing was sent. This is not allowed here.']);
 assert.equal(said['inside its answer'].state,'refused'); assert.match(said['inside its answer'].why,/did not approve/);
 assert.deepEqual([said['by the App'].state,said['by the App'].why],['refused','The App: Permission denied for this ad account']);
});

test('a tool its maker marks read-only, a resource read and a tool that is no App\'s leave no row',()=>{ assert.equal(said['only reads'],0); });

test('a message keeps its length and its link, and neither its words nor a secret is in a row, the tool\'s answer or the log',()=>{
 const {message}=said;
 assert.equal(message.message,true); assert.equal(message.target,'to mona@example.com · thread_id t9');
 assert.deepEqual(message.fields.find((/** @type {any} */ one)=>one.name==='body'),{name:'body',chars:60});
 assert.equal(message.link,'https://mail.example.com/m1');
 assert.deepEqual([said['message failed'].state,said['message failed'].why],['failed','']);
 assert.deepEqual([said['message refused'].state,said['message refused'].why],['refused','The App refused it.']);
 assert.deepEqual([said['message not sent'].state,said['message not sent'].why],['failed','']); assert.deepEqual([said['message lost'].state,said['message lost'].why],['unknown','']);
 assert.deepEqual(said['to a person'].fields,[{name:'content',chars:60}],'words beside the person they are to, whatever the tool is called');
 assert.deepEqual([said['old secret'].state,said['old secret'].fields,said['old secret'].link],['done',[{name:'api_key',after:'***',before:'***'}],'']);
 assert.deepEqual(said['inside a body'].fields,[{name:'body.blocks.paragraph',chars:60},{name:'body.blocks.type',after:'p'}]);
 assert.deepEqual(said.leaks,[]);
});

test('a call that changes several things gives none of them another\'s value before',()=>{
 assert.deepEqual(said['two things'].fields.map((/** @type {any} */ one)=>one.before),[undefined,undefined]);
 assert.deepEqual(said['two with their own'].fields.map((/** @type {any} */ one)=>one.before),['ACTIVE','DELETED']);
 const status=(/** @type {string} */ name)=>said[name].fields.filter((/** @type {any} */ one)=>one.after==='PAUSED').map((/** @type {any} */ one)=>one.before);
 assert.deepEqual([status('one without'),status('only another'),status('by name')],[['ACTIVE'],[undefined],[undefined]]);
 for(const name of ['another named','another id','another name','owner id','either id','only an owner','another campaign','several ids']) assert.deepEqual(status(name),[undefined],`${name}: an answer about another thing`);
 for(const name of ['own among ids','own beside an account']) assert.deepEqual(status(name),['ACTIVE'],name);
 assert.deepEqual(status('own id'),['ACTIVE'],'the answer names the thing of the call by its id');
 assert.deepEqual(status('above it'),['ACTIVE'],'one thing, its value before written above its fields');
});

test('a very long call still says what it was done to and what it changed, without its secrets',()=>{
 assert.equal(said.long.target,'campaign_id 77'); assert.equal(said.long.fields.length,40);
 assert.deepEqual(said.long.fields.slice(0,2),[{name:'status',after:'PAUSED'},{name:'password',after:'***'}]);
});

test('whose yes: a person\'s message, an answered Permission request, a Standing permission, or nobody\'s, and where',()=>{
 const of=(/** @type {string} */ name)=>[said[name].yes,said[name].yes_id,said[name].place];
 assert.deepEqual(of('on a message'),['message','uid-7','chat']);
 assert.deepEqual(of('in a team chat').filter((_,at)=>at!==1),['message','team']);
 assert.deepEqual(of('of a routine'),['nobody','','routine']); assert.equal(said['of a routine'].place_id,'job-9');
 assert.deepEqual(of('answered'),['request','req-5','chat']);
 assert.deepEqual([said.denied.state,said.denied.why,said.denied.yes],['refused','approvals.tools "mcp__meta_ads__update_entities"','nobody'],'a person said no');
 for(const refused of ['before the tool','by the plugin','inside its answer']) assert.equal(said[refused].yes,'nobody',refused);
 assert.deepEqual(of('answered late'),['request','req-6','chat'],'its own write failed, and the call\'s end writes it');
 assert.equal(said.standing.yes,'standing'); assert.match(said.standing.yes_id,/^tool_policy:/);
 assert.deepEqual([said['in a task'].yes,said['in a task'].place,said['in a task'].place_id,said['in a task'].board],['nobody','task','t_abc','launch']);
});

test('a row that cannot be written changes nothing of the call, and both logs say a line may be missing',()=>{
 const [answer,lines]=said.unwritten;
 assert.equal(answer,null,'the hook says nothing of the call'); assert.equal(lines.length,1);
 assert.deepEqual(said['after it'].sort(),['done','missing']);
});

test('the main Agent reads the team\'s rows, and another Agent its own alone',()=>{
 assert.deepEqual(said['main reads'],['Ads','Search']); assert.equal(said['main reads one'],true); assert.deepEqual(said.refusals,['refused']);
 assert.deepEqual(said.own,['Search']); assert.equal(said['own by name'],true);
 assert.equal(said.colleague.success,false); assert.match(said.colleague.error,/Only the main Agent/); assert.equal(said.colleague.acts,undefined);
 assert.deepEqual(said.elsewhere,[],'the rows are in the main profile\'s data alone');
});

test('more than 1,000 rows are all there, and one older than 13 months is gone',()=>{
 assert.deepEqual(kept.all,[1005,1005,1005,1005,'campaign_id 1004']);
 assert.equal(kept['read when old'],1004); assert.deepEqual(kept.left,['campaign_id 1']);
 assert.equal(kept['never ended'],'unknown','a call whose process is gone has no end to come');
 assert.equal(kept['a period'],1); assert.deepEqual(kept['of others'],{acts:[],count:0,total:0,next:null});
});
