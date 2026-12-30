import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { kanbanWake } from './fake-hermes.mjs';

// #4530: an Agent's reply in a Team chat keeps the Steps its Turn made once it lands, read from the Bot Chat's session with the
// page, as a private Conversation's reply does. The Engine and who sees which Agent are played (`world`); the reader is the real one.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
const handle=new URL('lib/engine/handle.mjs',root).href;
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base?.href===handle&&/\/lib\/team-chat(-made)?\.ts$/.test(context.parentURL)) return {shortCircuit:true,url:`data:text/javascript,${encodeURIComponent(`export * from ${JSON.stringify(handle)}; export const agentEngine=(db,target)=>globalThis.teamStepsWorld.agentEngine(db,target); export const seenAgents=async()=>globalThis.teamStepsWorld.seen??[]; export const companyEngine=(...asked)=>globalThis.teamStepsWorld.companyEngine(...asked);`)}`};
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {drawn,teamChatPage,teamChatStep,unansweredMessageId}=await import('../lib/team-chat.ts');
const {teamFiles}=await import('../lib/team-chat-files.ts');

const start=Date.UTC(2026,11,23,10,0,0)/1000;
let row=0;
const at=seconds=>({id:++row,timestamp:start+seconds});
const person=(text,seconds)=>({role:'user',content:`Message from Mona: ${text}`,...at(seconds)});
const call=(id,name,args,seconds)=>({role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(args)}}],...at(seconds)});
const result=(id,name,content,seconds)=>({role:'tool',tool_call_id:id,tool_name:name,content:JSON.stringify(content),...at(seconds)});
const step=(id,name,seconds,content={success:true},args={})=>[call(id,name,args,seconds),result(id,name,content,seconds+1)];
const reply=(text,seconds)=>({role:'assistant',content:text,finish_reason:'stop',...at(seconds)});
const stop=(content,seconds,more={})=>({role:'assistant',content,display_metadata:{interrupted:true},...more,...at(seconds)});
const draw=(messages,{prefix=[],suffix=[]}={})=>drawn({messages,context:[...prefix,...messages,...suffix],from:prefix.length,newest:!suffix.length,names:new Map(),agentName:'Lead',agents:new Map(),waits:new Map(),files:teamFiles('co-test')});
const told=messages=>messages.filter(message=>message.author==='agent').map(message=>[message.body,message.steps?.list.map(each=>each.tool)??null,message.steps?.seconds??null]);

test('a reply after calls carries them in order with the Turn\'s time, and a reply with no call carries none',()=>{
 const thread=draw([person('look',0),...step('a1','skills_list',2),...step('a2','web_search',5,{success:false,error:'no answer'}),reply('Here.',24),person('thanks',30),reply('Any time.',32)]);
 assert.deepEqual(told(thread),[['Here.',['skills_list','web_search'],24],['Any time.',null,null]]);
 assert.deepEqual(thread[1].steps.list.map(each=>each.state),['done','failed']);
 assert.equal('steps' in thread[3],false,'no empty list to draw a line from');
});

test('every kind of row that starts a Turn bounds it: no reply shows another Turn\'s Steps',()=>{
 const starts=[
  {role:'user',content:'[Cronjob "Weekly report" output — reply if needed.]\nAll good.'},
  {role:'user',content:'Message from 🤖 Reach (@ag-reach): done',display_kind:'internal_notification'},
  {role:'user',content:'[ASYNC DELEGATION BATCH COMPLETE — deleg_demo]',display_kind:'async_delegation_complete'},
  {role:'user',content:'[gtmworks] The reply to the message you sent another agent has come back above. Carry on with it in this chat.'},
 ];
 for(const [n,begins] of starts.entries()) {
  const thread=draw([person('one',0),...step(`b${n}`,'skills_list',1),{...begins,...at(10)},reply('No call here.',12),{...begins,...at(20)},...step(`c${n}`,'web_search',21),reply('One call.',25)]);
  assert.deepEqual(told(thread).filter(([body])=>/call/.test(body)),[['No call here.',null,null],['One call.',['web_search'],5]],begins.content);
 }
});

