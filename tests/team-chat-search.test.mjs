import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { fakeHermes } from './fake-hermes.mjs';
import { searchProfiles } from '../lib/engine/sessions.mjs';
import { forgetOlderPlugins } from '../lib/engine/older-plugin.mjs';
import { withCites } from '../lib/cites.mjs';
import { withMarks } from '../lib/team-chat-marks.mjs';

// #5082: the one search box finds the words said in Team chats. The box's own server action runs here as it is: the Engine is
// the fake Hermes, and who is asking, their Conversations and the Agents they are shown are played (`world`), as the database
// answers them for that person.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
const at=path=>new URL(path,root).href;
const played=(url,names)=>({shortCircuit:true,url:`data:text/javascript,${encodeURIComponent(`${url?`export * from ${JSON.stringify(url)};`:''}${names.map(name=>`export const ${name}=(...given)=>globalThis.searchWorld.${name}(...given);`).join('')}`)}`});
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(/\/app\/all-conversations-actions\.ts$/.test(context.parentURL??'')) {
  if(base?.href===at('lib/supabase')) return played(null,['supabase']);
  if(base?.href===at('lib/conversation-list')) return played(null,['personConversations']);
  if(base?.href===at('lib/all-conversations')) return played(null,['conversationPage']);
  if(base?.href===at('lib/diagnostics.mjs')) return {shortCircuit:true,url:'data:text/javascript,export const withActionLog=(name,act)=>act;'};
  if(base?.href===at('lib/engine/handle.mjs')) return played(base.href,['companyEngine','seenAgents']);
 }
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {searchBoxMessages}=await import('../app/all-conversations-actions.ts');
const {saidAround}=await import('../lib/team-chat-search.ts');
const {drawn}=await import('../lib/team-chat.ts');
const {pageMessages}=await import('../lib/conversation-messages.ts');
const {teamFiles}=await import('../lib/team-chat-files.ts');

const company='10000000-0000-4000-8000-000000000001';
const agent=(n,name)=>({agent:`30000000-0000-4000-8000-00000000000${n}`,name,profile:`ag-0000000000000000000000000000000${n}`});
const lead=agent(1,'Lead'), reach=agent(2,'Reach');
const mona='20000000-0000-4000-8000-000000000001', omar='20000000-0000-4000-8000-000000000002';
const names={['a'.repeat(32)]:'Mona Adel',['b'.repeat(32)]:'Omar'};
const started=Math.floor(Date.now()/1000)-3600; let row=0;
const said=(words,by='a',name='Mona',more={})=>({role:'user',content:`Message from ${name}: ${words}`,platform_message_id:`bot:${by.repeat(32)}`,timestamp:started+ ++row,message_uid:`uid-${row}`,...more});
const reply=(content,more={})=>({role:'assistant',content,finish_reason:'stop',timestamp:started+ ++row,message_uid:`uid-${row}`,...more});

/** The box's answer for `person`, who has `conversations` and is shown `shown`. */
async function ask(fake,q,{person=omar,shown=[lead,reach],conversations=[],engine=true}={}) {
 globalThis.searchWorld={
  supabase:async()=>({auth:{getUser:async()=>({data:{user:{id:person}}})},rpc:async(name,given)=>name==='team_chat_writer_names'
   ?{data:given.deliveries.map(delivery_id=>({delivery_id,name:names[delivery_id]})),error:null}:{data:true,error:null},
   from:()=>{ const row={role:'viewer',status:'active'}; const query=new Proxy({},{get:(_,key)=>key==='then'?undefined:['single','maybeSingle'].includes(key)?async()=>({data:row,error:null}):()=>query}); return query; }}),
  personConversations:async()=>conversations,seenAgents:async()=>shown,conversationPage:async()=>null,
  companyEngine:async()=>engine?{searchProfiles:(text,asked)=>searchProfiles({address:fake.address,managementAddress:fake.managementAddress,key:'test-only-key'},text,asked)}:null,
 };
 return searchBoxMessages(company,q);
}
const chat=(fake,one,messages)=>{ const id=`chat-${one.name}`; fake.settings.botChats.set(one.profile,{id,title:'Bot Chat'}); fake.settings.sessions.set(id,{profile:one.profile,started_at:started,messages}); };
const session=(fake,one,id,words)=>fake.settings.sessions.set(id,{profile:one.profile,started_at:started,messages:[{role:'user',content:words,timestamp:started}]});
const conversation=(id,one)=>({id,session:id,profile:one.profile,archived:false});
const lines=answer=>answer.team.map(hit=>[hit.agent===lead.agent?'Lead':'Reach',hit.who,hit.snippet]);
// What the Engine was asked to search since `from`, by the plugin's route.
const searches=(fake,route,from=0)=>fake.settings.managementRequests.slice(from).filter(one=>one.path===`/api/plugins/gtmworks/${route}`).map(one=>one.body);
const withFake=run=>async()=>{ const fake=await fakeHermes(); try { await run(fake); } finally { await fake.close(); } };

