import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { registerHooks, createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';

// #3903: every act on a Conversation is open to its owner and to a Company Administrator, and refused to a Manager, a
// Contributor and a Viewer who are not its owner. The routes and server actions run with the real gate libraries, their
// database and Engine replaced by the test's own: the routes list what each person may do, the database holds the same
// owner-or-Administrator clause, and the Engine answers every act as its holder would.
const root=process.cwd();
const engineStub=`
export const agentEngine=async()=>globalThis.__act.agentEngine();
export const companyEngine=async()=>null;
export const inReadScope=work=>work();
export const sendOpening=(_c,fn)=>Promise.resolve().then(fn);
export const turnSettled=async()=>null;
export const openTurn=(c)=>globalThis.__act.openTurns.get(c)??null;
export const stoppableTurn=(c)=>globalThis.__act.openTurns.get(c)??null;
export const heldSession=()=>null;
export const standingWork=async()=>false;
export const turnsWriter=()=>undefined; export const claimTurns=()=>()=>{};
export const leaveBox=async()=>'answered';
export const giveSignIn=async()=>({state:'given'});
export const armRetry=()=>({turn:'run-retry',at:Date.now()+1000});
export const askedTurn=({conversation,turn,request})=>globalThis.__act.askedTurn?.({conversation,turn,request})??null;
export const cancelScheduledRetry=()=>{};
export const steeredBefore=()=>false;
export const answerTurn=async()=>'answered';
export const chooseTurn=async()=>'answered';
export const followTurns=async function*(){};
export const turnEvents=()=>[];
export const workSegments=(raw)=>{
 if(raw===undefined||raw==='') return [];
 if(typeof raw!=='string'||raw.length>512||raw.split('/').length>8) return null;
 const parts=raw.split('/');
 return parts.every(part=>/^[A-Za-z0-9][\\w.-]{0,63}$/.test(part))?parts:null;
};
`;
const stubs=new Map(Object.entries({
 'lib/engine/handle.mjs':engineStub,
 'lib/supabase.ts':`export const supabase=async()=>globalThis.__act.db;`,
 'lib/supabase-config.ts':`export const supabaseConfig={url:'http://db.test',anonKey:'anon'};`,
 'lib/route-permissions.mjs':`
  export const routeAllowed=(_db,file,method,company,person)=>globalThis.__act.routeAllowed(file,method,company,person);
  export const routePermission=async(_db,file,method,company,person)=>(await globalThis.__act.routeAllowed(file,method,company,person))?'allowed':'denied';
  export const actionAllowed=async()=>globalThis.__act.actionAllowed?.()??true;`,
 'lib/app-origin.mjs':`export const crossSiteWrite=()=>false;`,
 'lib/agent-events.mjs':`export const eventAddress=(agent,name)=>'https://app.example.test/api/agent-events/'+agent+'/'+name;`,
 'lib/diagnostics.mjs':`export const withActionLog=(_name,fn)=>fn; export const logActionFailure=()=>{}; export const messageSentLine=()=>'';`,
 'lib/provider-models.mjs':`
  export const serverAccessReader=async()=>null;
  export const providerSwitchOff=async()=>false;
  export const modelOffered=()=>false;
  export const readModelAccess=async()=>({entries:[]});
  export const offeredModels=()=>[];`,
 'lib/agent-seers.mjs':`export const teamMembers=async()=>[];`,
 'lib/fallback-model.mjs':`export const logFallbackMove=async()=>{}; export const logTurnFallback=async()=>{};`,
 'lib/conversation-messages.ts':`
  export const isReplyRow=(message,row)=>Number(message?.id)===Number(row);
  export const textOf=(content)=>typeof content==='string'?content:Array.isArray(content)?content.map(part=>typeof part==='string'?part:String(part?.text??'')).join(''):'';
  export const idOf=(message)=>Number(message?.id??0);
  export const conversationMessagesPage=async()=>globalThis.__act.page??{state:'found',messages:[],nextOffset:0,hasMore:false};
  export const conversationUsage=async()=>({input:1,output:2});
  export const pageMessages=(messages)=>messages.map(message=>({id:Number(message.id??0),row:Number(message.id??0),
   author:message.role==='assistant'?'agent':'person',body:typeof message.content==='string'?message.content:'',created_at:'2026-12-21T00:00:00Z'}));`,
 'lib/conversation-messages/files.ts':`export const readConversationFile=async()=>({state:'missing'});`,
 'lib/conversation-list.ts':`
  export const noteSession=()=>{};
  export const sessionFor=async()=>({title:'Conversation title',preview:'Hello',archived:globalThis.__act.archived===true});
  export const listedSessions=async()=>new Map([['sess',{title:'Conversation title',preview:'Hello',parent:null,started:null}]]);`,
 'lib/conversation-links.mjs':`
  export const linkable=()=>false;
  export const linkedAgain=async()=>({state:'ok',refs:[]});
  export const linkedChatLines=async()=>({state:'ok',lines:[]});`,
 'lib/conversation-live.mjs':`
  export const liveAskingOf=(turn,ask)=>ask.kind==='permission'
   ?{kind:'permission',run:turn,id:ask.id,description:ask.description??'Run a tool',command:ask.command??'ls',choices:ask.choices??['once','deny']}
   :{kind:'question',run:turn,id:ask.id,text:'Which?',choices:ask.choices??['Yes','No'],multiple:false};`,
 'lib/i18n.mjs':`export const i18n=()=>({locale:'en-US',t:k=>k}); export const messages={}; export const locale='en-US';`,
 'lib/message-reactions.mjs':`
  export const reactions=[]; export const isReaction=(v)=>['good','notRight','love','done','looking','idea'].includes(v);
  export const emojiOf=(r)=>({good:'👍',notRight:'👎',love:'❤️',done:'✅',looking:'👀',idea:'💡'})[r]??'';
  export const rowReactions=()=>null;`,
 'lib/carried-check.mjs':`export const carriedJsonChars=0; export const carriedAsked=()=>[]; export const carriedFor=async()=>({state:'ok',carries:[]});`,
 'lib/outside-assistant.mjs':`export const assistantMarkRefusal='conversationAssistantMarkRefused'; export const assistantMarkWords=()=>false;`,
}));
const nextServer=createRequire(import.meta.url).resolve('next/server');
const externalStubs=new Map(Object.entries({
 'next/server':`
  import { createRequire } from 'node:module';
  const actual=createRequire(${JSON.stringify(nextServer)})(${JSON.stringify(nextServer)});
  export const NextRequest=actual.NextRequest;
  export const NextResponse=actual.NextResponse;
  export const after=()=>{};
  export default actual;`,
 '@supabase/supabase-js':`export const createClient=()=>globalThis.__act.service;`,
 '@supabase/ssr':`export const createBrowserClient=()=>({}); export const createServerClient=()=>({});`,
}));
const virtualOf=key=>`gtmworks-stub:${encodeURIComponent(key)}`;
registerHooks({
 resolve(specifier,context,nextResolve) {
  if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
  if(externalStubs.has(specifier)) return {url:virtualOf(`external:${specifier}`),shortCircuit:true};
  if(specifier.startsWith('@/')) {
   const base=path.join(root,specifier.slice(2));
   for(const suffix of ['', '.ts', '.tsx', '.mjs', '.js', '.json']) {
    const candidate=base+suffix;
    if(existsSync(candidate)&&statSync(candidate).isFile()) {
     const rel=path.relative(root,candidate);
     if(stubs.has(rel)) return {url:virtualOf(rel),shortCircuit:true};
     return {url:pathToFileURL(candidate).href,shortCircuit:true};
    }
   }
  }
  if(specifier.startsWith('.')&&!path.extname(specifier)&&context.parentURL?.startsWith('file:')) {
   const base=path.resolve(path.dirname(fileURLToPath(context.parentURL)),specifier);
   for(const suffix of ['.ts','.tsx','.mjs','.js']) {
    const candidate=base+suffix;
    if(existsSync(candidate)&&statSync(candidate).isFile()) {
     const rel=path.relative(root,candidate);
     if(stubs.has(rel)) return {url:virtualOf(rel),shortCircuit:true};
     return {url:pathToFileURL(candidate).href,shortCircuit:true};
    }
   }
  }
  const resolved=nextResolve(specifier,context);
  if(resolved.url.startsWith('file:')) {
   const rel=path.relative(root,fileURLToPath(resolved.url));
   if(stubs.has(rel)) return {url:virtualOf(rel),shortCircuit:true};
  }
  return resolved;
 },
 load(url,context,nextLoad) {
  if(url.startsWith('gtmworks-stub:')) {
   const key=decodeURIComponent(url.slice('gtmworks-stub:'.length));
   if(key.startsWith('external:')) return {format:'module',source:externalStubs.get(key.slice(9)),shortCircuit:true};
   return {format:'module',source:stubs.get(key),shortCircuit:true};
  }
  if(url.startsWith('file:')) {
   const file=fileURLToPath(url);
   if(file.endsWith('.ts')||file.endsWith('.tsx')) {
    const compiled=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,esModuleInterop:true,isolatedModules:true}});
    return {format:'module',source:compiled.outputText,shortCircuit:true};
   }
   if(file.endsWith('.json')) return {format:'module',source:`export default ${readFileSync(file,'utf8')};`,shortCircuit:true};
  }
  return nextLoad(url,context);
 },
});

