import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { planBoardServer } from '../addons/plan-board/app.mjs';
import { agentMentionsIn } from '../addons/plan-board/comments.mjs';
import { cameThroughGate } from '../addons/plan-board/contract.mjs';
import '../addons/plan-board/public/markdown.js';

// An Agent mentioned on a Plan card (#1384, spec #1365). The Add-on's side, without its database: who the gate says an
// Agent's request is, which routes such a request reaches (its three tools' alone), and how an Agent's mention is written
// and read. tests/plan-board-agent-mentions.spec.ts walks the whole through the gate, with the store, the worker and the
// Engine's plugin.
const key=randomBytes(32).toString('hex');
// The port the OS hands the server (#2150), so files running at once never take each other's.
let port;
const person='20000000-0000-0000-0000-000000000003', company='10000000-0000-0000-0000-000000000001';
const agent='30000000-0000-4000-8000-000000000001', mention='31000000-0000-4000-8000-000000000001';
const board='70000000-0000-4000-8000-000000000001';
const gate=(over={})=>Object.fromEntries(Object.entries({'x-gtmworks-gate':key,'x-gtmworks-person':person,'x-gtmworks-company':company,'x-gtmworks-role':'contributor',
 'x-gtmworks-language':'en','x-gtmworks-theme':'device','x-forwarded-prefix':'/c/rs-learning/plan/addon',...over}).filter(([,value])=>value!==undefined));
const asAgent=(over={})=>gate({'x-gtmworks-agent':agent,'x-gtmworks-mention':mention,...over});

/** What the store was asked, by whom. */
const asked=[];
const store={
 watch:()=>()=>{},
 boards:async()=>[],
 agentsFor:async by=>{ asked.push(['agentsFor',by]); return by.role==='guest'?[]:[{id:agent,name:'Writer',colour:'teal'}]; },
 agentCard:async(by,{board})=>{ asked.push(['agentCard',by,board]); return {card:{id:'c'}}; },
 agentMention:async(by,{board})=>{ asked.push(['agentMention',by,board]); return {board:'b'}; },
 contents:async(by,id)=>{ asked.push(['contents',by,id]); return {id,lists:[]}; },
 agentComment:async(by,body)=>{ asked.push(['agentComment',by,body]); return {id:'made'}; },
 make:async()=>{ throw new Error('an Agent makes no board'); },
};
let addon;
before(async()=>{ addon=planBoardServer({key,store}); await new Promise(resolve=>addon.listen(0,'127.0.0.1',resolve)); port=addon.address().port; });
after(()=>{ addon?.closeAllConnections(); addon?.close(); });
const ask=(path,headers,init={})=>fetch(`http://127.0.0.1:${port}${path}`,{headers,...init});

test('the gate passes an Agent acting for a Member as both their ids, never for a Guest or a visitor, and never half of it (#1384)',()=>{
 const at=cameThroughGate(asAgent({'x-gtmworks-agent':agent.toUpperCase()}),key);
 assert.equal(at?.person,person);
 assert.equal(at?.agent,agent);
 assert.equal(at?.mention,mention);
 assert.deepEqual([cameThroughGate(gate(),key)?.agent,cameThroughGate(gate(),key)?.mention],[null,null]);
 for(const [how,headers] of Object.entries({
  'an Agent without its mention':gate({'x-gtmworks-agent':agent}),
  'a mention without its Agent':gate({'x-gtmworks-mention':mention}),
  'an Agent that is no id':asAgent({'x-gtmworks-agent':'writer'}),
  'a Guest':asAgent({'x-gtmworks-role':'guest'}),
  'a visitor':asAgent({'x-gtmworks-role':'visitor','x-gtmworks-person':''}),
 })) assert.equal(cameThroughGate(headers,key),null,how);
});

test('an Agent\'s request reaches its three tools\' routes alone: every other route, a page, a socket\'s and a write among them, is the missing page (#1384)',async()=>{
 asked.length=0;
 assert.equal((await ask(`/api/agent/card?board=${board}`,asAgent())).status,200);
 assert.equal((await ask(`/api/agent/board?board=${board}`,asAgent())).status,200);
 const made=await ask('/api/agent/comments',{...asAgent(),'content-type':'application/json'},{method:'POST',body:JSON.stringify({body:'Done.'})});
 assert.equal(made.status,201);
 assert.deepEqual(asked.map(([what])=>what),['agentCard','agentMention','contents','agentComment']);
 // Each acts for the Member, as the Agent, in its mention.
 for(const [,by] of asked) assert.deepEqual([by.person,by.agent,by.mention,by.role],[person,agent,mention,'contributor']);
 assert.equal(asked[0][2],board);
 assert.equal(asked[2][2],'b');
 assert.deepEqual(asked[3][2],{body:'Done.'});
 asked.length=0;
 const json={...asAgent(),'content-type':'application/json'};
 for(const [method,path] of [['GET','/'],['GET',`/b/${board}`],['GET','/api/me'],['GET','/api/boards'],['GET','/api/me/agents'],['POST','/api/boards'],
  ['PATCH',`/api/cards/${board}`],['POST',`/api/cards/${board}/move`],['POST',`/api/cards/${board}/archive`],['PUT',`/api/cards/${board}/members/${person}`],
  ['POST',`/api/cards/${board}/comments`],['PATCH',`/api/comments/${board}`],['GET','/api/agent/elsewhere']]) {
  const answer=await ask(path,json,{method,body:method==='GET'?undefined:'{}'});
  assert.equal(answer.status,404,`${method} ${path}`);
 }
 assert.deepEqual(asked,[]);
});

