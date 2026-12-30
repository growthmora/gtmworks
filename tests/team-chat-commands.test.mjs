import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { planMessage, skillMessage } from './fake-hermes-socket/words.mjs';

// #4476 (ADR 0090): "/" in a Team chat on the server (lib/team-chat-commands.ts), run as it is: the Role read again at every
// list and every run, what does not fit a shared chat left out and refused, a message sent as the Member's own, and an answer
// kept for its send. The Engine and the chat's send are played (`world`); the way through them is
// tests/conversation-turns-team-commands.test.mjs's and tests/team-chat.spec.ts's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
const played={
 [new URL('lib/engine/handle.mjs',root).href]:'export const agentEngine=async(db,target)=>globalThis.teamCommandsWorld.target(target);',
 [new URL('lib/team-chat',root).href]:'export const sendTeamChat=async(db,send)=>globalThis.teamCommandsWorld.send(send);',
 [new URL('lib/carried-check.mjs',root).href]:'export const carriedFor=async(db,send)=>globalThis.teamCommandsWorld.carried(send);',
};
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base&&played[base.href]&&context.parentURL.endsWith('/lib/team-chat-commands.ts')) return {shortCircuit:true,url:`data:text/javascript,${encodeURIComponent(played[base.href])}`};
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {runTeamChatCommand,teamChatArguments,teamChatCommands}=await import('../lib/team-chat-commands.ts');

const pinned=JSON.parse(readFileSync(new URL('../docs/engine-probes/conversation-socket/commands.json',import.meta.url),'utf8'));
const company=randomUUID(); const agent=randomUUID(); const person=randomUUID();
let world;
test.beforeEach(()=>{
 world=globalThis.teamCommandsWorld={
  role:'contributor',skills:[{name:'/launch-report',description:'Write the launch report',usage:0}],plugins:[],
  carried:async()=>({state:'ok',carries:[]}),
  asked:[],sent:[],shelves:[],shelf:{state:'done',shelf:null},catalogue:'read',answer:()=>({state:'output',output:'words'}),send:async send=>{ world.sent.push(send); return {state:'started',run:'run-1',engine}; },
  target:async()=>({state:'found',agent:{name:'Mona'},engine}),
 };
});
const engine={
 turns:{commands:async asked=>(assert.deepEqual(asked,{conversation:null}),world.catalogue==='read'?{state:'read',catalogue:{commands:pinned.commands,aliases:pinned.aliases,skills:world.skills,plugins:world.plugins},version:'v1'}:{state:'unreachable'}),
  commandsMoved:async asked=>world.moved(asked),
  complete:async()=>({state:'read',items:[{text:'list',description:''},{text:'pause',description:''}],from:11})},
 teamChat:{control:async asked=>{ world.shelves.push(asked); return world.shelf; },command:async run=>{ world.asked.push(run); return world.answer(run); }},
};
const db={from:()=>{ const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>({data:world.role?{role:world.role}:null,error:null})}; return chain; }};
const at={company,agent,person};
const told=[];
const run=(text,sendKey=randomUUID(),more={})=>runTeamChatCommand(db,{...at,text,sendKey,...more},(started,on)=>told.push([started,on===engine]));
const names=list=>list.map(each=>each.name);

test('the list is the Role\'s, less what does not fit a shared chat, and a Skill just added is in it',async()=>{
 const contributor=await teamChatCommands(db,at);
 for(const name of ['/help','/plan','/learn','/whoami','/goal']) assert.ok(names(contributor.commands).includes(name),name);
 for(const name of ['/cron','/version','/undo','/retry','/title','/steer','/queue','/stop','/bg','/loop']) assert.ok(!names(contributor.commands).includes(name),name);
 assert.deepEqual(names(contributor.skills),['/launch-report']);
 world.skills=[...world.skills,{name:'/brand-voice-check',description:'',usage:0}]; world.role='manager';
 const manager=await teamChatCommands(db,at);
 for(const name of ['/cron','/goal','/loop']) assert.ok(names(manager.commands).includes(name),name);
 for(const name of ['/undo','/retry','/title','/steer','/queue','/version']) assert.ok(!names(manager.commands).includes(name),name);
 assert.ok(names(manager.skills).includes('/brand-voice-check'));
 assert.deepEqual((await teamChatArguments(db,{...at,text:'/cron list '})).state,'listed');
});