test('a Member\'s words and the Agent\'s are each found by another Member who may read the chat, under the numbers its page draws',withFake(async fake=>{
 const asked=said('Which reels fit the heron launch?'); const told=reply('Three reels for the **Heron** launch are ready.');
 chat(fake,lead,[asked,told]);
 const answer=await ask(fake,'heron');
 assert.deepEqual(lines(answer),[['Lead','Mona Adel','…reels fit the heron launch?'],['Lead','Lead','…reels for the Heron launch are ready.']]);
 assert.equal(answer.failed,false);
 const page=drawn({messages:[asked,told],context:[asked,told],from:0,newest:true,names:new Map(),agentName:'Lead',agents:new Map(),waits:new Map(),files:teamFiles(lead.profile)});
 assert.deepEqual(answer.team.map(hit=>[hit.message,hit.at]),page.map(message=>[message.id,message.created_at]));
 // A Viewer reads a Team chat too, and a name that could not be read is left out, never another's.
 names['c'.repeat(32)]=undefined; chat(fake,lead,[said('the heron','c')]);
 assert.deepEqual(lines(await ask(fake,'heron')),[['Lead','','the heron']]);
}));

test('a Team chat of an Agent the person is not shown, or no longer is, is never found nor asked for',withFake(async fake=>{
 chat(fake,lead,[said('the heron plan')]); chat(fake,reach,[said('the secret heron budget'),reply('The heron budget is 900.')]);
 // The person has a Conversation with that Agent from when they saw it: their own words stay theirs, its Team chat does not.
 session(fake,reach,'own-reach','my own heron note');
 const conversations=[conversation('own-reach',reach)];
 const before=await ask(fake,'heron',{conversations});
 assert.deepEqual(lines(before).map(([name])=>name),['Lead','Reach','Reach']);
 const sent=fake.settings.managementRequests.length;
 const after=await ask(fake,'heron',{conversations,shown:[lead]});
 assert.deepEqual([lines(after),after.failed],[[['Lead','Mona Adel','the heron plan']],false]);
 assert.ok(!/budget|secret|Reach/.test(JSON.stringify(after.team)));
 // The Engine was not asked for that chat at all.
 const bodies=searches(fake,'session-searches',sent).flatMap(body=>body.profiles.map(one=>[one.profile,one.chat??false]));
 assert.deepEqual(bodies.sort(),[[lead.profile,true],[reach.profile,false]]);
 // None at all when the Agents could not be read, and that is said.
 const unread=await ask(fake,'heron',{conversations,shown:null});
 assert.deepEqual([unread.team,unread.items.map(item=>item.id),unread.failed],[[],['own-reach'],true]);
}));

test('another person\'s private Conversation is never found, though the Agent\'s Team chat is',withFake(async fake=>{
 session(fake,lead,'monas','Mona\'s private heron'); session(fake,lead,'omars','Omar\'s own heron'); chat(fake,lead,[said('the team heron')]);
 const answer=await ask(fake,'heron',{person:omar,conversations:[conversation('omars',lead)]});
 assert.deepEqual([answer.items.map(item=>item.id),lines(answer)],[['omars'],[['Lead','Mona Adel','the team heron']]]);
 assert.ok(!JSON.stringify(answer).includes('private'));
 const other=await ask(fake,'heron',{person:mona,conversations:[conversation('monas',lead)]});
 assert.deepEqual(other.items.map(item=>item.id),['monas']);
}));