test('a person\'s request reaches no tool of an Agent, and the Agents a person may mention are the store\'s, none for a Guest (#1384)',async()=>{
 asked.length=0;
 for(const path of ['/api/agent/card','/api/agent/board']) assert.equal((await ask(path,gate())).status,404,path);
 const json={...gate(),'content-type':'application/json'};
 assert.equal((await ask('/api/agent/comments',json,{method:'POST',body:'{"body":"x"}'})).status,404);
 assert.deepEqual(asked,[]);
 assert.deepEqual(await (await ask('/api/me/agents',gate())).json(),[{id:agent,name:'Writer',colour:'teal'}]);
 // A Viewer reads them as well: who may mention is the board's commenting setting, which the store holds.
 assert.equal((await ask('/api/me/agents',gate({'x-gtmworks-role':'viewer'}))).status,200);
 assert.deepEqual(await (await ask('/api/me/agents',gate({'x-gtmworks-role':'guest'}))).json(),[]);
});

test('an Agent\'s mention is written as a person\'s is, read back as the Agent, and kept by its id (#1384)',()=>{
 const { read, mentions } = /** @type {any} */(globalThis).planBoardMarkdown;
 assert.deepEqual(read(`Ask [@Writer](agent:${agent.toUpperCase()}) now`),[{kind:'paragraph',inline:[{kind:'text',text:'Ask '},{kind:'agent',agent,name:'Writer'},{kind:'text',text:' now'}]}]);
 assert.deepEqual(read('[@x](agent:nobody)'),[{kind:'paragraph',inline:[{kind:'text',text:'[@x](agent:nobody)'}]}]);
 // A person and an Agent of one name are each their own mention.
 const names={[person]:'Writer',[`agent:${agent}`]:'Writer'};
 const box=mentions(key=>names[key]);
 assert.equal(box.handle({id:person,name:'Writer'}),'Writer');
 assert.equal(box.handle({id:agent,name:'Writer',agent:true}),'Writer (2)');
 assert.equal(box.kept('@Writer and @Writer (2)'),`[@Writer](mention:${person}) and [@Writer](agent:${agent})`);
 assert.equal(mentions(key=>names[key]).written(`[@Writer](agent:${agent}) hi`),'@Writer hi');
 // The server reads the Agents a comment mentions, once each, and no person's mention as one.
 assert.deepEqual(agentMentionsIn(`[@W](agent:${agent}) [@W](agent:${agent.toUpperCase()}) [@P](mention:${person})`),[agent]);
 // One written as code, or escaped, is shown as text and mentions nobody: no Run starts for it.
 for(const written of [`\`[@W](agent:${agent})\``,`\`\`\`\n[@W](agent:${agent})\n\`\`\``,`\\[@W](agent:${agent})`])
  assert.deepEqual(agentMentionsIn(written),[],written);
});

// #3429: an update whose pinned Add-on did not start leaves the one before it running. An Agent's tool asks the Add-on's
// contract first, as a person's request does, and is refused 503 `planBoardUpdating` by one built with another, which is
// asked nothing else; once the Add-on answers this contract, the tool's request is passed on.
test('an Agent\'s tool is passed to no Add-on built with another contract (#3429)',async()=>{
 const was={address:process.env.PLAN_BOARD_ADDRESS,key:process.env.PLAN_BOARD_KEY};
 process.env.PLAN_BOARD_ADDRESS='http://plan-board-agent.test'; process.env.PLAN_BOARD_KEY=key;
 const { planBoardAgentAnswer }=await import('../lib/plan-board-agent.mjs');
 const { forgetContractAnswer }=await import('../lib/plan-board-contract.mjs');
 const { contractHash }=await import('../addons/plan-board/contract-hash.mjs');
 const run={person_id:person,company_id:company,role:'contributor',language:'en',theme:'device',slug:'rs-learning',agent_id:agent,mention};
 const db={rpc:async name=>({data:name==='plan_board_mention_granted'?[run]:[],error:null})};
 /** @type {string[]} */
 const fetched=[];
 let contract='0'.repeat(64);
 const fetching=async url=>{ const path=new URL(url).pathname; fetched.push(path); return path==='/contract'?new Response(contract):Response.json({card:{id:'c'}}); };
 const answer=()=>planBoardAgentAnswer(new Request(`http://app.test/api/plan-board/agent/card?board=${board}`,{headers:{authorization:`Bearer ${'a'.repeat(43)}`}}),
  {tool:['card'],query:new URLSearchParams({board}),db,fetching});
 try {
  forgetContractAnswer();
  const refused=await answer();
  assert.equal(refused.status,503);
  assert.deepEqual(await refused.json(),{error:'planBoardUpdating'});
  assert.deepEqual(fetched,['/contract'],'nothing but the contract is asked');
  forgetContractAnswer(); contract=contractHash; fetched.length=0;
  const passed=await answer();
  assert.equal(passed.status,200);
  assert.deepEqual(fetched,['/contract','/api/agent/card']);
 } finally {
  forgetContractAnswer();
  for(const [name,value] of [['PLAN_BOARD_ADDRESS',was.address],['PLAN_BOARD_KEY',was.key]]) { if(value===undefined) delete process.env[name]; else process.env[name]=value; }
 }
});
