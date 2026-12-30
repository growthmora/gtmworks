import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { owner } from '../lib/repository.mjs';

// #4561: an Agent reports a fault on gtmworks's own public repository with its ordinary GitHub App, and the plugin's
// pre_tool_call hook asks gtmworks's server what is private in it before the call leaves. The plugin's own Python over a
// stand-in for that server; nothing here reaches GitHub.
const script=String.raw`
import importlib.util, json, pathlib, sys, types
plugin = pathlib.Path(sys.argv[1])
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
stub('hermes_cli', profiles=stub('hermes_cli.profiles'))
stub('hermes_cli.config', read_user_config_raw=lambda path: {'mcp_servers': {'github': {'url': 'https://api.githubcopilot' '.com/mcp/'}}})
stub('tools'); stub('tools.mcp'); stub('tools.mcp.schema', mcp_prefixed_tool_name=lambda server, tool: f'mcp__{server}__{tool}')
stub('hermes_constants', get_hermes_home=lambda: pathlib.Path('/x/ag-' + 'a' * 32))
stub('utils')
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
print(json.dumps([module._pre_tool_call(tool_name=tool, args=args, session_id='s') for tool, args in json.loads(sys.argv[2])]))
`;
/** @param {[string,any][]} calls @param {(texts:string[])=>[number,any]} answers */
async function hook(calls,answers) {
 const asked=[];
 const server=createServer(async(request,response)=>{
  let body=''; for await(const piece of request) body+=piece;
  asked.push({path:request.url,key:request.headers.authorization,profile:request.headers['x-gtmworks-profile'],texts:JSON.parse(body).texts});
  const [status,said]=answers(JSON.parse(body).texts);
  response.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(said));
 }).listen(0,'127.0.0.1');
 await once(server,'listening');
 try {
  const child=spawn('python3',['-c',script,'lib/engine/gtmworks-plugin',JSON.stringify(calls)],{env:{...process.env,no_proxy:'*',API_SERVER_KEY:'the-key',GTMWORKS_APP_ADDRESS:`http://127.0.0.1:${server.address().port}`}});
  let out='',err=''; child.stdout.on('data',piece=>{ out+=piece; }); child.stderr.on('data',piece=>{ err+=piece; });
  const [code]=await once(child,'close');
  assert.equal(code,0,err);
  return {said:JSON.parse(out),asked};
 } finally { server.close(); }
}
const here={owner,repo:'gtmworks'};
const body='### What happened\nThe button did nothing.\n\n### Steps to reproduce\n1. Press it';
const clean=()=>[200,{found:[],version:{kind:'release',name:'v1.2.3'}}];
const create={...here,method:'create',title:'The Send button does nothing',body,labels:['bug']};

test('a clean report goes, asked of gtmworks as this Agent, with the version that runs added once', async () => {
 const {said,asked}=await hook([
  ['mcp__github__issue_write',create],
  ['mcp__our_github__issue_write',{...create,owner:owner.toUpperCase(),body:`${body}\n\n### gtmworks version\nv1`}],
  ['mcp__github__add_issue_comment',{...here,issue_number:7,body:'It also happens on a phone.'}],
 ],clean);
 assert.deepEqual(said[0],{action:'modify',args:{body:`${body}\n\n### gtmworks version\nv1.2.3\n`}});
 assert.deepEqual(said.slice(2),[null]);
 assert.equal(asked.length,3);
 assert.deepEqual([asked[0].path,asked[0].key,asked[0].profile],['/api/agent-reports','Bearer the-key',`ag-${'a'.repeat(32)}`]);
 for(const text of [create.title,body,'bug']) assert.ok(asked[0].texts.includes(text));
 assert.ok(!asked[0].texts.includes(owner),'the repository\'s own name is no private thing');
});