test('two replies written in one Turn each carry the calls that led to them, none drawn twice',()=>{
 const note={role:'user',content:'[System: The active model for this chat has changed to x]',display_kind:'model_switch'};
 assert.deepEqual(told(draw([person('go',0),...step('d1','skills_list',1),reply('First.',5),{...note,...at(6)},...step('d2','web_search',7),reply('Second.',11)])),
  [['First.',['skills_list'],5],['Second.',['web_search'],6]]);
});

test('a Turn that began before the page keeps every Step, and one whose start was not read says no time',()=>{
 const turn=[person('long',0),...step('e1','skills_list',1),...step('e2','web_search',3),reply('Done.',9)];
 assert.deepEqual(told(draw(turn.slice(3),{prefix:turn.slice(0,3)})),[['Done.',['skills_list','web_search'],9]]);
 assert.deepEqual(told(draw(turn.slice(3))),[['Done.',['web_search'],null]]);
});

test('a Turn the Engine began for a goal or a loop has its own Steps and time, one a Resume began too (#5069)',()=>{
 const own=(content,at,more={})=>({role:'user',content,display_kind:'internal_notification',timestamp:start+at,...more});
 const thread=draw([person('go',0),...step('g1','skills_list',1),reply('One.',3),own('[Continuing toward your standing goal]\nGoal: go',10),...step('g2','web_search',11),reply('Two.',14),
  own('[Continuing toward your standing goal]\nGoal: go',20,{display_kind:'hidden'}),...step('g3','terminal',21),reply('Three.',26),own('[/loop wakeup #1, every 5m]\nRecurring task: go',30),reply('Four.',31)]);
 assert.deepEqual(told(thread.filter(message=>message.body&&message.author==='agent')),[['One.',['skills_list'],3],['Two.',['web_search'],4],['Three.',['terminal'],6],['Four.',null,null]]);
});

test('the question tool\'s call is no Step, its card stays, and the call after it is',()=>{
 const thread=draw([person('pick',0),...step('q1','clarify',1,{responses:[{question:'Which plan?',status:'answered',user_response:'Team'}],outcome:'submitted'},{question:'Which plan?',choices:['Starter','Team']}),...step('f1','web_search',5),reply('Team it is.',9)]);
 assert.deepEqual(thread.map(message=>[message.kind??null,message.steps?.list.map(each=>each.tool)??null]),[[null,null],['asked',null],[null,['web_search']]]);
});

test('a stopped Turn keeps the Steps made before the stop, on the Engine\'s line and on the empty row it hides',()=>{
 const line=draw([person('go',0),...step('h1','skills_list',1),stop('Operation interrupted: waiting for model response (0.4s elapsed).',4)]);
 assert.deepEqual([line[1].stoppedBy,line[1].steps.list.map(each=>each.tool)],['',['skills_list']]);
 const session=[{...person('go',0),platform_message_id:`bot:${'a'.repeat(32)}`},...step('h2','terminal',1),stop('',4,{display_kind:'hidden'})];
 const hidden=draw(session);
 assert.deepEqual([hidden[1].body,hidden[1].steps.list.map(each=>each.tool)],['',['terminal']]);
 assert.equal(unansweredMessageId(session,hidden,'a'.repeat(32)),hidden[0].id,'Steps alone are no reply to the message');
});

