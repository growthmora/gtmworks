import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { engineServing, withDriver } from './engine-records.mjs';
import { conversationCommands, conversationReferences, keptRun, runConversationCommand, runSideCommand } from '../lib/conversation-commands.mjs';
import { companyProfile, profileConfig, workFolder } from '../lib/agent-toolsets.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { startConversationTurn } from '../lib/conversation-start.mjs';
import { saidCommand } from '../lib/said-command.mjs';
import { carriedOf } from '../lib/carried-boards.mjs';
import { forgetTurns, heldSession, openTurn, scheduledRetry } from '../lib/engine/turns.mjs';
import { chatOf } from '../lib/engine/turns/chats.mjs';
import { until } from './until.mjs';

// A /bg whose Conversation row is not written (#1502): its task already runs on the Engine, so the same send asked again
// writes the row of that task and starts no second task.
test('a /bg whose Conversation write fails writes it again for the same send, and never starts a second task', async () => {
 const sides=[]; const writes=[];
 const engine={turns:{side:async side=>{ sides.push(side); return {state:'background',session:`bg_${sides.length}`}; }}};
 let refuse=1;
 const service={rpc:async(name,args)=>{ writes.push({name,...args}); return refuse-->0?{data:null,error:{message:'lost'}}:{data:true,error:null}; }};
 const at={company:randomUUID(),person:randomUUID(),conversation:randomUUID(),engine,name:'/bg',arg:'write the recap'};
 const key=randomUUID();
 const first=await keptRun(key,()=>runSideCommand(service,at));
 assert.equal(first.state,'failed');
 assert.equal(sides.length,1);
 // Asked again at once, twice: one write, of the same Conversation and the same task.
 const [again,twice]=await Promise.all([keptRun(key,()=>assert.fail('started again')),keptRun(key,()=>assert.fail('started again'))]);
 assert.equal(sides.length,1,'no second task');
 assert.equal(writes.length,2,'the write alone is done again, once');
 assert.deepEqual(writes.map(write=>[write.name,write.conversation,write.session]),[['branch_conversation',sides[0].follow,'bg_1'],['branch_conversation',sides[0].follow,'bg_1']]);
 assert.deepEqual(again,{state:'background',name:'/bg',conversation:sides[0].follow});
 assert.deepEqual(twice,again);
 // Once written, the same send answers the Conversation, with nothing done again.
 assert.deepEqual(await keptRun(key,()=>assert.fail('started again')),again);
 assert.equal(writes.length,2);
});

