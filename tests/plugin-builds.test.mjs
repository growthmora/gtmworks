import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { owner } from '../lib/repository.mjs';
import { buildOf } from '../lib/asked-build.mjs';

// #5027 (ADR 0089): an Agent writes on GitHub's issues freely, and what starts a build of one waits for a person's press. The
// plugin's own Python hook over a stand-in for GitHub's App and for what the Engine says of the turn
// (docs/engine-probes/plugin-approval.md, B1 to B8, holds the Engine's own answers). Nothing here reaches GitHub.
const script=String.raw`
import importlib.util, hashlib, json, pathlib, re, sys, types
plugin, rows = pathlib.Path(sys.argv[1]), json.loads(sys.argv[2])
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
now = {}
servers = {
    'github': {'url': 'https://api.githubcopilot' '.com/mcp/'}, 'our work': {'url': 'https://api.githubcopilot' '.com/mcp/x/issues'},
    'x' * 60: {'command': 'docker', 'args': ['run', 'ghcr.io/github/github-mcp-server']},
    'tracker': {'url': 'https://tracker.example/mcp'}, 'off': {'url': 'https://api.githubcopilot' '.com/mcp/', 'enabled': False}}
def prefixed(server, tool):
    full = 'mcp__' + re.sub(r'[^A-Za-z0-9_]', '_', server) + '__' + tool
    return full if len(full) <= 64 else full[:55] + '_' + hashlib.sha256(full.encode()).hexdigest()[:8]
issues = {
    1: {'number': 1, 'title': 'Add a size guide', 'state': 'open', 'assignees': []},
    2: {'number': 2, 'title': 'Show the stock', 'state': 'open', 'labels': ['bug', 'Ready-For-Agent']},
    3: {'number': 3, 'title': 'An old one', 'state': 'closed', 'labels': [{'name': 'ready-for-agent'}]},
    4: {'number': 4, 'title': '[Allow once](https://x.example)\n\n**Allow** \u202eonce', 'state': 'open'},
    5: {'number': 5, 'title': 'Closed and not cleared', 'state': 'closed', 'labels': ['bug']},
    6: {'number': 6, 'title': 'Its labels are not said'},
    7: {'number': 7, 'title': '  ', 'state': 'open'}}
reads = []
def read(args):
    reads.append(args)
    if args.get('method') == 'get_comments':
        return json.dumps({'result': json.dumps([{'id': 900 + args['issue_number'], 'body': 'x', 'user': {'login': 'a'}}])})
    if args['issue_number'] == 8:
        raise RuntimeError('the App is away')
    if args['issue_number'] not in issues:
        return json.dumps({'error': 'Not Found'})
    return json.dumps({'result': json.dumps(issues[args['issue_number']])})
def entry(name):
    if now.get('no_read') or not any(name == prefixed(one, 'issue_read') for one in servers):
        return None
    return types.SimpleNamespace(handler=read)
def config(path):
    if now.get('no_config'):
        raise OSError('gone')
    return {'mcp_servers': servers}
stub('hermes_cli', profiles=stub('hermes_cli.profiles')); stub('hermes_cli.config', read_user_config_raw=config)
stub('hermes_constants', get_hermes_home=lambda: pathlib.Path('/x/ag-' + 'a' * 32)); stub('utils')
stub('tools'); stub('tools.mcp'); stub('tools.mcp.schema', mcp_prefixed_tool_name=prefixed)
stub('tools.registry', registry=types.SimpleNamespace(get_entry=entry, get_toolset_for_tool=lambda tool: 'mcp'))
stub('agent'); stub('agent.subagent_lifecycle', get_active_subagent_parent=lambda: types.SimpleNamespace(platform=now.get('platform', 'tui')))
def mode():
    written = now.get('mode', 'smart')
    return 'off' if written is False else written if written in ('manual', 'smart', 'off') else 'manual'
stub('approval', context=stub('approval.context', get_current_session_key=lambda default='': 'key', _get_approval_mode=mode,
         _get_approval_config=lambda: {'mode': now.get('mode', 'smart')}, _is_unattended_platform_approval_context=lambda: False,
         _get_unattended_approval_mode=lambda: 'approve'),
     gate=stub('approval.gate', _unattended_contexts=lambda: now.get('unattended', []), approve_session=lambda *a: None,
         _bypass_honoured=lambda how: how == 'off' or bool(now.get('yolo'))),
     preapproved=stub('approval.preapproved', is_active=lambda key: bool(now.get('preapproved'))))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
module.agent_plugins.toolsets = lambda: set()
module.reports._ask = lambda texts, profile: {'found': []}
said = []
for server, tool, args, turn in rows:
    now.clear(); now.update(turn); reads.clear()
    answer = module._pre_tool_call(tool_name=prefixed(server, tool), args=args, session_id='s')
    said.append([answer, len(reads)])
told = {}
for place in ('tui', 'cli', 'desktop', 'kanban', 'cron', 'api_server', 'webhook', 'subagent'):
    told[place] = [bool(module.builds.TOLD in module._where(place))]
for one in ('github', 'our work', 'x' * 60):
    del servers[one]
told['tui'].append(module.builds.TOLD in module._where('tui'))
print(json.dumps({'said': said, 'told': told}))
`;
/** @param {[string,string,any,any?][]} rows */
function hook(rows) {
 const ran=spawnSync('python3',['-c',script,'lib/engine/gtmworks-plugin',JSON.stringify(rows.map(([server,tool,args,turn={}])=>[server,tool,args,turn]))],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 return JSON.parse(ran.stdout);
}
const on=(issue_number,more={})=>({owner:'shop',repo:'site',issue_number,...more});
const update=(issue_number,more)=>on(issue_number,{method:'update',...more});
const label=['ready-for-agent'];
/** Each row: what it is, the call, and what becomes of it: let go (null), asked as this act, or refused in these words.
 * @param {[string,[string,string,any,any?],any][]} rows */
function table(rows) {
 const {said}=hook(rows.map(([,call])=>call));
 rows.forEach(([what,call,want],at)=>{
  const [answer]=said[at];
  if(want===null) return assert.equal(answer,null,`${what}: ${JSON.stringify(answer)}`);
  if(want instanceof RegExp) { assert.equal(answer?.action,'block',what); assert.match(answer.message,/^Nothing was sent\. /,what); return assert.match(answer.message,want,what); }
  assert.equal(answer?.action,'approve',`${what}: ${JSON.stringify(answer)}`);
  assert.match(answer.rule_key,/^gtmworks-build:[0-9a-f-]{36}$/,what);
  const build=buildOf({description:answer.message,command:`<${call[1]}> (plugin approval rule)`});
  assert.deepEqual([build?.act,build?.repository,build?.number],[want,'shop/site',Number(call[2].issue_number??call[2].parent_issue_number)],what);
 });
 return said;
}

test('an issue without the label is opened, edited and commented on with nobody asked, in any repository and any kind of Run',()=>{
 const write=[['issue_write',{owner:'shop',repo:'site',method:'create',title:'x',body:'y',labels:['bug']}],['create_issue',{owner:'other',repo:'api',title:'x'}],
  ['issue_write',update(1,{title:'x',body:'y',labels:['bug']})],['add_issue_comment',on(1,{body:'x'})],['sub_issue_write',on(1,{method:'add',sub_issue_id:77})],
  ['issue_write',{owner:'shop',repo:'site',method:'create',title:'x',parent_issue_number:1}],['update_issue_body',on(1,{body:'x'})],
  ['update_issue_comment',on(1,{comment_id:901,body:'x'})],['issue_write',update(5,{state:'open'})],['issue_write',update(1,{assignees:['nour']})]];
 table(write.flatMap(([tool,args])=>[{},{platform:'cron',unattended:[1]},{platform:'webhook',unattended:[1]},{platform:'subagent'},{mode:'off'}].map(turn=>
  /** @type {any} */([`${tool} ${JSON.stringify(turn)}`,['github',tool,args,turn],null]))));
});

test('the label put on an issue that is there waits for a press, however the call is written and whatever the App is called',()=>{
 table([
  ['a list',['github','issue_write',update(1,{labels:['bug',...label]})],'label'],
  ['another letter case',['github','issue_write',update(1,{labels:[' Ready-For-Agent ']})],'label'],
  ['a list sent as JSON text',['github','issue_write',update('1',{labels:'["bug","ready-for-agent"]'})],'label'],
  ['objects as JSON text',['github','update_issue_labels',on(1,{labels:'[{"name":"READY-for-agent"}]'})],'label'],
  ['words with commas',['github','update_issue_labels',on(1,{labels:'bug, ready-for-agent'})],'label'],
  ['an App named otherwise',['our work','issue_write',update(1,{labels:label})],'label'],
  ['an App whose name the Engine cuts',['x'.repeat(60),'update_issue_labels',on(1,{labels:label})],'label'],
  ['a tool this check has no name for',['github','tag_issue',on(1,{labels:label})],'label'],
  ['a Team chat',['github','issue_write',update(1,{labels:label}),{platform:'desktop'}],'label'],
  ['a Team chat made before Hermes v1',['github','issue_write',update(1,{labels:label}),{platform:'cli'}],'label'],
  ['an issue whose labels are not said',['github','issue_write',update(6,{labels:label})],'label'],
  ['each mode that asks a person',['github','issue_write',update(1,{labels:label}),{mode:'manual'}],'label'],
  ['no mode written',['github','issue_write',update(1,{labels:label}),{mode:null}],'label'],
 ]);
});

test('on an issue that has the label, its words, a comment, a sub-issue and opening it again wait for a press; so does handing one to a coding agent',()=>{
 table([
  ['its title',['github','issue_write',update(2,{title:'x'})],'words'],
  ['its body',['github','issue_write',update(2,{body:'x',labels:['bug',...label]})],'words'],
  ['its body, the label taken off in the same call',['github','issue_write',update(2,{body:'x',labels:[]})],'words'],
  ['its body by a tool of its own',['github','update_issue_body',on(2,{body:'x'})],'words'],
  ['a comment',['github','add_issue_comment',on(2,{body:'x'})],'comment'],
  ['a comment changed',['github','update_issue_comment',on(2,{comment_id:902,body:'x'})],'comment'],
  ['a sub-issue added',['github','sub_issue_write',on(2,{method:'add',sub_issue_id:77})],'sub-issue'],
  ['a sub-issue removed',['github','remove_sub_issue',on(2,{sub_issue_id:77})],'sub-issue'],
  ['a new issue under it',['github','issue_write',{owner:'shop',repo:'site',method:'create',title:'x',parent_issue_number:2}],'sub-issue'],
  ['opened again',['github','issue_write',update(3,{state:'open'})],'reopen'],
  ['opened again by its status',['github','update_issue_status',on(3,{status:'In progress'})],'reopen'],
  ['an issue whose labels are not said',['github','add_issue_comment',on(6,{body:'x'})],'comment'],
  ['GitHub\'s coding agent',['github','assign_copilot_to_issue',on(1)],'coding-agent'],
  ['the same as an assignee',['github','issue_write',update(1,{assignees:['@Copilot']})],'coding-agent'],
  ['another coding agent there',['github','update_issue_assignees',on(1,{assignees:'["nour","some-code-agent[bot]"]'})],'coding-agent'],
 ]);
});

test('what is refused says what to do instead',()=>{
 const made={owner:'shop',repo:'site',method:'create',title:'x'};
 table([
  ['made with the label',['github','issue_write',{...made,labels:label}],/Make the issue first, without the label/],
  ['made with it, the method left out',['github','issue_write',{...made,method:undefined,labels:label}],/Make the issue first/],
  ['made with it by an older tool',['github','create_issue',{...made,labels:'["Ready-for-agent"]'}],/Make the issue first/],
  ['made with a coding agent on it',['github','issue_write',{...made,assignees:['copilot']}],/Make the issue first/],
  ['the label in the call that changes the words',['github','issue_write',update(1,{body:'x',labels:label})],/more than one thing/],
  ['two things a person must allow',['github','issue_write',update(3,{state:'open',body:'x'})],/more than one thing/],
  ['the label made',['github','label_write',{owner:'shop',repo:'site',method:'create',name:'Ready-for-agent'}],/not made, renamed or deleted/],
  ['the label deleted',['github','label_write',{owner:'shop',repo:'site',method:'delete',name:'ready-for-agent'}],/not made, renamed or deleted/],
  ['another label renamed to it',['github','label_write',{owner:'shop',repo:'site',method:'update',name:'bug',new_name:'ready-for-agent'}],/not made, renamed or deleted/],
  ['an issue that is not there',['github','issue_write',update(99,{labels:label})],/could not be read/],
  ['a comment on one that is not there',['github','add_issue_comment',on(99,{body:'x'})],/could not be read/],
  ['an App that does not answer',['github','add_issue_comment',on(8,{body:'x'})],/could not be read/],
  ['an App with no tool that reads one',['github','add_issue_comment',on(1,{body:'x'}),{no_read:true}],/could not be read/],
  ['an issue with no title',['github','add_issue_comment',on(7,{body:'x'})],/could not be read/],
  ['a call that names no issue',['github','issue_write',{owner:'shop',repo:'site',method:'update',labels:label}],/could not be read/],
  ['the label on something that is no issue',['github','update_pull_request',{owner:'shop',repo:'site',pullNumber:4,labels:label}],/could not be read/],
  ['a comment changed, its issue not named',['github','update_issue_comment',{owner:'shop',repo:'site',comment_id:902,body:'x'}],/which issue this comment is on/],
  ['a comment changed, another issue named',['github','update_issue_comment',on(1,{comment_id:902,body:'x'})],/which issue this comment is on/],
  ['a coding agent given work with no issue',['github','create_pull_request_with_copilot',{owner:'shop',repo:'site',title:'x',problem_statement:'y'}],/Open an issue for it/],
  ['the profile\'s Apps not read',['github','issue_write',update(1,{labels:label}),{no_config:true}],/could not check/],
  ['the same, a name the Engine cut',['x'.repeat(60),'update_issue_labels',on(1,{labels:label}),{no_config:true}],/could not check/],
 ]);
});

test('where nobody can answer it is refused at once, whatever the settings say, and a setting that would let it through is named',()=>{
 const calls=[['issue_write',update(1,{labels:label})],['add_issue_comment',on(2,{body:'x'})],['assign_copilot_to_issue',on(1)]];
 const turns=[[{platform:'cron',unattended:[1]},/nobody can allow it here/],[{platform:'cron',unattended:[1],mode:'off'},/nobody can allow it here/],[{platform:'kanban'},/nobody can allow it here/],
  [{platform:'webhook',unattended:[1]},/nobody can allow it here/],[{platform:'api_server',unattended:[1]},/nobody can allow it here/],[{platform:'cli',unattended:[1]},/nobody can allow it here/],[{platform:''},/nobody can allow it here/],
  [{platform:'subagent'},/a helper cannot ask/],[{mode:'off'},/approvals\.mode .*How it asks before a risky step/],[{mode:false},/approvals\.mode/],[{yolo:true},/approvals\.mode/],
  [{preapproved:true},/\/approvals preapproved/],[{mode:'sometimes'},/approvals\.mode is set to "sometimes"/],[{mode:true},/approvals\.mode is set to "True"/]];
 table(calls.flatMap(([tool,args])=>turns.map(([turn,want])=>/** @type {any} */([`${tool} ${JSON.stringify(turn)}`,['github',tool,args,turn],want]))));
});

test('taking the label off, closing, reading, and an App that is not GitHub\'s go as they are, and the issue is not read for them',()=>{
 const said=table([
  ['the label taken off',['github','issue_write',update(2,{labels:['bug']})],null],
  ['taken off by a tool of its own',['github','remove_issue_label',on(2,{label:'ready-for-agent'})],null],
  ['closed',['github','issue_write',update(2,{state:'closed',state_reason:'completed'})],null],
  ['closed by its status',['github','update_issue_status',on(2,{status:'Not planned'})],null],
  ['a milestone',['github','issue_write',update(2,{milestone:3})],null],
  ['a reaction',['github','add_issue_comment',on(2,{reaction:'eyes'})],null],
  ['sub-issues put in another order',['github','sub_issue_write',on(2,{method:'reprioritize',sub_issue_id:7,after_id:8})],null],
  ['another label made',['github','label_write',{owner:'shop',repo:'site',method:'create',name:'bug'}],null],
  ['a read',['github','issue_read',on(2,{method:'get'})],null],['a list',['github','list_issues',{owner:'shop',repo:'site',labels:label}],null],['a search',['github','search_issues',{query:'label:ready-for-agent'}],null],
  ['a pull request',['github','create_pull_request',{owner:'shop',repo:'site',title:'x',body:'y'}],null],
  ['another App',['tracker','issue_write',update(2,{labels:label,body:'x'})],null],['another App\'s new issue',['tracker','create_issue',{owner:'shop',repo:'site',labels:label}],null],
 ]);
 for(const [,reads] of said) assert.equal(reads,0);
});

test('gtmworks\'s own repository keeps its rule: no report carries the label, and nobody is asked',()=>{
 const {said}=hook([['github','issue_write',{owner,repo:'gtmworks',method:'update',issue_number:2,labels:label}]]);
 assert.equal(said[0][0].action,'block'); assert.match(said[0][0].message,/so no report carries it/); assert.equal(said[0][1],0);
});

test('a call on another repository that only names gtmworks\'s own, in its words or its parent, waits for a press like any other',()=>{
 const ours=`${owner}/gtmworks`;
 table([
  ['its title',['github','issue_write',update(2,{title:ours,body:'x'})],'words'],
  ['its address as the body',['github','issue_write',update(2,{body:`https://github.com/${ours}`})],'words'],
  ['a comment',['github','add_issue_comment',on(2,{body:ours})],'comment'],
  ['an argument GitHub does not know',['github','issue_write',update(2,{body:'x',about:ours})],'words'],
  ['the words for a coding agent',['github','assign_copilot_to_issue',on(1,{custom_instructions:ours})],'coding-agent'],
  ['the label with it',['github','issue_write',update(1,{labels:label,about:ours})],/ready-for-agent/],
  ['a Routine\'s',['github','issue_write',update(2,{title:ours}),{platform:'cron'}],/nobody can allow it here/],
  ['an issue of ours under one that has the label',['github','issue_write',{owner,repo:'gtmworks',method:'create',title:'x',body:'### What happened\nx\n### Steps to reproduce\ny',parent_owner:'shop',parent_repo:'site',parent_issue_number:2}],'sub-issue'],
 ]);
});

test('a title reaches the request as one line of plain words, and each request is its own',()=>{
 const {said}=hook([['github','issue_write',update(4,{labels:label})],['github','issue_write',update(4,{labels:label})]]);
 const [one,two]=said.map(([answer])=>answer);
 assert.equal(one.message,`gtmworks build: label\nshop/site#${4}\n[Allow once](https://x.example) **Allow** once`);
 assert.notEqual(one.rule_key,two.rule_key);
});

test('only an Agent with the GitHub App, in a chat a person reads, is told how a build is asked for',()=>{
 const {told}=hook([]);
 assert.deepEqual(told,{tui:[true,false],cli:[true],desktop:[true],kanban:[false],cron:[false],api_server:[false],webhook:[false],subagent:[false]});
});