test('a tool\'s output, a call, the Engine\'s own notes, a file\'s name, a cited reply and a message answered are not what was said',withFake(async fake=>{
 const call={id:'c1',type:'function',function:{name:'terminal',arguments:'{"command":"heron"}'}};
 chat(fake,lead,[
  reply('Looking for the heron.',{tool_calls:[call],finish_reason:'tool_calls'}),{role:'tool',tool_call_id:'c1',tool_name:'terminal',content:'heron: found',timestamp:started},
  {role:'user',content:'[System: The active model for this chat has changed to heron]',display_kind:'model_switch',timestamp:started,message_uid:'note'},
  {role:'user',content:'heron, from the Engine itself',timestamp:started,message_uid:'plain'},
  said('good morning','a','Heron Smith'),
  said(withCites('make it shorter',[{reply:1,at:0,quote:'The heron plan',comment:''}])),
  said(withMarks('yes, go on',{to:{id:1,own:true,name:'',quote:'The heron plan'},told:[{message:1,reaction:'good',names:['Omar'],quote:'The heron plan'}]})),
  said('@file:/work/a/x.pdf','a','Mona',{content:'@file:/work/a/heron.pdf\n\nMessage from Mona: read it'}),
 ]);
 assert.deepEqual(await ask(fake,'heron'),{items:[],team:[],away:[],failed:false});
}));

test('the message the Engine begins a goal\'s or a loop\'s Turn with is never found, and the Agent\'s answer to it is (#5069)',withFake(async fake=>{
 const own=(content,more={})=>({role:'user',content,display_kind:'internal_notification',timestamp:started+ ++row,message_uid:`uid-${row}`,...more});
 chat(fake,lead,[own('[Continuing toward your standing goal]\nGoal: heron\n\nTake the next concrete step.'),reply('The heron page is up.'),own('[/loop wakeup #2, every 5m]\nRecurring task: watch the heron page'),own('[Continuing toward your standing goal]\nGoal: heron',{display_kind:'hidden'})]);
 assert.deepEqual(lines(await ask(fake,'heron')),[['Lead','Lead','The heron page is up.']]);
 assert.deepEqual(lines(await ask(fake,'concrete step')),[]);
}));

test('the words at the end of the longest message are found, and no words the page takes out of a reply are shown',withFake(async fake=>{
 chat(fake,lead,[said(`${'x'.repeat(19994)} heron`)]);
 assert.deepEqual(lines(await ask(fake,'heron')),[['Lead','Mona Adel','…heron']]);
 // A reply that says them only where its page draws nothing is no result: the Engine's own snippet is never shown.
 chat(fake,lead,[reply(`Done.\n\nMEDIA:/work/a/heron.pdf\n\n${'far '.repeat(6000)}`)]);
 assert.deepEqual((await ask(fake,'heron')).team,[]);
}));

test('up to four messages of a chat, one of each chat in turn, eight in all',withFake(async fake=>{
 const third=agent(3,'Third');
 for(const one of [lead,reach,third]) chat(fake,one,Array.from({length:6},(_,n)=>reply(`heron ${one.name} ${n}`)));
 const alone=await ask(fake,'heron',{shown:[lead]});
 assert.deepEqual(alone.team.map(hit=>hit.snippet),[0,1,2,3].map(n=>`heron Lead ${n}`));
 assert.equal(new Set(alone.team.map(hit=>hit.message)).size,4);
 const all=await ask(fake,'heron',{shown:[lead,reach,third]});
 assert.deepEqual(all.team.map(hit=>hit.snippet),['Lead 0','Reach 0','Third 0','Lead 1','Reach 1','Third 1','Lead 2','Reach 2'].map(words=>`heron ${words}`));
}));