test('a Viewer has no list and runs nothing, and somebody who is no Member is refused',async()=>{
 world.role='viewer';
 assert.deepEqual(await teamChatCommands(db,at),{state:'listed',commands:[],skills:[],plugins:[]});
 assert.deepEqual((await teamChatArguments(db,{...at,text:'/cron '})).items,[]);
 assert.deepEqual(await run('/launch-report'),{state:'refused',name:'/launch-report',who:'writer'});
 world.role=null;
 assert.equal((await teamChatCommands(db,at)).error,'teamChatNotAllowed');
 assert.equal((await run('/launch-report')).error,'teamChatNotAllowed');
 assert.deepEqual([world.asked,world.sent],[[],[]]);
});

test('a command above the Role, or one that does not fit, is refused with why, and the Engine is asked nothing',async()=>{
 assert.deepEqual(await run('/cron list'),{state:'refused',name:'/cron',who:'manager'});
 for(const text of ['/undo','/retry','/title New','/steer now','/queue later']) assert.deepEqual(await run(text),{state:'refused',name:text.split(' ')[0],who:'team'});
 assert.deepEqual(await run('/etc is full'),{state:'words'});
 assert.deepEqual([world.asked,world.sent],[[],[]]);
 world.role='manager';
 assert.equal((await run('/cron list')).state,'output');
 assert.deepEqual(world.asked,[{agent,company,name:'/cron',arg:'list',builds:false}]);
});

test('a Skill is one message under the Member, in the words it is drawn by, and the same send runs nothing twice',async()=>{
 const message=skillMessage('launch-report','Write it.','for March'); world.answer=()=>({state:'send',message,notice:''}); told.length=0;
 const key=randomUUID();
 const [first,again]=await Promise.all([run('/launch-report for March',key),run('/launch-report for March',key)]);
 assert.deepEqual(first,{state:'started',name:'/launch-report',run:'run-1',words:'/launch-report for March'});
 assert.deepEqual(again,first); assert.deepEqual(await run('/launch-report for March',key),first);
 assert.deepEqual(world.sent,[{company,agent,person,message,sendKey:key}]);
 assert.deepEqual(told,[['run-1',true]]); assert.equal(world.asked.length,1); assert.equal(world.asked[0].builds,true);
 world.answer=()=>({state:'send',message:planMessage('the launch week'),notice:' '});
 assert.deepEqual(await run('/plan the launch week'),{state:'started',name:'/plan',run:'run-1',words:'/plan the launch week'});
});

test('a command\'s words are answered to the person who ran it, /help and /whoami by gtmworks, and nothing is sent',async()=>{
 world.answer=()=>({state:'output',output:'Two bundles.'});
 assert.deepEqual(await run('/bundles'),{state:'output',name:'/bundles',output:'Two bundles.'});
 const help=await run('/help');
 assert.match(help.output,/^\/plan/m); assert.match(help.output,/^\/launch-report · Write the launch report$/m); assert.doesNotMatch(help.output,/^\/(cron|undo|steer)\b/m);
 assert.deepEqual(await run('/whoami'),{state:'whoami',name:'/whoami',role:'contributor'});
 assert.equal(world.asked.length,1); assert.deepEqual(world.sent,[]);
});

test('a command that did not run says why, and may be asked again; one that may have run is never run twice',async()=>{
 const key=randomUUID();
 for(const [state,error] of [['busy','teamChatCommandBusy'],['unreachable','teamChatCommandUnreached'],['failed','teamChatCommandFailed'],['older','agentsOlder'],['declined','teamChatUnsettled']]) {
  world.answer=()=>({state}); const answer=await run('/plan the week',key);
  assert.deepEqual([answer.state,answer.error],['failed',error]);
 }
 assert.equal(world.asked.length,5);
 world.answer=()=>({state:'unfit'}); assert.deepEqual(await run('/plan the week',key),{state:'refused',name:'/plan',who:'team'});
 const lost=randomUUID(); world.answer=()=>({state:'unknown'}); world.asked.length=0;
 assert.equal((await run('/refine shorter',lost)).error,'commandUnknown');
 world.answer=()=>({state:'output',output:'again'});
 assert.equal((await run('/refine shorter',lost)).error,'commandUnknown'); assert.equal(world.asked.length,1);
 world.catalogue='down';
 assert.equal((await run('/plan the week')).error,'teamChatCommandsUnread');
 assert.equal((await teamChatCommands(db,at)).error,'teamChatCommandsUnread');
});