const company='10000000-0000-4000-8000-000000000001'; const lead='30000000-0000-4000-8000-000000000001';
/** A Team chat whose session is `session`, read by someone the Agent is shown to unless `shown` says not; every read is kept. */
function world(session,{shown=true,stops=[],found,seen=[],rows=[],profiles=[],admin=false,writes=true}={}) {
 const reads=[];
 const engine={profile:'co-test',files:{},
  runs:{read:async()=>null},
  botChat:{find:async()=>({state:'found',session:'bot-1'}),held:async()=>{ reads.push('held'); return {state:'found',session:'bot-1'}; },
   read:async(_session,{offset,limit})=>{ reads.push('page'); const end=session.length-offset; const from=Math.max(0,end-limit); return {state:'found',messages:session.slice(from,end),prefix:session.slice(0,from),suffix:session.slice(end),more:from>0}; }},
  sessions:{find:async(_session,match)=>{ reads.push('find'); if(found) return found; const n=session.findIndex(match); return n<0?{state:'missing'}:{state:'found',message:session[n],offset:session.length-1-n}; }}};
 globalThis.teamStepsWorld={seen,companyEngine:async()=>{ reads.push('profiles'); return profiles?{profiles}:null; },agentEngine:async()=>shown?{state:'found',agent:{agent:lead,name:'Lead',profile:'co-test'},engine}:{state:'missing',agent:null,engine:null}};
 const db={from:table=>({select:()=>({eq:()=>({in:async(_column,named)=>{ reads.push(table); return {data:rows.filter(one=>named.includes(one.profile)),error:null}; }})})}),
  rpc:async name=>name==='is_company_owner'?(reads.push('owner'),{data:admin,error:null}):name==='team_chat_stops_since'?{data:stops,error:null}:{data:name==='conversation_can_write'?writes:[],error:null}};
 return {db,reads,page:(offset=0)=>teamChatPage(db,{company,agent:lead,make:false,offset}),open:(reply,step,agent=lead)=>teamChatStep(db,{company,agent,reply,step})};
}

test('a stopped Turn with Steps and no words stays, named once who stopped it is known; one with neither is one line, or none',async()=>{
 const hidden=[person('go',0),...step('i1','terminal',1),stop('',4,{display_kind:'hidden'})];
 const stops=[{stopped_at:new Date((start+4)*1000).toISOString(),name:'Nour'}];
 const agentOf=async(session,given)=>(await world(session,given).page()).record.messages.slice(1).map(message=>[message.author,message.kind??null,message.stoppedBy??null,message.steps?.list.length??null]);
 assert.deepEqual(await agentOf(hidden,{stops}),[['agent',null,'Nour',1]]);
 assert.deepEqual(await agentOf(hidden),[['agent',null,null,1]]);
 const bare=[person('go',0),stop('',4,{display_kind:'hidden'})];
 assert.deepEqual(await agentOf(bare,{stops}),[['engine','stoppedBy','Nour',null]]);
 assert.deepEqual(await agentOf(bare),[]);
});

test('a page of messages carries no Step\'s detail and reads the session once; a Step pressed opens to its own, keys left out',async()=>{
 const secret='sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789';
 const session=[person('look',0),...step('q9','clarify',1,{responses:[{question:'Which?',status:'answered',user_response:'A'}]},{question:'Which?'}),
  ...step('j1','web_search',3,{data:{web:[{url:'https://example.com/a'}]}},{query:'plans'}),...step('j2','terminal',5,{output:`token ${secret}`,exit_code:0,error:null},{command:'cat plans.txt'}),reply('Here.',9),
  ...Array.from({length:60},(_,n)=>person(`later ${n}`,20+n))];
 const chat=world(session);
 const id=draw(session).find(message=>message.body==='Here.').id;
 const page=await chat.page();
 assert.deepEqual(chat.reads,['page']);
 assert.ok(!JSON.stringify(page).includes('"detail"'));
 const earlier=await chat.page(50);
 assert.deepEqual(told(earlier.record.messages).filter(([body])=>body),[['Here.',['web_search','terminal'],9]],'an earlier page has them too');
 const first=await chat.open(id,1); const second=await chat.open(id,0);
 assert.deepEqual(first.detail.fields[0],{name:'query',text:'plans'},'counted from the end of the page\'s list, the question left out');
 assert.deepEqual(second.detail.fields,[{name:'command',text:'cat plans.txt'}],'the output that held a token is left out');
 assert.ok(!JSON.stringify(second).includes(secret));
});

