import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// #5144: the whole call a Permission request asks about, as gtmworks's plugin holds it while the request is open (asked_calls.py),
// through the plugin's own hooks over a stand-in for the Engine's rule, its queue and its redaction
// (docs/engine-probes/asked-calls.md holds the pinned Engine's own answers).
const script=String.raw`
import hashlib, importlib.util, json, pathlib, re, sys, types
plugin = pathlib.Path(sys.argv[1])
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items(): setattr(module, key, value)
    sys.modules[name] = module
    return module
queue, allowed = {}, set()
def digest(tool, args): return hashlib.sha256(json.dumps({'tool': tool, 'args': args}, sort_keys=True).encode()).hexdigest()[:16]
stub('hermes_cli', profiles=stub('hermes_cli.profiles')); stub('hermes_cli.config', read_user_config_raw=lambda path: {})
stub('hermes_constants', get_hermes_home=lambda: pathlib.Path('/x/ag-' + 'a' * 32)); stub('utils')
stub('tools'); stub('tools.arg_coercion', coerce_tool_args=lambda tool, args: args)
stub('agent'); stub('agent.redact', redact_approval_display=lambda text, force=False: re.sub(r'sk-[a-z0-9]{8,}', '[hidden]', text))
stub('approval', context=stub('approval.context', get_current_session_key=lambda default='': 's'),
     gate=stub('approval.gate', is_approved=lambda session, key: key in allowed, list_gateway_approvals=lambda session: list(queue.get(session, []))),
     tool_policy=stub('approval.tool_policy', _invocation_digest=digest, evaluate_tool_policy=lambda tool, args: ('ask' if tool.startswith('mcp__') else None, [], [])))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec); sys.modules['gtmworks'] = module; spec.loader.exec_module(module)
module._checked = lambda **kwargs: None
calls = module.asked_calls
def before(tool, args, call): module._pre_tool_call(tool_name=tool, args=args, session_id='s', tool_call_id=call)
def asks(tool, args, call, request):
    key = f'tool_policy:{tool}:{digest(tool, args)}'
    queue['s'] = [{'request_id': request, 'pattern_key': key}]
    calls.opened(pattern_key=key, session_key='s', tool_call_id=call, new_field=1)
def answered(call): queue.clear(); calls.closed(tool_call_id=call, session_key='s', choice='once')
held = lambda: [len(calls._calls), len(calls._open)]
update, out = 'mcp__meta_ads__update', {}
args = {'advertiser_request': 'no result ' * 80, 'key': 'sk-abcdefgh1234', 'fields': {'status': 'PAUSED'}}
before(update, args, 'c1'); asks(update, args, 'c1', 'r1')
out['asked'] = held()
out['whole'] = calls.read('r1'); out['another'] = calls.read('r2')
answered('c1'); out['after'] = [calls.read('r1'), held()]
before(update, args, 'c2'); asks(update, {**args, 'fields': {'status': 'ACTIVE'}}, 'c2', 'r3'); out['changed'] = calls.read('r3'); answered('c2'); calls.over('s', 'c2')
before(update, args, 'c3'); asks(update, args, 'c3', 'r4'); queue.clear(); out['withdrawn'] = calls.read('r4'); answered('c3')
before('terminal', {'command': 'ls'}, 'c4'); out['no rule'] = held()
module._checked = lambda **kwargs: {'action': 'block', 'message': 'no'}
before(update, args, 'c5'); out['blocked'] = held()
module._checked = lambda **kwargs: None
before(update, args, 'c6'); calls.over('s', 'c6'); out['ran unasked'] = held()
before(update, args, 'c8'); calls.over('another', 'c8'); out['of another chat'] = held(); calls.over('s', 'c8')
allowed.add(f'tool_policy:{update}:{digest(update, args)}'); before(update, args, 'c9'); out['allowed already'] = held()
before(update, {'text': 'x' * 200001}, 'c7'); out['too long'] = held()
print(json.dumps(out))
`;
const ran=spawnSync('python3',['-c',script,'lib/engine/gtmworks-plugin'],{encoding:'utf8'});
const out=()=>{ assert.equal(ran.status,0,ran.stderr); return JSON.parse(ran.stdout); };

test('an open request says every argument of its call, past the Engine\'s 600 characters, and only its own',()=>{
 const {whole,another,changed}=out();
 assert.equal(whole.tool,'mcp__meta_ads__update');
 assert.deepEqual(whole.args.map(([name])=>name),['advertiser_request','key','fields']);
 assert.ok(whole.args[0][1].length>600);
 assert.deepEqual(whole.args[2],['fields','{"status": "PAUSED"}']);
 assert.equal(another,null);
 assert.equal(changed,null,'arguments another plugin changed afterwards are never shown as the ones allowed');
});

test('a secret in an argument is hidden as the Engine hides it',()=>{
 const {whole}=out();
 assert.deepEqual(whole.args[1],['key','[hidden]']);
 assert.equal(JSON.stringify(whole).includes('sk-abcdefgh1234'),false);
});

test('nothing is held once the request is answered or withdrawn, nor of a call nobody is asked about',()=>{
 const said=out(); const none=[0,0];
 assert.deepEqual(said.asked,[0,1],'once asked, held for the request alone');
 assert.deepEqual(said['of another chat'],[1,0],'a call of the same id in another chat ends nothing here');
 assert.deepEqual(said.after,[null,none]);
 assert.equal(said.withdrawn,null);
 for(const what of ['no rule','blocked','ran unasked','allowed already','too long']) assert.deepEqual(said[what],none,what);
});