test('a plugin\'s command under a Skill\'s name is not told as one that only builds a message, and a send that fails says so',async()=>{
 world.plugins=[{name:'/launch-report',description:''}]; await run('/launch-report');
 assert.equal(world.asked[0].builds,false);
 world.plugins=[]; world.answer=()=>({state:'send',message:skillMessage('launch-report','Write it.',''),notice:''});
 for(const [state,error] of [['unresolved','teamChatMaybeSent'],['failed','teamChatFailed'],['notAllowed','teamChatNotAllowed'],['notFound','teamChatNotFound']]) {
  world.send=async()=>({state}); assert.equal((await run('/launch-report')).error,error);
 }
 // Asked again, the message the command wrote goes under its key as it was: the command is not run a second time.
 const key=randomUUID(); world.asked.length=0; const tried=[]; let up=false; let wrote=0;
 world.answer=()=>({state:'send',message:planMessage(`the week, ${++wrote}`),notice:''});
 world.send=async send=>{ tried.push([send.message,send.sendKey]); return up?{state:'started',run:'run-2',engine}:{state:'unresolved'}; };
 assert.equal((await run('/plan the week',key)).error,'teamChatMaybeSent'); assert.equal((await run('/plan the week',key)).error,'teamChatMaybeSent');
 up=true; assert.equal((await run('/plan the week',key)).run,'run-2'); assert.equal((await run('/plan the week',key)).run,'run-2');
 assert.deepEqual(tried,Array(3).fill([planMessage('the week, 1'),key])); assert.equal(world.asked.length,1);
});

test('a list still open in the Team chat is answered once the Agent\'s Skills changed, with the Member\'s Role read again then',async()=>{
 const open={since:'v1',signal:new AbortController().signal}; const waits=[];
 world.moved=async asked=>{ waits.push(asked); return false; };
 assert.deepEqual(await teamChatCommands(db,at,open),{state:'same'});
 world.moved=async()=>{ world.skills.push({name:'/brand-voice-check',description:'Check copy',usage:0}); return true; };
 const listed=await teamChatCommands(db,at,open);
 assert.deepEqual([listed.version,names(listed.skills)],['v1',['/launch-report','/brand-voice-check']]);
 // Made a Viewer while it waited: nothing is listed.
 world.moved=async()=>{ world.role='viewer'; return true; };
 assert.deepEqual(names((await teamChatCommands(db,at,open)).skills),[]);
 // A Viewer waits for nothing.
 world.moved=async()=>assert.fail('waited');
 assert.deepEqual(names((await teamChatCommands(db,at,open)).skills),[]);
 assert.deepEqual(waits,[open]);
});

// #5173: the board open beside the chat goes with the message a Skill writes; the check itself is carried-check.test.mjs's.
test('a Skill\'s message is sent with the board beside the chat, one that may not be named runs nothing, and a command that writes none asks of none',async()=>{
 const carry=[{board:{kind:'whiteboard',id:randomUUID()}}]; const asked=[]; world.answer=()=>({state:'send',message:skillMessage('launch-report','Write it.',''),notice:''});
 world.carried=async send=>{ asked.push(send.refs); return {state:'ok',carries:[]}; };
 assert.equal((await run('/launch-report',randomUUID(),{carry})).state,'started'); assert.deepEqual([asked,world.sent[0].carry],[[carry],carry]);
 world.carried=async()=>({state:'refused',error:'carriedNotEveryone',status:403}); world.asked.length=0;
 assert.deepEqual(await run('/launch-report',randomUUID(),{carry}),{state:'failed',error:'carriedNotEveryone',status:403}); assert.deepEqual([world.asked.length,world.sent.length],[0,1]);
 // Taken away between the check and the send: said as it is, and nothing is kept under the send.
 world.carried=async()=>({state:'ok',carries:[]}); world.send=async()=>({state:'refused',error:'carriedGone',status:409});
 assert.deepEqual(await run('/launch-report',randomUUID(),{carry}),{state:'failed',error:'carriedGone',status:409});
 world.answer=()=>({state:'output',output:'Two bundles.'}); world.carried=async send=>{ asked.push(send.refs); return {state:'ok',carries:[]}; };
 assert.equal((await run('/bundles',randomUUID(),{carry})).state,'output'); assert.deepEqual(asked.at(-1),[]);
});