test('a Step opens to its own call when the page\'s read reached less far back than its own',async()=>{
 const session=[person('long',0),...step('l1','skills_list',1,undefined,{query:'one'}),...step('l2','web_search',3,undefined,{query:'two'}),...step('l3','web_search',5,undefined,{query:'three'}),reply('Done.',9)];
 const [message]=draw(session.slice(3));
 assert.deepEqual([message.steps.list.length,message.steps.seconds],[2,null]);
 assert.equal((await world(session).open(message.id,message.steps.list.length-1)).detail.fields[0].text,'two','the first Step drawn');
});

test('a Step no reply holds, an Agent the reader is not shown and an Engine that cannot answer are refused, with nothing opened',async()=>{
 const session=[person('look',0),...step('k1','web_search',1),reply('Here.',9)];
 const thread=draw(session); const chat=world(session);
 assert.deepEqual(await chat.open(thread[1].id,1),{state:'missing'});
 assert.deepEqual(await chat.open(thread[0].id,0),{state:'missing'},'a person\'s message has no Step');
 assert.deepEqual(await chat.open(1,0),{state:'missing'});
 for(const [message,place,agent] of [[-1,0,lead],[thread[1].id,-1,lead],[thread[1].id,0,'nobody']]) assert.deepEqual(await chat.open(message,place,agent),{state:'missing'});
 const hidden=world(session,{shown:false});
 assert.deepEqual(await hidden.open(thread[1].id,0),{state:'missing'});
 assert.deepEqual(hidden.reads,[],'nothing is read from the Engine');
 assert.deepEqual(await world(session,{found:{state:'unreachable'}}).open(thread[1].id,0),{state:'notNow'});
});

// #4651: what a Turn's calls made is drawn under its reply for whoever reads the page, as they may see it. The same session is
// read by each of them: the profile of the Agent a Task, a Routine or an App was given to is in it, and reaches nobody.
const other=`ag-${'0'.repeat(32)}`; const otherId='30000000-0000-4000-8000-000000000002';
const madeSession=()=>[person('set up',0),
 ...step('g1','cronjob_manage',1,{success:true,job_id:'j1',name:'Weekly',schedule:'0 9 * * 1'},{action:'create'}),
 ...step('g2','kanban_create',3,{ok:true,task_id:'t_1'},{title:'Draft the ad',assignee:other}),
 ...step('g3','gtmworks_make_agent',5,{success:true,profile:other,name:'Reach',apps:[{app:'gmail',state:'sign_in'}]}),
 ...step('g4','gtmworks_add_routine',7,{success:true,routine:{id:'j2',name:'Reach daily',schedule:'0 8 * * *'},profile:other}),
 reply('Set up.',9)];
const seesOther={seen:[{profile:other,agent:otherId,name:'Reach',connection:null}],rows:[{id:otherId,connection_id:null,name:'Reach',profile:other,created_at:'2026-12-23T10:00:00Z',requested_by:null,requester_opened_at:null}],profiles:['co-test',other]};
const madeOf=async given=>{
 const chat=world(madeSession(),given); const page=await chat.page(); const said=page.record.messages.at(-1);
 assert.ok(!JSON.stringify(page).includes(other),'no profile leaves the server');
 assert.equal(said.steps.list.length,4,'every Step stays, whoever reads it');
 const all=key=>said.steps.list.flatMap(each=>each[key]??[]);
 return {reads:chat.reads,cards:(said.cards??[]).map(card=>[card.kind,card.agent.name,card.agent.fresh]),
  routines:all('routine').map(one=>[one.name,one.agent?.name??null]),tasks:all('card').map(one=>[one.title,one.agent?.name??null]),signIns:all('signIns').map(one=>[one.app,one.agent.name])};
};