test('one Agent whose Engine does not answer, or a plugin from before this, leaves the rest in place and says so',withFake(async fake=>{
 chat(fake,lead,[said('the heron plan')]); chat(fake,reach,[said('a heron too')]); session(fake,lead,'own','my heron');
 const conversations=[conversation('own',lead)];
 fake.settings.sessionSearchFails.add(reach.profile);
 const partly=await ask(fake,'heron',{conversations});
 assert.deepEqual([partly.items.map(item=>item.id),lines(partly),partly.failed],[['own'],[['Lead','Mona Adel','the heron plan']],true]);
 fake.settings.sessionSearchFails.clear();
 // A Team chat alone that cannot be searched takes nothing from the person's own Conversations with that Agent.
 fake.settings.chatSearchFails=true;
 const own=await ask(fake,'heron',{conversations});
 assert.deepEqual([own.items.map(item=>item.id),own.team,own.failed,own.older],[['own'],[],true,undefined]);
 fake.settings.chatSearchFails=false;
 // A plugin that takes no notice of a Team chat finds the person's own as it did, and that is no failed read.
 fake.settings.chatSearchGone=true; fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['POST /session-searches']}; forgetOlderPlugins();
 const earlier=await ask(fake,'heron',{conversations});
 assert.deepEqual([earlier.items.map(item=>item.id),earlier.team,earlier.failed,earlier.older],[['own'],[],false,true]);
 fake.settings.chatSearchGone=false; fake.settings.earlierPlugin=null; forgetOlderPlugins();
 const none=await ask(fake,'heron',{conversations,engine:false});
 assert.deepEqual(none,{items:[],team:[],away:[],failed:true});
 // An Agent whose Team chat nobody has opened yet has nothing to find, and nothing failed.
 fake.settings.botChats.clear();
 assert.deepEqual(await ask(fake,'heron'),{items:[],team:[],away:[],failed:false});
}));

// #5465: asked one by one, 20 Agents were 20 requests in seven rounds, and most of the box's time.
test('with 20 Agents one search is one request, which names no Agent the person is not shown',withFake(async fake=>{
 const all=Array.from({length:21},(_,n)=>({...agent(1,`Agent ${n}`),agent:`30000000-0000-4000-8000-0000000001${String(n).padStart(2,'0')}`,profile:`ag-${String(n).padStart(32,'0')}`}));
 for(const one of all) chat(fake,one,[said(`the heron of ${one.name}`)]);
 const [hidden,...shown]=all; session(fake,shown[4],'own','my heron'); session(fake,shown[4],'put','an old heron');
 const answer=await ask(fake,'heron',{shown,conversations:[conversation('own',shown[4])]});
 assert.deepEqual([answer.items.map(item=>item.id),answer.team.length,answer.failed],[['own'],8,false]);
 const asked=searches(fake,'session-searches');
 assert.equal(asked.length,1); assert.equal(asked[0].profiles.length,20);
 assert.deepEqual(asked[0].profiles.map(one=>[one.profile,one.sessions,one.chat]).sort(),shown.map((one,n)=>[one.profile,n===4?['own']:[],true]).sort());
 assert.ok(!JSON.stringify(asked).includes(hidden.profile));
 assert.deepEqual(fake.settings.managementRequests.filter(one=>/search/.test(one.path)).length,1);
 // The Conversations put away are one request more, for their own Agents and no Team chat.
 const from=fake.settings.managementRequests.length;
 const more=await ask(fake,'heron',{shown,conversations:[conversation('own',shown[4]),{...conversation('put',shown[4]),title:'Old',agent:shown[4].agent,agentName:'',at:''}].map((one,n)=>({...one,archived:n===1}))});
 assert.deepEqual(more.items.map(item=>item.id),['own','put']);
 assert.deepEqual(searches(fake,'session-searches',from).map(body=>body.profiles.length),[20,1]);
 assert.deepEqual(searches(fake,'session-searches',from)[1].profiles,[{profile:shown[4].profile,sessions:['put']}]);
}));

test('an answer longer than one Agent\'s may be is read whole',withFake(async fake=>{
 const shown=[1,2,3,4,5].map(n=>agent(n,`Agent ${n}`));
 for(const one of shown) chat(fake,one,Array.from({length:20},()=>said(`heron ${'x'.repeat(50000)}`)));
 const long=await ask(fake,'heron',{shown});
 assert.deepEqual([long.team.length,long.failed],[8,false]);
}));

test('a plugin from before the one request is asked for a few Agents at a time, and those that do not answer hold back neither the others nor the person\'s own',withFake(async fake=>{
 fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['POST /session-searches']}; forgetOlderPlugins();
 const shown=Array.from({length:9},(_,n)=>agent(n+1,`Agent ${n}`)); let asking=0,most=0; const asked=[];
 for(const one of shown) chat(fake,one,[said('the heron plan')]);
 fake.settings.sessionSearchHold=async profile=>{ asked.push(profile); most=Math.max(most,++asking); await new Promise(resolve=>setTimeout(resolve,5)); asking--; };
 const before=await ask(fake,'heron',{shown});
 assert.deepEqual([asked.length,most,before.team.length,before.failed],[9,3,8,false]);
 // The first three hang until every other was asked, then fail.
 asked.length=0; const all=Promise.withResolvers(); for(const one of shown.slice(0,3)) fake.settings.sessionSearchFails.add(one.profile);
 fake.settings.sessionSearchHold=async profile=>{ asked.push(profile); if(asked.length===9) all.resolve(); if(shown.findIndex(one=>one.profile===profile)<3) await all.promise; };
 const answer=await ask(fake,'heron',{shown});
 assert.deepEqual([asked.length,answer.team.length,answer.failed],[9,6,true]);
 forgetOlderPlugins();
}));