// #5069 (ADR 0097): a goal and a loop go on by themselves, so each runs only where the shelf shows it and ends it.
test('a goal is the Member\'s own message in its own words, a loop answers its words, and neither runs without a shelf to end it',async()=>{
 world.answer=()=>({state:'send',message:'draft the plan',notice:'⊙ Goal set (250-turn budget): draft the plan'});
 const goal=await run('/goal draft the plan');
 assert.deepEqual([goal.state,goal.words,goal.notice],['started','draft the plan','⊙ Goal set (250-turn budget): draft the plan']);
 assert.deepEqual(world.shelves,[{agent,company}],'the shelf was read first, with no act');
 // Words the chat's last message already said come back as the Engine's instruction: the goal's own words go in its place.
 world.answer=()=>({state:'send',message:'[Goal set] The goal text matches your previous message. Start on it now.',notice:''});
 await run('/goal draft the plan');
 assert.equal(world.sent.at(-1).message,'draft the plan');
 world.role='manager'; world.answer=()=>({state:'output',output:'↻ Loop set (every 10m): check the inbox'}); world.sent.length=0;
 assert.deepEqual(await run('/loop 10m check the inbox'),{state:'output',name:'/loop',output:'↻ Loop set (every 10m): check the inbox'});
 assert.equal(world.sent.length,0);
 // A plugin of an earlier release runs the commands and has no shelf; so does an Engine out of reach.
 for(const [state,error] of [['older','agentsOlder'],['unreachable','teamChatCommandUnreached'],['declined','teamChatUnsettled']]) for(const text of ['/goal draft it','/goal add a title','/loop 10m look']) {
  world.shelf={state}; world.asked.length=0;
  assert.equal((await run(text)).error,error,`${text} ${state}`); assert.deepEqual(world.asked,[],`${text} was not run`);
 }
 // Any other command asks no shelf.
 world.shelves.length=0; world.answer=()=>({state:'output',output:'Two bundles.'}); await run('/bundles'); assert.deepEqual(world.shelves,[]);
});

// #5585: a goal's message carries the board, and yet /goal is no command that only writes one: it sets the goal.
test('a goal\'s message is sent with the board beside the chat, /goal pause asks of none, and a goal whose answer was lost may have run',async()=>{
 const carry=[{board:{kind:'whiteboard',id:randomUUID()}}]; const asked=[]; world.carried=async send=>{ asked.push(send.refs); return {state:'ok',carries:[]}; };
 world.answer=()=>({state:'send',message:'draft the plan',notice:''});
 assert.equal((await run('/goal draft the plan',randomUUID(),{carry})).state,'started'); assert.deepEqual([asked,world.sent[0].carry],[[carry],carry]);
 world.answer=()=>({state:'output',output:'⏸ Goal paused'});
 assert.equal((await run('/goal pause',randomUUID(),{carry})).state,'output'); assert.deepEqual(asked.at(-1),[]);
 world.answer=()=>({state:'unknown'}); const lost=randomUUID(); world.asked.length=0;
 for(const time of [1,2]) assert.equal((await run('/goal ship it',lost,{carry})).error,'commandUnknown',`time ${time}`);
 assert.deepEqual(world.asked.map(each=>each.builds),[false]);
});

test('a Role that may not start a goal or a loop is refused by the server however it asks',async()=>{
 assert.deepEqual(await run('/loop 10m look'),{state:'refused',name:'/loop',who:'manager'});
 world.role='viewer'; for(const text of ['/goal ship it','/goal add a title','/loop 10m look']) assert.equal((await run(text)).state,'refused',text);
 assert.deepEqual([world.asked,world.sent,world.shelves],[[],[],[]]);
});