test('what a Turn made is under its reply, named for its reader: an Administrator, a Member and a Viewer',async()=>{
 const owner=await madeOf({...seesOther,admin:true});
 assert.deepEqual(owner,{reads:owner.reads,cards:[['made','Reach',false]],routines:[['Weekly',null],['Reach daily','Reach']],tasks:[['Draft the ad','Reach']],signIns:[['gmail','Reach']]});
 // A Member who is shown both Agents sees the same, and no sign-in: only an Administrator may press it.
 const member=await madeOf(seesOther);
 assert.deepEqual({...member,reads:null},{...owner,reads:null,signIns:[]});
 // A Viewer cannot open Settings › Recurring tasks, where another Agent's Routine is, so that line has nowhere to take them.
 const viewer=await madeOf({...seesOther,writes:false});
 assert.deepEqual(viewer.routines,[['Weekly',null]]);
 assert.deepEqual(viewer.signIns,[]);
});

test('an Agent the reader is not shown has no card and names no Task, no Routine and no App',async()=>{
 const hidden=await madeOf({profiles:['co-test',other],admin:true});
 assert.deepEqual({...hidden,reads:null},{reads:null,cards:[],routines:[['Weekly',null]],tasks:[],signIns:[]});
 // The Company's profiles could not be read: who the Task was given to is unknown, so it is left out, never named to someone
 // it is hidden from.
 assert.deepEqual((await madeOf({profiles:null})).tasks,[]);
 // Given to a profile that is no Agent of the Company's, it is a Task with no Agent, as in a private Conversation.
 assert.deepEqual((await madeOf({profiles:['co-test']})).tasks,[['Draft the ad',null]]);
});

test('a page whose Turns made nothing asks the Engine and the database for nothing more',async()=>{
 const plain=world([person('look',0),...step('n1','web_search',1),reply('Here.',4)],{admin:true}); await plain.page();
 assert.deepEqual(plain.reads,['page']);
 // A Routine of the chat's own Agent needs no name, so it is read from the session alone.
 const own=world([person('weekly',0),...step('n2','cronjob_manage',1,{success:true,job_id:'j1',name:'Weekly',schedule:'0 9 * * 1'},{action:'create'}),reply('Done.',4)]);
 assert.equal((await own.page()).record.messages.at(-1).steps.list[0].routine.name,'Weekly');
 assert.deepEqual(own.reads,['page']);
});

// #4787: the Engine brings a Task's news into the chat it was made in as a message with no writer.
test('the news of a Task made in the chat is one line of what became of it, never the Engine\'s own words, and is left out for a reader not shown its Agent',()=>{
 const agent='ag-'+'b'.repeat(32);
 const read=(agents,assignee=agent)=>{ const messages=[person('have Reach draft it',0),reply('Asked.',4),{role:'user',content:kanbanWake({id:'t_1',title:'Draft the ad',assignee},'completed'),display_kind:'internal_notification',...at(60)},reply('Here it is.',64)];
  return drawn({messages,context:messages,from:0,newest:true,names:new Map(),agentName:'Lead',agents,waits:new Map(),files:teamFiles('co-test')}); };
 const shown=read(new Map([[agent,{id:'a1',name:'Reach'}]]));
 assert.deepEqual(shown.map(({author,kind,body})=>[author,kind??null,body]),[['person',null,'have Reach draft it'],['agent',null,'Asked.'],['engine','notice','Draft the ad'],['agent',null,'Here it is.']]);
 assert.deepEqual(shown[2].notice,{task:'t_1',title:'Draft the ad',state:'completed'});
 assert.ok(!JSON.stringify(shown).includes(agent),'no profile reaches the page');
 assert.deepEqual(read(new Map()).map(({kind,body})=>[kind??null,body]),[[null,'have Reach draft it'],[null,'Asked.'],[null,'Here it is.']]);
 assert.equal(read(new Map(),'co-test')[2].kind,'notice','one the Agent gave itself is its own');
});