test('the words round a match are one line, cut between words, where most of the words typed stand together',()=>{
 assert.equal(saidAround('The\n\n**plan** is\tready',['plan']),'The **plan** is ready');
 const long=`${'far '.repeat(30)}the launch of the heron ${'and more '.repeat(40)}`;
 const cut=saidAround(long,['launch','heron']);
 assert.match(cut,/^…(far )+the launch of the heron and more .*…$/); assert.ok(cut.length<=162);
 assert.match(saidAround(`heron ${'x '.repeat(200)}the heron launch`,['heron','launch']),/^….*the heron launch$/);
 assert.equal(saidAround('حملة الإعلانات الجديدة',['الإعلانات']),'حملة الإعلانات الجديدة');
 assert.match(saidAround(`${'x'.repeat(500)}-heron${'y'.repeat(500)}`,['heron']),/^…heron/);
 // The first of the places as good as each other, and a word said again counts once.
 assert.match(saidAround(`one heron ${'x '.repeat(200)}heron heron heron ${'x '.repeat(200)}`,['heron']),/^one heron/);
 // A message that says them ten thousand times is cut in one pass.
 const from=performance.now(); assert.match(saidAround('a '.repeat(10000),['a']),/^a a .*…$/); assert.ok(performance.now()-from<500);
 // Inside another word, or nowhere: nothing to show.
 assert.equal(saidAround('the herons and sheron',['heron']),'the herons and sheron');
 assert.equal(saidAround('sheron',['heron']),null);
});

// #5299: a private Conversation's result opens it at the message, so it names the one its own page draws.
test('a hit in the person\'s own Conversation names the message its page draws, and none where it draws none',withFake(async fake=>{
 const call={id:'c1',type:'function',function:{name:'terminal',arguments:'{}'}};
 const own=(id,messages)=>{ fake.settings.sessions.set(id,{profile:lead.profile,started_at:started,messages}); return conversation(id,lead); };
 const asks={role:'user',content:'Which heron fits?',timestamp:started,message_uid:'own-1'}; const answers=reply('The **heron** on the left.');
 const beside=reply('Looking at the crane now.',{tool_calls:[call],finish_reason:'tool_calls'});
 const conversations=[own('asked',[asks,answers]),own('beside',[{...asks,content:'Look around',message_uid:'own-2'},beside,{role:'tool',tool_call_id:'c1',tool_name:'terminal',content:'ok',timestamp:started},reply('Done.')]),
  own('told',[{role:'user',content:'Name a bird',timestamp:started,message_uid:'own-3'},reply('A pelican.')])];
 const drawnIn=messages=>pageMessages(messages,[],[],'Lead',{profile:lead.profile},true).map(message=>[message.author,message.id]);
 const [[,question]]=drawnIn([asks,answers]);
 assert.deepEqual((await ask(fake,'heron',{conversations})).items,[{id:'asked',snippet:'Which heron fits?',message:question}]);
 assert.equal(question,drawnIn([asks])[0][1]);
 // An Agent's words, under the reply's own number; those beside a call are drawn inside its steps.
 const pelican=(await ask(fake,'pelican',{conversations})).items; const said=fake.settings.sessions.get('told').messages;
 assert.deepEqual(pelican,[{id:'told',snippet:'A pelican.',message:drawnIn(said)[1][1]}]);
 assert.deepEqual((await ask(fake,'crane',{conversations})).items,[{id:'beside',snippet:'Looking at the crane now.'}]);
 // A plugin from before it names none.
 fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['POST /session-search','POST /session-searches']}; forgetOlderPlugins();
 assert.deepEqual((await ask(fake,'pelican',{conversations})).items,[{id:'told',snippet:'A pelican.'}]);
}));