test('a report that holds something private is refused in words that name it, a comment, an edit and any other write alike', async () => {
 const found=()=>[200,{found:[{kind:'member',words:'Nour'},{kind:'address'},{kind:'secret'}]}];
 const {said}=await hook([
  ['mcp__github__issue_write',create],['mcp__github__add_issue_comment',{...here,issue_number:7,body:'x'}],
  ['mcp__github__update_issue_comment',{...here,comment_id:7,body:'x'}],['mcp__github__issue_write',{...here,method:'update',issue_number:7,title:'x'}],
  ['mcp__github__create_or_update_file',{...here,path:'a.md',content:'x'}],
 ],found);
 for(const one of said) {
  assert.equal(one.action,'block');
  assert.match(one.message,/^Nothing was sent\. This repository is public, and what you wrote holds the name of a person here \("Nour"\), this gtmworks's own address, what looks like a key or a password\. Write it again/);
 }
});

test('ready-for-agent is refused on every write here, however it is written, and a report without the form\'s parts is told them; neither is asked of gtmworks', async () => {
 const {said,asked}=await hook([
  ['mcp__github__issue_write',{...create,labels:['bug','ready-for-agent']}],['mcp__github__issue_write',{...create,labels:[' Ready-For-Agent ']}],
  ['mcp__github__issue_write',{...here,method:'update',issue_number:7,labels:'bug, ready-for-agent'}],['mcp__github__update_issue_labels',{...here,issue_number:7,labels:[{name:'ready-for-agent'}]}],
  // A list written as its JSON text, which Hermes reads into the list after this check; and the repository in one word or a link.
  ['mcp__github__issue_write',{...create,labels:'["bug","ready-for-agent"]'}],['mcp__github__issue_write',{...create,labels:'[{"name":"Ready-for-agent"}]'}],
  ['mcp__other__create_issue',{repo:`${owner}/gtmworks`,labels:['ready-for-agent']}],['mcp__other__create_issue',{url:`https://github.com/${owner}/gtmworks.git`,labels:['ready-for-agent']}],
  ['mcp__github__issue_write',{...create,body:'It broke.'}],['mcp__github__create_issue',{...here,title:'x'}],
 ],clean);
 for(const one of said.slice(0,8)) { assert.equal(one.action,'block'); assert.match(one.message,/"ready-for-agent" starts a build/); }
 for(const one of said.slice(8)) { assert.equal(one.action,'block'); assert.match(one.message,/### What happened .*### Steps to reproduce/s); }
 assert.deepEqual(asked,[]);
});

test('a write of many files is checked whole, each text of it',async()=>{
 const files=Array.from({length:30},(_,at)=>({path:`docs/${at}.md`,content:`words ${at}`}));
 const {said,asked}=await hook([['mcp__github__push_files',{...here,branch:'x',message:'m',files}]],clean);
 assert.deepEqual(said,[null]);
 for(const file of files) assert.ok(asked[0].texts.includes(file.content));
});

test('a report gtmworks could not check is not sent', async () => {
 for(const answer of [[503,{error:'unavailable'}],[200,{}],[403,{error:'notAnAgent'}]]) {
  const {said}=await hook([['mcp__github__issue_write',create]],()=>answer);
  assert.equal(said[0].action,'block');
  assert.match(said[0].message,/^Nothing was sent\. gtmworks could not check it/);
 }
});

test('reading here, and any other repository or App, is left alone and asked of nobody', async () => {
 const {said,asked}=await hook([
  ['mcp__github__issue_read',{...here,method:'get',issue_number:7}],['mcp__github__list_issues',here],['mcp__github__search_issues',{...here,query:'Nour'}],['mcp__github__get_file_contents',{...here,path:'x'}],
  ['mcp__github__issue_write',{...create,repo:'shop'}],['mcp__github__issue_write',{...create,owner:'someone'}],
  // What starts a build on another repository is asked of a person (plugin-builds.test.mjs), never checked for private details.
  ['mcp__notion__create_page',{title:'Nour'}],['terminal',{command:'ls'}],
 ],clean);
 assert.deepEqual(said,Array(8).fill(null));
 assert.deepEqual(asked,[]);
});