const { NextRequest } = await import('next/server');
const conversations=await import('../app/api/conversations/route.ts');
const commands=await import('../app/api/conversation-commands/route.ts');
const actions=await import('../app/conversation-archive-actions.ts');

const company='10000000-0000-4000-8000-000000000390';
const agent='a3903000-0000-4000-8000-000000000001';
const member='20000000-0000-4000-8000-000000000001';
const admin='20000000-0000-4000-8000-000000000002';
const manager='20000000-0000-4000-8000-000000000003';
const contributor='20000000-0000-4000-8000-000000000004';
const viewer='20000000-0000-4000-8000-000000000005';
const conversation='c3903000-0000-4000-8000-000000000001';
const branch='c3903000-0000-4000-8000-000000000002';
const roles={[member]:'contributor',[admin]:'owner',[manager]:'manager',[contributor]:'contributor',[viewer]:'viewer'};
const actors=[
 {name:'its owner',person:member,allowed:true},
 {name:'an Administrator',person:admin,allowed:true},
 {name:'a Manager',person:manager,allowed:false},
 {name:'a Contributor',person:contributor,allowed:false},
 {name:'a Viewer',person:viewer,allowed:false},
];

let act;
function fresh(actor) {
 const openTurns=new Map();
 const calls=[];
 const sends=[];
 const row={id:conversation,company_id:company,person_id:member,agent_id:agent,agent_name:'Lead',hermes_session_id:'sess',
  lead_opening:false,created_at:'2026-12-20T10:00:00Z',archived_at:null};
 const rows={conversations:[row],members:[{company_id:company,person_id:actor,role:roles[actor],removed_at:null}],
  hermes_agents:[{id:agent,company_id:company,connection_id:'conn-1',name:'Lead',profile:'co-x',is_default:true}],
  people:[{id:actor,name:roles[actor]==='owner'?'Omar':'Mona',photo:null}],companies:[{id:company,name:'RS Learning'}]};
 const filtered=(table,filters)=>{
  const source=rows[table]??[];
  return source.filter(item=>filters.every(([op,key,value])=>{
   if(op==='eq') return item[key]===value;
   if(op==='is') return value===null?item[key]===null||item[key]===undefined:item[key]===value;
   if(op==='in') return value.includes(item[key]);
   if(op==='not-null') return item[key]!==null&&item[key]!==undefined;
   return true;
  }));
 };
 const from=(table)=>{
  const filters=[]; const chain={
   select:()=>chain,
   eq:(key,value)=>{filters.push(['eq',key,value]);return chain;},
   is:(key,value)=>{filters.push(['is',key,value]);return chain;},
   in:(key,values)=>{filters.push(['in',key,values]);return chain;},
   not:(key,op,value)=>{if(op==='is'&&value===null) filters.push(['not-null',key,value]);return chain;},
   order:()=>chain,range:()=>chain,limit:()=>chain,
   maybeSingle:async()=>({data:filtered(table,filters)[0]??null,error:null}),
   single:async()=>({data:filtered(table,filters)[0]??null,error:null}),
   then:(resolve,reject)=>Promise.resolve({data:filtered(table,filters),error:null}).then(resolve,reject),
  };
  return chain;
 };
 const isAdmin=()=>roles[actor]==='owner';
 const isOwnerOf=()=>row.person_id===actor;
 const engine={
  profile:'co-x',
  files:{
   download:async({name})=>({state:'found',name,type:'text/plain',size:5,body:new TextEncoder().encode('notes')}),
   list:async()=>({state:'found',entries:[]}),
  },
  models:{read:async()=>({state:'found',models:[]}),own:async()=>({state:'found',held:true,current:null,at:performance.now()})},
  plugin:{markOwner:async()=>({state:'marked'}),forgetOwnerSession:async()=>({state:'forgotten'})},
  sessions:{
   files:async()=>act.session??{state:'found',whole:true,messages:[{id:1,role:'user',content:'Hello',timestamp:1},{id:2,role:'assistant',content:'Hi',timestamp:2}]},
   mark:async()=> 'marked',
   title:async()=> 'marked',
   delete:async()=> 'deleted',
   list:async()=>({state:'found',sessions:[{title:'Conversation title'}]}),
   find:async()=>({state:'found',message:{id:2,role:'assistant',content:'Hi'}}),
  },
  turns:{
   open:async({session='sess'}={})=>({state:'open',session}),
   send:async(input)=>{sends.push(input); await input.onRow?.(12); return act.queued?{state:'queued',turn:'run-q',row:14}:{state:'started',turn:'run-1',row:12};},
   rerun:async(input)=>{sends.push(input); return {state:'started',turn:'run-rerun',row:13};},
   stop:async()=> 'stopped',
   steer:async()=>({state:'steered',steer:'steer-1'}),
   attach:async({name})=>({state:'attached',ref:`@file:${name}`}),
   detach:async()=>null,
   branch:async({count})=>{ act.carried=count; return {state:'branched',session:'sess-branch'}; },
   react:async()=>({state:'reacted',reactions:[]}),
   commands:async()=>({state:'read',catalogue:{commands:[{name:'/whoami',description:'Who you are'}],aliases:{},skills:[],plugins:[]}}),
   command:async()=>({state:'output',output:'You are an Administrator'}),
  },
 };
 const engineTarget=()=>({state:'found',agent:{id:agent,name:'Lead',profile:'co-x'},engine});
 const rpc=async(name,args)=>{
  calls.push({name,args});
  if(name==='is_company_owner') return {data:isAdmin(),error:null};
  if(name==='conversation_can_write') return {data:roles[actor]!=='viewer',error:null};
  if(name==='start_engine_conversation') {
   if(roles[actor]==='viewer') return {data:null,error:{code:'42501'}};
   if(!isOwnerOf()&&!isAdmin()) return {data:null,error:{code:'P0002'}};
   return {data:{state:'engine',agent:args.agent??agent,session:'sess',note:null,owner:isAdmin(),made:false},error:null};
  }
  if(name==='permission_choices') return {data:['once','session','always','deny'],error:null};
  if(name==='begin_permission_delivery') return {data:new Date(Date.now()+60000).toISOString(),error:null};
  if(name==='end_permission_delivery'||name==='record_permission_allowed'||name==='log_conversations_archived'||
     name==='pin_conversations'||name==='record_conversation_writer') return {data:null,error:null};
  if(name==='hold_conversation_session') return {data:true,error:null};
  if(name==='conversation_deletable') return {data:isOwnerOf()||isAdmin(),error:null};
  if(name==='delete_conversation') return {data:isOwnerOf()||isAdmin(),error:null};
  if(name==='branch_conversation_row') return {data:args.conversation,error:null};
  return {data:null,error:null};
 };
 act={
  actor,roles,openTurns,calls,sends,row,queued:false,page:null,
  db:{
   auth:{getUser:async()=>({data:{user:{id:actor}}})},
   from,rpc,
  },
  service:{rpc},
  agentEngine:async()=>engineTarget(),
  routeAllowed:(file,method,com,person)=>{
   if(roles[person]==='viewer') return false;
   return true;
  },
  actionAllowed:()=>true,
  askedTurn:()=>null,
 };
 globalThis.__act=act;
 return act;
}
const postConversations=(body)=>conversations.POST(new NextRequest('http://app.test/api/conversations',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));
const postCommands=(body)=>commands.POST(new NextRequest('http://app.test/api/conversation-commands',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));
const multipart=(fields,file)=>{
 const boundary='----gtmworks-admin-acts';
 const parts=[];
 for(const [name,value] of Object.entries(fields)) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
 if(file) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n${file.body}\r\n`));
 parts.push(Buffer.from(`--${boundary}--\r\n`));
 const body=Buffer.concat(parts);
 return {body,headers:{'content-type':`multipart/form-data; boundary=${boundary}`,'content-length':String(body.length)}};
};

test('send (with files and an "@" reference) and the queue are the owner\'s and an Administrator\'s, and refused to the others',async()=>{
 for(const actor of actors) {
  act=fresh(actor.person);
  const sendKey=randomUUID();
  const multipartBody=multipart({company,conversation,sendKey,message:'Please read @file:notes.txt'},{name:'notes.txt',type:'text/plain',body:'Notes'});
  const response=await conversations.POST(new NextRequest('http://app.test/api/conversations',{method:'POST',headers:multipartBody.headers,body:multipartBody.body}));
  const answer=await response.json();
  if(actor.allowed) {
   assert.equal(response.status,200,`${actor.name} sends with a file and a reference: ${JSON.stringify(answer)}`);
   assert.equal(answer.state,undefined);
   assert.equal(answer.engine,true);
   assert.equal(act.sends.length,1);
   assert.match(act.sends[0].text,/@file:notes\.txt/);
  } else {
   assert.ok([403,404].includes(response.status),`${actor.name} is refused a send: ${JSON.stringify(answer)}`);
   assert.deepEqual(Object.keys(answer),['error']);
   assert.equal(act.sends.length,0,'nothing reaches the Engine');
  }
  // The Engine's queue: a message sent while its Turn runs waits as the person's next Turn.
  if(actor.allowed) {
   act.queued=true;
   const queuedKey=randomUUID();
   const queued=await postConversations({company,conversation,sendKey:queuedKey,message:'A queued message'});
   const queuedAnswer=await queued.json();
   assert.equal(queued.status,200,`${actor.name} queues a message: ${JSON.stringify(queuedAnswer)}`);
   assert.equal(queuedAnswer.queued,true);
   assert.equal(act.sends.length,2);
  }
 }
});

// #4565: a press on a button of a page the Agent made.
test('a press goes as the presser\'s message under its own mark, and one too long, with a file, or on a chat that is closed or whose Agent is gone sends nothing',async()=>{
 const press=(more={})=>postConversations({company,conversation,sendKey:randomUUID(),message:'Pick B',pressed:'plan.html',...more});
 for(const actor of actors) {
  act=fresh(actor.person); const done=await press();
  assert.equal(done.status===200,actor.allowed,`${actor.name}: ${JSON.stringify(await done.json())}`);
  assert.deepEqual(act.sends.map(sent=>[sent.text,sent.words]),actor.allowed?[['[pressed on plan.html]\nPick B','Pick B']]:[]);
 }
 act=fresh(member);
 const refused=async(more,status,error)=>{ const done=await press(more); assert.deepEqual([done.status,(await done.json()).error],[status,error],JSON.stringify(more)); assert.equal(act.sends.length,0); assert.equal(act.calls.some(call=>call.name==='start_engine_conversation'),false); };
 await refused({message:'x'.repeat(501)},400,'pagePressTooLong');
 await refused({message:' '},400,'pagePressEmpty');
 await refused({links:['https://a.example/x']},400,'conversationFailed');
 await refused({pressed:{page:'x'}},400,'conversationFailed');
 await refused({conversation:'c3903000-0000-4000-8000-000000000009'},404,'pagePressChatGone');
 act.archived=true; await refused({},409,'pagePressArchived'); act.archived=false;
 // Another tab's Turn runs: the press waits in the queue, and that Turn's mark is not touched.
 act.openTurns.set(conversation,'run-1'); await refused({idle:true},409,'queueBusy'); act.openTurns.clear();
 act.row.agent_id=null; await refused({},409,'pagePressAgentGone');
});

test('a press asked again, by Try again or Regenerate, is a press still, and one edited is the person\'s own words',async()=>{
 act=fresh(member);
 act.page={state:'found',messages:[{id:4,row:4,author:'person',body:'Pick B',pressed:'plan.html',created_at:'2026-12-21T00:00:00Z'}],nextOffset:0,hasMore:false};
 assert.equal((await postConversations({company,conversation,sendKey:randomUUID(),message:'Pick B',messageId:4,rerun:true})).status,200);
 assert.equal((await postConversations({company,conversation,sendKey:randomUUID(),row:4,intent:'regenerate'})).status,200);
 assert.equal((await postConversations({company,conversation,sendKey:randomUUID(),row:4,intent:'edit',message:'Pick C'})).status,200);
 assert.deepEqual(act.sends.map(sent=>sent.text),['[pressed on plan.html]\nPick B','[pressed on plan.html]\nPick B','Pick C']);
});

test('steer, stop, answering a question and deciding a Permission request are the owner\'s and an Administrator\'s, and refused to the others',async()=>{
 for(const actor of actors) {
  act=fresh(actor.person);
  act.openTurns.set(conversation,'run-1');
  if(actor.allowed) {
   const stop=await postConversations({company,conversation,intent:'stop',run:'run-1'});
   assert.equal(stop.status,200,`${actor.name} stops ${JSON.stringify(await stop.clone().json())}`);
   assert.equal((await stop.json()).stopped,true);
   const steer=await postConversations({company,conversation,intent:'steer',run:'run-1',text:'Focus on the launch'});
   assert.equal(steer.status,200,`${actor.name} steers ${JSON.stringify(await steer.clone().json())}`);
   assert.deepEqual(await steer.json(),{steered:'steer-1'});
   act.askedTurn=({request})=>request==='q-1'
    ?{kind:'question',id:'q-1',parts:[{qid:'q-1',text:'Which?',choices:['Yes','No'],multiple:false}]}
    :{kind:'permission',id:'p-1',description:'Run it',command:'ls',choices:['once','deny'],keys:[]};
   const answer=await postConversations({company,conversation,intent:'answer',run:'run-1',question:'q-1',text:'Yes'});
   assert.equal(answer.status,200,`${actor.name} answers ${JSON.stringify(await answer.clone().json())}`);
   assert.deepEqual(await answer.json(),{state:'answered',answer:'Yes'});
   const permit=await postConversations({company,conversation,intent:'permit',run:'run-1',permission:'p-1',choice:'once'});
   const permitAnswer=await permit.json();
   assert.equal(permit.status,200,`${actor.name} decides a Permission request ${JSON.stringify(permitAnswer)}`);
   assert.equal(permitAnswer.state,'decided');
   assert.equal(permitAnswer.choice,'once');
  } else {
   const responses=await Promise.all([
    postConversations({company,conversation,intent:'stop',run:'run-1'}),
    postConversations({company,conversation,intent:'steer',run:'run-1',text:'Focus on the launch'}),
    postConversations({company,conversation,intent:'answer',run:'run-1',question:'q-1',text:'Yes'}),
    postConversations({company,conversation,intent:'permit',run:'run-1',permission:'p-1',choice:'once'}),
   ]);
   for(const response of responses) {
    const body=await response.json();
    assert.ok([403,404].includes(response.status),`${actor.name} is refused: ${JSON.stringify(body)}`);
    assert.deepEqual(Object.keys(body),['error']);
   }
  }
 }
});

test('a restore that undoes an archive pins again the ones that were pinned and no other, and says when it could not (#4435)',async()=>{
 act=fresh(member);
 const pins=()=>act.calls.filter(call=>call.name==='pin_conversations').map(call=>[call.args.chats,call.args.pinned]);
 assert.deepEqual(await actions.archiveConversations(company,'archive',[conversation],[conversation]),{state:'done',done:[conversation]});
 assert.deepEqual(pins(),[[[conversation],false]],'an archive pins nothing');
 act=fresh(member);
 assert.deepEqual(await actions.archiveConversations(company,'restore',[conversation],[conversation]),{state:'done',done:[conversation]});
 assert.deepEqual(pins(),[[[conversation],true]]);
 act=fresh(member);
 // One the restore did not bring back is not pinned either.
 await actions.archiveConversations(company,'restore',[conversation],[branch]);
 assert.deepEqual(pins(),[[[conversation],false]]);
 act=fresh(member); const {rpc}=act.db;
 act.db.rpc=async(name,args)=>name==='pin_conversations'?{data:null,error:{code:'XX000'}}:rpc(name,args);
 assert.deepEqual(await actions.archiveConversations(company,'restore',[conversation],[conversation]),{state:'done',done:[conversation],unpinned:true});
});

test('an archive answers which of the reader\'s own Conversations were pinned, read before it unpins them, for its Undo (#4324)',async()=>{
 const row=()=>act.db.from('conversations').single().then(({data})=>data);
 act=fresh(member); (await row()).pinned_at='2026-12-20T10:00:00Z';
 const {rpc}=act.db;
 act.db.rpc=async(name,args)=>{ if(name==='pin_conversations'&&!args.pinned) (await row()).pinned_at=null; return rpc(name,args); };
 assert.deepEqual(await actions.archiveConversations(company,'archive',[conversation]),{state:'done',done:[conversation],pinned:[conversation]});
 assert.deepEqual(await actions.archiveConversations(company,'archive',[conversation]),{state:'done',done:[conversation]},'one not pinned is named by none');
 // Another person's pin is theirs: an Administrator who archives their Conversation is told nothing of it.
 act=fresh(admin); (await row()).pinned_at='2026-12-20T10:00:00Z';
 assert.deepEqual(await actions.archiveConversations(company,'archive',[conversation]),{state:'done',done:[conversation]});
});

test('regenerate and edit, branch, commands, rename, archive, restore and delete are the owner\'s and an Administrator\'s, and refused to the others',async()=>{
 const page={state:'found',messages:[{id:5,row:5,author:'person',author_id:member,body:'Hello',created_at:'2026-12-21T00:00:00Z'}],nextOffset:1,hasMore:false};
 for(const actor of actors) {
  act=fresh(actor.person);
  act.page=page;
  if(actor.allowed) {
   const edited=await postConversations({company,conversation,intent:'edit',row:5,sendKey:randomUUID(),message:'Hello again'});
   const editedBody=await edited.json();
   assert.equal(edited.status,200,`${actor.name} edits ${JSON.stringify(editedBody)}`);
   assert.equal(editedBody.engine,true);
   const regenerated=await postConversations({company,conversation,intent:'regenerate',row:5,sendKey:randomUUID()});
   const regeneratedBody=await regenerated.json();
   assert.equal(regenerated.status,200,`${actor.name} regenerates ${JSON.stringify(regeneratedBody)}`);
   assert.equal(regeneratedBody.engine,true);
   // Who ran it again is kept beside the message's new row and, once the holder tells it, its uid (#4482).
   await act.sends.at(-1).onRow(13,'uid-13');
   assert.deepEqual(act.calls.filter(call=>call.name==='record_conversation_writer').slice(-2).map(({args})=>[args.person,args.message_row,args.message_uid]),[[actor.person,13,null],[actor.person,13,'uid-13']]);
   const branched=await postConversations({company,conversation,intent:'branch',reply:2,branch});
   const branchBody=await branched.json();
   assert.equal(branched.status,200,`${actor.name} branches ${JSON.stringify(branchBody)}`);
   assert.deepEqual(branchBody,{state:'branched',conversation:branch});
   const command=await postCommands({company,conversation,text:'/whoami',sendKey:randomUUID()});
   const commandBody=await command.json();
   assert.equal(command.status,200,`${actor.name} runs a command ${JSON.stringify(commandBody)}`);
   assert.equal(commandBody.state,'whoami');
   assert.equal((await actions.renameConversation(company,conversation,'A new name')).state,'done',`${actor.name} renames`);
   assert.equal((await actions.archiveConversations(company,'archive',[conversation])).state,'done',`${actor.name} archives`);
   assert.equal((await actions.archiveConversations(company,'restore',[conversation])).state,'done',`${actor.name} restores`);
   assert.equal((await actions.deleteConversation(company,conversation)).state,'done',`${actor.name} deletes`);
  } else {
   const responses=await Promise.all([
    postConversations({company,conversation,intent:'edit',row:5,sendKey:randomUUID(),message:'Hello again'}),
    postConversations({company,conversation,intent:'regenerate',row:5,sendKey:randomUUID()}),
    postConversations({company,conversation,intent:'branch',reply:2,branch}),
    postCommands({company,conversation,text:'/whoami',sendKey:randomUUID()}),
   ]);
   for(const response of responses) {
    const body=await response.json();
    assert.ok([403,404].includes(response.status),`${actor.name} is refused ${JSON.stringify(body)}`);
    assert.ok(body.error==='conversationNotFound'||body.error==='conversationNotAllowed',`${actor.name} refused ${JSON.stringify(body)}`);
   }
   assert.equal((await actions.renameConversation(company,conversation,'A new name')).state,'refused',`${actor.name} is refused rename`);
   assert.equal((await actions.archiveConversations(company,'archive',[conversation])).state,'refused',`${actor.name} is refused archive`);
   assert.equal((await actions.archiveConversations(company,'restore',[conversation])).state,'refused',`${actor.name} is refused restore`);
   // They have no such Conversation (#4217): the answer a deleted one gives, and nothing of it is asked for or deleted.
   assert.equal((await actions.deleteConversation(company,conversation)).state,'gone',`${actor.name} is refused delete`);
   assert.equal(act.calls.some(call=>['conversation_deletable','delete_conversation'].includes(call.name)),false,`${actor.name} deletes nothing`);
  }
 }
});

// The Engine copies a session from its first message, so a branch says how many: from the whole of it, however long it is.
test('a Conversation of more than a thousand messages branches, counted from its first; one the Engine gives in part is not guessed at',async()=>{
 const messages=Array.from({length:1301},(_,at)=>[{id:at*2+1,role:'user',content:`Ask ${at}`,timestamp:at*2+1},{id:at*2+2,role:'assistant',content:`Answer ${at}`,timestamp:at*2+2}]).flat();
 const ask=()=>postConversations({company,conversation,intent:'branch',reply:2502,branch:randomUUID()});
 act=fresh(member); act.session={state:'found',whole:true,messages};
 const branched=await ask();
 assert.equal(branched.status,200,JSON.stringify(await branched.json()));
 assert.equal(act.carried,2502);
 act=fresh(member); act.session={state:'found',whole:false,messages:messages.slice(-1000)};
 assert.equal((await ask()).status,409);
 assert.equal(act.carried,undefined);
});