// #4544: a rate limit's retry is sent on a model that is not its Agent's own only when the send could read the switched-on
// Providers, so a Skill's or /plan's Turn is sent with that read as a message's is.
test('the Turn a command starts is sent with the read of the switched-on Providers, as a message is', async () => {
 const [company,person,agent]=[randomUUID(),randomUUID(),randomUUID()]; const main=companyProfile(company);
 const fake=await engineServing(company);
 try {
  assert.equal((await provideProfile({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'},{name:main,soul:'',config:profileConfig(main)})).state,'configured');
  const rows={members:{role:'owner'},hermes_agents:{id:agent,name:'Lead',is_default:true}}; const tables=[];
  const db={
   from:table=>{ tables.push(table); const chain={select:()=>chain,eq:()=>chain,is:()=>chain,in:()=>chain,order:()=>chain,maybeSingle:async()=>({data:rows[table]??null,error:null}),then:done=>done({data:rows[table]?[rows[table]]:[],error:null})}; return chain; },
   rpc:async name=>name==='start_engine_conversation'?{data:{state:'engine',agent,session:`gtmworks-${randomUUID()}`,note:null,owner:false,made:true},error:null}
    :name==='company_app_agents'?{data:[{agent,name:'Lead',profile:main,main:true,own:true}],error:null}
    :name==='company_engine_target'?{data:[{profile:main,profiles:[]}],error:null}:{data:null,error:null}};
  const service={rpc:async()=>({data:true,error:null})}; const sent=[];
  const answer=await withDriver({command:'turns.command',send:'turns.send'},{
   command:async()=>({state:'send',message:'Plan a launch week',notice:''}),
   send:async(_connection,send)=>{ sent.push(send); return {state:'unreachable'}; },
  },()=>runConversationCommand(db,service,{company,person,conversation:randomUUID(),agent,text:'/plan a launch week',sendKey:randomUUID()}));
  assert.equal(sent.length,1,JSON.stringify(answer));
  // What they offer, and whether the session's own Provider is switched off (#4996).
  for(const read of ['offered','off']) {
   tables.length=0;
   assert.equal(typeof sent[0].offer?.[read],'function');
   await sent[0].offer[read]('openrouter');
   assert.ok(tables.includes('provider_order'),`which Providers are switched on is read by ${read}`);
  }
 } finally { forgetTurns(); await fake.close(); }
});

// #4828: a command or a Skill as an Agent's new chat's first message. The Engine is the wire fake; the database answers a
// first send as start_engine_conversation does (`made`), and the rows it keeps are `rows`.
async function newChat(run,boards=()=>[]) {
 const [company,person,agent]=[randomUUID(),randomUUID(),randomUUID()]; const profile=companyProfile(company);
 const fake=await engineServing(company);
 const state=fake.settings.chat;
 try {
  assert.equal((await provideProfile({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'},{name:profile,soul:'',config:profileConfig(profile)})).state,'configured');
  /** @type {Map<string,string>} */ const rows=new Map(); const dropped=[]; let role='contributor';
  const tables={members:()=>({role}),hermes_agents:()=>({id:agent,name:'Lead',is_default:true})};
  const db={
   from:table=>{ let id=null; const row=()=>table==='conversations'?rows.has(id)?{agent_id:agent,person_id:person}:null:tables[table]?.()??null;
    const chain={select:()=>chain,eq:(column,value)=>{ if(column==='id') id=value; return chain; },is:()=>chain,in:()=>chain,order:()=>chain,maybeSingle:async()=>({data:row(),error:null}),then:done=>done({data:row()?[row()]:[],error:null})}; return chain; },
   rpc:async(name,args)=>{
    if(name==='start_engine_conversation') { const made=!rows.has(args.conversation); if(made) rows.set(args.conversation,`gtmworks-${randomUUID()}`); return {data:{state:'engine',agent,session:rows.get(args.conversation),note:null,owner:false,made},error:null}; }
    if(name==='whiteboard_list') return {data:boards(),error:null};
    if(name==='is_company_owner') return {data:role==='owner',error:null};
    return name==='company_app_agents'?{data:[{agent,name:'Lead',profile,main:true,own:true}],error:null}
     :name==='company_engine_target'?{data:[{profile,profiles:[]}],error:null}:{data:null,error:null}; }};
  const service={rpc:async(name,args)=>{
   if(name==='hold_conversation_session') rows.set(args.conversation,args.session);
   if(name==='drop_unsent_conversation') { dropped.push(args.conversation); rows.delete(args.conversation); }
   if(name==='branch_conversation') { if(!rows.has(args.original)) return {data:null,error:{code:'P0002'}}; rows.set(args.conversation,args.session); }
   return {data:true,error:null}; }};
  const send=(conversation,text,more={})=>runConversationCommand(db,service,{company,person,conversation,agent,text,sendKey:randomUUID(),...more});
  await run({fake,state,db,service,rows,dropped,send,profile,as:(/** @type {string} */ next)=>{ role=next; },at:conversation=>({company,person,conversation,agent})})
   // What follows a Turn to its end would wait for ever on one left running, and the file with it, also when a case fails.
   .finally(()=>until(()=>{ for(const live of [...state.held.keys()]) state.release(live); return [...rows.keys()].every(id=>{ const chat=chatOf(id); return !chat?.turn&&!chat?.waiting.length; }); },'every Turn to end'));
 } finally { forgetTurns(); await fake.close(); }
}

test('a command that only answers words leaves no Conversation of a new chat, and the chat goes on under its id', async () => {
 await newChat(async({state,rows,dropped,send})=>{
  const conversation=randomUUID(); state.outputs.set('bundles','No Skill bundles yet.');
  assert.deepEqual(await send(conversation,'/bundles'),{state:'output',name:'/bundles',output:'No Skill bundles yet.'});
  assert.deepEqual([[...rows.keys()],dropped],[[],[conversation]]);
  assert.equal((await send(conversation,'/agents')).state,'agents');
  assert.deepEqual([...rows.keys()],[]);
  // gtmworks's own answers open no session at all.
  assert.equal((await send(conversation,'/help')).state,'output');
  assert.equal((await send(conversation,'/whoami')).state,'whoami');
  assert.equal(dropped.length,2);
  // The first message of the chat starts it, and a text answer in it from then on lets nothing go.
  assert.equal((await send(conversation,'/plan a launch week')).state,'started');
  await send(conversation,'/bundles');
  assert.deepEqual([[...rows.keys()],dropped.length],[[conversation],2]);
 });
});

test('a /loop as the first message keeps its Conversation, which holds no message yet, until the Engine begins its Turns', async () => {
 await newChat(async({rows,dropped,send,as})=>{
  as('manager');
  // The check-in the Routines tab writes, then its words.
  for(const words of ['10m check the inbox',`${saidCommand('heartbeat').slice('/loop '.length)}1h check in`]) {
   const conversation=randomUUID();
   assert.deepEqual(await send(conversation,`/loop ${words}`),{state:'output',name:'/loop',output:`↻ Loop set: ${words}`,began:conversation});
   assert.ok(rows.has(conversation));
   assert.deepEqual(heldSession(conversation),{session:rows.get(conversation),made:true},'read as no message yet, never as a session that is gone');
  }
  // With none set it only answers words.
  const asked=randomUUID();
  assert.deepEqual(await send(asked,'/loop status'),{state:'output',name:'/loop',output:'No active loop.'});
  assert.deepEqual([rows.has(asked),dropped],[false,[asked]]);
 });
});

test('a /bg from a new chat keeps its own Conversation and leaves none of the chat it was typed in', async () => {
 await newChat(async({rows,send})=>{
  const conversation=randomUUID();
  const answer=await send(conversation,'/bg write the recap');
  assert.equal(answer.state,'background',JSON.stringify(answer));
  assert.deepEqual([...rows.keys()],[answer.conversation]);
 });
});

test('a first command in a project opens its Conversation in the project\'s folder, and a project not the Agent\'s is refused', async () => {
 await newChat(async({fake,state,rows,send,profile})=>{
  const folder=`${workFolder}/${profile}/launch`;
  state.projects.set(profile,{list:[{id:'p_launch',name:'Launch',slug:'launch',primary_path:folder,folders:[{path:folder,label:null,is_primary:true}]}],active:null});
  const conversation=randomUUID();
  const started=await send(conversation,'/plan a launch week',{project:'p_launch'});
  assert.equal(started.state,'started',JSON.stringify(started));
  assert.equal(fake.settings.sessions.get(rows.get(conversation)).cwd,folder);
  // Another Agent's project, or one deleted since: nothing runs, and no Conversation is left.
  const other=randomUUID(); const ran=state.ran.length;
  assert.deepEqual(await send(other,'/plan a launch week',{project:'p_other'}),{state:'failed',error:'conversationProjectMissing',status:409});
  assert.deepEqual([state.ran.length,rows.has(other)],[ran,false]);
 });
});

test('a new chat lists no command with nothing to act on, says so of one typed, and runs a first command once however often it is asked', async () => {
 await newChat(async({state,db,rows,send,at})=>{
  const conversation=randomUUID();
  const listed=await conversationCommands(db,at(conversation));
  const names=listed.commands.map(each=>each.name);
  assert.ok(names.includes('/plan')&&names.includes('/bundles')&&!names.includes('/undo')&&!names.includes('/title')&&!names.includes('/loop'),names.join(' '));
  assert.deepEqual(await send(conversation,'/title Launch'),{state:'refused',name:'/title',who:'fresh'});
  assert.deepEqual(await send(conversation,'/loop 5m check'),{state:'refused',name:'/loop',who:'manager'});
  assert.equal(rows.size,0);
  const sendKey=randomUUID();
  const [first,again]=[await send(conversation,'/plan a launch week',{sendKey}),await send(conversation,'/plan a launch week',{sendKey})];
  assert.equal(first.state,'started'); assert.deepEqual(again,first);
  assert.equal(state.ran.filter(each=>each.name==='plan'&&each.method==='slash.exec').length,1);
  assert.ok((await conversationCommands(db,at(conversation))).commands.some(each=>each.name==='/title'));
 });
});

test('a new chat\'s open list gets a Skill the Engine\'s first answer lacked, with no second opening', async () => {
 await newChat(async({fake,state,db,at,profile})=>{
  const place=at(randomUUID()); const signal=new AbortController().signal;
  fake.settings.skills.set(profile,new Map([['launch-report','---\nname: launch-report\n---\n'],['brand-voice-check','---\nname: brand-voice-check\n---\n']]));
  state.oldCatalog=['launch-report'];
  const opened=await conversationCommands(db,place);
  assert.deepEqual(opened.skills.map(each=>each.name),['/launch-report']);
  const told=await conversationCommands(db,place,{since:opened.version,signal});
  assert.deepEqual(told.skills.map(each=>each.name),['/launch-report','/brand-voice-check']);
  // Nothing changed since, and the page left: nothing is listed again.
  const left=new AbortController(); const waiting=conversationCommands(db,place,{since:told.version,signal:left.signal}); left.abort();
  assert.deepEqual(await waiting,{state:'same'});
 });
});

// #5173: what a Skill or a command writes is a message, so the board open beside the chat goes with it as with any other.
test('the message /plan or /moa writes names the board beside the chat, one that may not be named runs nothing, and a command that writes none names none', async () => {
 const map={kind:'whiteboard',id:randomUUID()}; let there=true;
 await newChat(async({state,send,rows})=>{
  const conversation=randomUUID(); const plain=randomUUID();
  assert.equal((await send(plain,'/plan a launch week')).state,'started'); assert.equal((await send(conversation,'/plan a launch week',{carry:[{board:map}]})).state,'started');
  const [without,withBoard]=state.submitted.map(one=>one.text);
  assert.deepEqual(carriedOf(withBoard),{words:without,carries:[{board:{...map,name:'Autumn map'}}]}); assert.deepEqual(carriedOf(without).carries,[]);
  assert.equal((await send(randomUUID(),'/moa which headline is better',{carry:[{board:map}]})).state,'started');
  assert.deepEqual(carriedOf(state.submitted.at(-1).text),{words:'which headline is better',carries:[{board:{...map,name:'Autumn map'}}]});
  there=false; const ran=state.ran.length; const other=randomUUID();
  assert.deepEqual(await send(other,'/plan a launch week',{carry:[{board:map}]}),{state:'failed',error:'carriedGone',status:409});
  assert.deepEqual([state.ran.length,rows.has(other)],[ran,false],'nothing ran, and no Conversation is left');
  state.outputs.set('bundles','No Skill bundles yet.'); assert.equal((await send(conversation,'/bundles',{carry:[{board:map}]})).state,'output');
 },()=>there?[{id:map.id,title:'Autumn map',archived:false}]:[]);
});

// #5571: the page draws the words the session will hold, so the message sent and the Engine's row of it are one.
test('the Turn a command starts answers the words the session will hold: /moa\'s without the command, /plan\'s and a Skill\'s as typed', async () => {
 await newChat(async({fake,state,send,profile})=>{
  fake.settings.skills.set(profile,new Map([['launch-report','---\nname: launch-report\ndescription: Write it\n---\n\nWrite it.\n']]));
  const conversation=randomUUID();
  // The live line another page of the Conversation draws holds the same words, never the prompt the command wrote.
  const sentAs=async text=>{ const answer=await send(conversation,text);
   const told=chatOf(conversation).events.findLast(event=>event.kind==='sent');
   assert.deepEqual([answer.state,told?.text],['started',answer.words]);
   while(openTurn(conversation)) await new Promise(done=>setTimeout(done,5));
   return answer.words; };
  assert.equal(await sentAs('/moa which headline is better'),'which headline is better');
  assert.equal(await sentAs('/plan a launch week'),'/plan a launch week');
  assert.equal(await sentAs('/learn how we write a caption'),'/learn how we write a caption');
  assert.equal(await sentAs('/blueprint morning-brief'),'/blueprint morning-brief');
  // A command of the Agent's own that names another one answers as that one does.
  state.quick.set('best','alias → /moa'); assert.equal(await sentAs('/best which headline is better'),'which headline is better');
  assert.equal(await sentAs('/launch-report for March'),'/launch-report for March');
 });
});

// #5574: a /moa message's "@" files are staged on the Engine as any message's are.
test('an image named with "@" in a /moa message is staged and goes with it', async () => {
 await newChat(async({fake,state,send,profile})=>{
  fake.settings.files.set(`/opt/data/work/${profile}`,[{name:'shot.png',size:4,mtime:1}]); fake.settings.fileBytes.set(`${workFolder}/${profile}/shot.png`,{body:new Uint8Array(4)});
  const sent=await send(randomUUID(),'/moa which headline is better @image:shot.png'); assert.equal(sent.state,'started',JSON.stringify(sent));
  assert.deepEqual(state.attached.map(({kind,name})=>[kind,name]),[['image','shot.png']]);
 });
});

// #5585: /goal with words and /blueprint with a name answer a message to send too; /goal's control words do not.
test('the message /goal or /blueprint writes names the board beside the chat, one that may not be named sets no goal, and /goal pause names none', async () => {
 const map={kind:'whiteboard',id:randomUUID()}; let there=true; const carry=[{board:map}]; const board=[{board:{...map,name:'Autumn map'}}];
 await newChat(async({state,send})=>{
  const conversation=randomUUID();
  assert.equal((await send(conversation,'/goal ship the launch page',{carry})).state,'started');
  assert.deepEqual(carriedOf(state.submitted.at(-1).text),{words:'ship the launch page',carries:board});
  assert.equal((await send(randomUUID(),'/blueprint morning-brief',{carry})).state,'started');
  assert.deepEqual(carriedOf(state.submitted.at(-1).text).carries,board);
  there=false; const before=[state.ran.length,state.submitted.length];
  assert.deepEqual(await send(conversation,'/goal ship the next page',{carry}),{state:'failed',error:'carriedGone',status:409});
  assert.deepEqual([state.ran.length,state.submitted.length],before);
  assert.equal((await send(conversation,'/goal pause',{carry})).state,'output'); assert.equal(state.submitted.length,before[1]);
 },()=>there?[{id:map.id,title:'Autumn map',archived:false}]:[]);
});

test('a file and an image named with "@" in a /goal or /blueprint message are staged and named in it, and the goal keeps the words typed', async () => {
 await newChat(async({fake,state,send,profile})=>{
  fake.settings.files.set(`/opt/data/work/${profile}`,['shot.png','notes.md'].map(name=>({name,size:4,mtime:1})));
  for(const name of ['shot.png','notes.md']) fake.settings.fileBytes.set(`${workFolder}/${profile}/${name}`,{body:new Uint8Array(4)});
  const conversation=randomUUID();
  const goal=await send(conversation,'/goal ship what @file:notes.md says, like @image:shot.png'); assert.equal(goal.state,'started',JSON.stringify(goal));
  assert.deepEqual(state.attached.map(({kind,name})=>[kind,name]),[['file','notes.md'],['image','shot.png']]);
  assert.match(goal.words,/^ship what @file:\S*\/\S*notes\S*\.md says, like @image:shot\.png$/); assert.ok(state.submitted.at(-1).text.startsWith(goal.words));
  assert.deepEqual([...state.goals.values()].map(each=>each.title),['ship what @file:notes.md says, like @image:shot.png']);
  // The Engine's message holds only the automation's name, so what was named after it follows it.
  const automation=await send(randomUUID(),'/blueprint morning-brief @file:notes.md'); assert.equal(automation.state,'started',JSON.stringify(automation));
  assert.match(automation.words,/^\/blueprint morning-brief\n\n@file:\S*\/\S*notes\S*\.md$/);
  // One that is not there sets no goal.
  const ran=state.ran.length; assert.equal((await send(conversation,'/goal read @file:gone.md')).error,'conversationReferenceMissing'); assert.equal(state.ran.length,ran);
 });
});

// #5574: the Engine spends /moa's model on the Turn that runs, so gtmworks does not ask for it then.
test('/moa sent while the Agent works, or while a message waits for its limit\'s reset, says it is busy: the Engine gets nothing, and the waiting retry stays', async () => {
 await newChat(async({fake,state,send,profile})=>{
  fake.settings.files.set(`/opt/data/work/${profile}`,[{name:'shot.png',size:4,mtime:1}]); fake.settings.fileBytes.set(`${workFolder}/${profile}/shot.png`,{body:new Uint8Array(4)});
  const refused=async conversation=>{
   const before=[state.ran.length,state.submitted.length];
   for(const words of ['which headline is better','which is better @image:shot.png']) assert.deepEqual(await send(conversation,`/moa ${words}`),{state:'busy',name:'/moa'});
   assert.deepEqual([state.ran.length,state.submitted.length,state.attached.length],[...before,0]);
  };
  const working=randomUUID();
  assert.equal((await send(working,'/plan a launch week\nDELAY 5')).state,'started');
  await refused(working);
  // Held only once the fake model is called: a release before that would miss it.
  await until(()=>state.held.size,'the Turn to be held');
  for(const live of state.held.keys()) state.release(live);
  await until(()=>!openTurn(working),'the Turn to end');
  const limited=randomUUID();
  assert.equal((await send(limited,'/plan a launch week\nLIMIT 60')).state,'started');
  const retry=await until(()=>scheduledRetry(limited),'the retry to be scheduled');
  await refused(limited);
  assert.deepEqual(scheduledRetry(limited),retry);
 });
});

// #5574: the Engine answers a long goal the last message already said with an instruction of its own.
test('a /goal in the words the last message said is sent and drawn in the goal\'s own words, never the Engine\'s instruction', async () => {
 await newChat(async({state,send})=>{
  const conversation=randomUUID(); const words=`Write the launch week, a post a day. ${'Keep each one short and warm. '.repeat(14)}`.trim();
  for(const time of [1,2]) {
   const {state:went,words:drawn}=await send(conversation,`/goal ${words}`);
   assert.deepEqual([went,drawn,state.submitted.at(-1).text],['started',words,words],`time ${time}`);
   await until(()=>!openTurn(conversation),'the Turn to end');
  }
 });
});

// /undo puts back what it took as the person typed it. The message that begins a goal's or a loop's Turn is the Engine's
// instruction to the Agent, never the person's words, and a command's message goes back as the command.
test('/undo gives back nothing of a message the Engine wrote, and a command\'s message as the command',async()=>{
 await newChat(async({fake,send,as})=>{
  as('manager');
  const conversation=randomUUID(); await send(conversation,'/plan a launch week');
  await until(()=>!chatOf(conversation)?.turn&&!chatOf(conversation)?.waiting.length,'the Turn to end');
  for(const [written,given] of [
   ['[Continuing toward your standing goal]\nGoal: write the notes\n\nContinue working toward this goal.',''],
   ['[/loop wakeup #2, every 30s]\nRecurring task: check the inbox',''],
   ['[IMPORTANT: The user has invoked the "launch-report" skill, indicating they want you to follow its instructions. The full skill content is loaded below.]\n\nWrite it.\n\nThe user has provided the following instruction alongside the skill invocation: for May','/launch-report for May'],
   ['the person\'s own words','the person\'s own words'],
  ]) {
   const chat=[...fake.settings.chat.live.values()].at(-1);
   fake.settings.chat.begin(chat,written);
   await until(()=>!chat.running,'the Turn to end');
   assert.equal((await send(conversation,'/undo')).text,given);
  }
 });
});

// ADR 0072: the copies of what people sent in private Conversations lie in the Agent's attachments/ folder (#3558).
test('"@" lists and sends nothing of the work folder\'s attachments/ for anyone but an Administrator, and the person\'s own attached file still goes',async()=>{
 await newChat(async({fake,state,db,service,send,profile,as,at})=>{
  fake.settings.files.set(`/opt/data/work/${profile}`,[{name:'attachments',isFolder:true},{name:'notes.md',size:4,mtime:1}]);
  fake.settings.files.set(`/opt/data/work/${profile}/attachments`,[{name:'salaries.csv',size:4,mtime:1}]);
  fake.settings.fileBytes.set(`${workFolder}/${profile}/attachments/salaries.csv`,{body:new Uint8Array(4)});
  const listed=async folder=>{ const {company,person,conversation}=at(randomUUID()); const read=/** @type {any} */(await conversationReferences(db,{company,person,conversation,agent:at(conversation).agent,folder})); return read.entries.map(entry=>entry.name).sort(); };
  const message=(text,more={})=>startConversationTurn(db,service,{...at(randomUUID()),message:text,sendKey:randomUUID(),...more});
  assert.deepEqual(await listed(''),['notes.md']);
  assert.deepEqual(await listed('attachments'),[]);
  for(const words of ['read @file:attachments/salaries.csv','read @folder:attachments']) {
   assert.equal((await message(words)).error,'conversationReferenceMissing',words);
   assert.equal((await send(randomUUID(),`/moa ${words}`)).error,'conversationReferenceMissing',words);
  }
  assert.deepEqual(state.attached,[],'nothing of the folder reached the Engine');
  const own=await message('sum this',{files:[{name:'mine.csv',type:'text/csv',body:new Uint8Array(4)}]});
  assert.equal(own.state,'started',JSON.stringify(own));
  assert.deepEqual(state.attached.map(each=>each.name),['mine.csv']);
  as('owner');
  assert.deepEqual(await listed(''),['attachments','notes.md']);
  assert.deepEqual(await listed('attachments'),['mine.csv','salaries.csv'],'the copy of their own file was made');
  assert.equal((await message('read @file:attachments/salaries.csv')).state,'started');
 });
});
