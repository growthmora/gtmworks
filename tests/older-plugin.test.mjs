import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { engineServing } from './engine-records.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { inReadScope } from '../lib/engine/read-scope.mjs';
import { readPath } from '../lib/engine/read-paths.mjs';
import { forgetOlderPlugins } from '../lib/engine/older-plugin.mjs';
import { pluginRoutes } from '../scripts/plugin-before.mjs';
import { pluginRevision, releasePlugin } from '../lib/engine/plugin.mjs';

// #4491: a Company's Engine may still run the plugin of an earlier release. What that plugin lacks is told apart from a
// fault, on every call to it, and a write it does not know is refused before anything is stored.
const profile=`ag-${'a'.repeat(32)}`;
const card=`t_${'1'.repeat(8)}`;
/** @param {(on:any,fake:any)=>Promise<void>} work */
async function withEngine(work) {
 const company=randomUUID(); const fake=await engineServing(company); forgetOlderPlugins();
 const main=companyProfile(company);
 try {
  for(const name of [profile,main]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
   fake.settings.cron.set(profile,[{id:'0123456789ab',name:'Leads',prompt:'Say them.',schedule:{kind:'cron',expr:'0 9 * * *'},enabled:true,state:'scheduled',script:'gtmworks-look-0123456789ab.py'},
    {id:'ab0123456789',name:'Plan',prompt:'Plan it.',schedule:{kind:'cron',expr:'0 10 * * *'},enabled:true,state:'scheduled',script:'gtmworks-after-ab0123456789.py'},
    {id:'cd0123456789',name:'Once',prompt:'Say it once.',schedule:{kind:'once',run_at:'2026-01-01T09:00:00.000Z'},enabled:false,state:'completed'}]);
  fake.settings.hubCatalogue.set('official/one/pdf',{name:'pdf',description:'',source:'official',trust_level:'builtin',text:'',verdict:'safe',policy:'allow',version:2});
  fake.settings.hubInstalled.set(profile,new Map([['pdf',{identifier:'official/one/pdf',source:'official',trust_level:'builtin',version:1,edited:false}]]));
  fake.settings.sessions.set('s1',{profile,messages:[{id:1,role:'user',content:'Hello',timestamp:Date.now()/1000}]});
  fake.settings.defaultPool={'openai-codex':[{id:'chatgpt1',auth_type:'oauth',source:'manual:device_code',label:'sales@example.com',access_token:'t0'}]};
  const engine=/** @type {any} */(await companyEngine(company));
  await work(name=>name==='board'?engine:engine.on(name===undefined?main:name),fake);
 } finally { await fake.close(); }
}
const asked=fake=>fake.settings.managed.splice(0).filter(one=>one.method!=='GET').map(one=>`${one.method} ${String(one.path).split('?')[0]}`);

const days={profiles:[profile],days:7};
const look={source:'odoo',kind:'crm.lead',filter:null};
// Each act that needs a route of the plugin, with that route, asked through the Engine handle as the app asks it.
/** @type {[string,string,(on:any)=>Promise<{state:string,older?:boolean}>][]} */
const acts=[
 ['quick commands read','GET /quick-commands',on=>on(profile).quickCommands.read()],
 ['a quick command added','PUT /quick-commands',on=>on(profile).quickCommands.add({name:'weekly',target:'/goal Write it'})],
 ['a quick command removed','DELETE /quick-commands',on=>on(profile).quickCommands.remove('weekly')],
 ['webhooks read','POST /webhooks',on=>on(profile).webhooks.read()],
 ['a webhook made','POST /webhooks',on=>on(profile).webhooks.create({name:'lead',events:[],prompt:'Say hello.'})],
 ['a webhook turned off','POST /webhooks',on=>on(profile).webhooks.toggle({name:'lead',enabled:false})],
 ['a webhook deleted','POST /webhooks',on=>on(profile).webhooks.remove('lead')],
 ['hub Skills read','GET /hub-skills',on=>on(profile).hub.installed()],
 ['a hub Skill updated','POST /hub-updates',on=>on(profile).hub.update({name:'pdf'})],
 ['an Agent\'s plugins read','GET /agent-plugins',on=>on(profile).plugins.read()],
 ['an Agent\'s plugin switched off','POST /agent-plugins',on=>on(profile).plugins.switch({name:'paper-stamp',on:false})],
 ['a file uploaded','POST /library-files',on=>on(profile).files.upload({name:'a.txt',body:new Uint8Array([1])})],
 ['a folder made','POST /library-folders',on=>on(profile).files.makeFolder({name:'plans'})],
 ['a file deleted','DELETE /library-files',on=>on(profile).files.remove({name:'a.txt',root:'work'})],
 ['an Agent renamed','POST /agent-names',on=>on().plugin.renameAgent({profile,name:'Sara'})],
 ['an unnamed Agent named','POST /agent-names/if-empty',on=>on().plugin.nameUnnamedAgent({profile,name:'Sara'})],
 ['what Agents changed outside read','GET /outward-acts',on=>on().plugin.outwardActs({})],
 ['team acts read','GET /agent-acts',on=>on().plugin.agentActs({})],
 ['a session marked','POST /owner-sessions',on=>on().plugin.markOwner({session:'s1',person:'p1'})],
 ['a mark given the models offered','POST /owner-sessions/offered',on=>on().plugin.settleOwner({session:'s1',marked:1,access:[]})],
 ['a session\'s mark taken off','DELETE /owner-sessions',on=>on().plugin.forgetOwnerSession({session:'s1'})],
 ['a person\'s marks taken off','DELETE /owner-sessions',on=>on().plugin.forgetOwner({person:'p1'})],
 ['a Plan card\'s Run granted','POST /plan-grants',on=>on(profile).plugin.grantPlanRun({session:'s1',grant:'g',board:'b',card:'c',mention:'m'})],
 ['a new webhook\'s secret copied','POST /webhook-secrets',on=>on(profile).plugin.webhookSecret({copy:'0'.repeat(32),person:'p1'})],
 ['a Card\'s line changed','POST /card-lines',on=>on('board').board.changeLine({card,line:'sales',person:'Mona'})],
 ['a Card\'s title edited','POST /card-edits',on=>on('board').board.editText({card,person:'Mona',was:'Old',title:'New'})],
 ['a line\'s Skill removed','DELETE /line-skills',on=>on().skills.removeLineSkill({space:`cs-${'c'.repeat(32)}`,slug:'sales'})],
 ['open Conversations refreshed','POST /prompt-refreshes',on=>on().skills.refreshPrompts()],
 ['account states read','GET /account-states',on=>on(profile).providers.accountStates()],
 ['refused side-job models read','GET /side-job-refusals',on=>on(profile).models.sideJobRefusals()],
 ['a session\'s messages read','GET /session-messages',on=>on(profile).sessions.messages('s1')],
 ['sessions read by their ids','POST /sessions-named',on=>on(profile).sessions.named(['s1'])],
 ['the sessions that name a file read','POST /sessions-with-files',on=>on(profile).sessions.withFiles(['s1'])],
 ['the Cards that hold a file read','GET /cards-with-files',on=>on('board').board.withFiles()],
 ['last words read','POST /session-words',on=>on(profile).sessions.words(['s1'])],
 ['ad spend read','POST /gtmworks/ad-spend',on=>on().ads.spend(days)],
 ['campaigns\' spend read','POST /gtmworks/ad-campaigns',on=>on().ads.campaigns(days)],
 ['a campaign\'s ads read','POST /gtmworks/ad-campaigns/ads',on=>on().ads.campaignAds({...days,campaign:'Ramadan'})],
 ['ad accounts read','POST /gtmworks/ad-accounts',on=>on().ads.accounts({profiles:[profile]})],
 ['ad accounts picked','POST /gtmworks/ad-accounts/pick',on=>on().ads.pick({profiles:[profile],accounts:['1']})],
 ['spend charts read','POST /gtmworks/ad-spend/charts',on=>on().ads.charts(days)],
 ['sales read','POST /gtmworks/sales',on=>on().sales.read(days)],
 ['campaigns\' sales read','POST /gtmworks/sales/campaigns',on=>on().sales.campaigns(days)],
 ['the sales rule saved','POST /gtmworks/sales/rule',on=>on().sales.rule({profiles:[profile],rule:{sales:null,leads:null}})],
 ['campaigns\' visits read','POST /gtmworks/analytics/campaigns',on=>on().analytics.campaigns(days)],
 ['analytics properties read','POST /gtmworks/analytics/properties',on=>on().analytics.properties({profiles:[profile]})],
 ['an analytics property picked','POST /gtmworks/analytics/properties/pick',on=>on().analytics.pick({profiles:[profile],property:'12'})],
 ['sales charts read','POST /gtmworks/sales/charts',on=>on().sales.charts(days)],
 ['subscription accounts\' emails read','GET /subscription-accounts',async on=>{ const read=await on('default').providers.accounts({email:true}); return {state:read.state,older:read.accounts?.some(one=>one.older)}; }],
 ['a week\'s usage read','GET /usage-outcomes',on=>on(profile).sessions.usage(7)],
 ['the period\'s sessions read','GET /usage-sessions',on=>on(profile).sessions.usage(7)],
 ['Skill locks read','GET /skill-locks',on=>on().skills.finishSpaceLock({space:`cs-${'c'.repeat(32)}`,skill:'task-drafts'})],
 ['reserved names freed','POST /reserved-skills',on=>on(profile).skills.freeReserved({target:profile,names:['task-drafts']})],
 ['reserved names read','GET /reserved-skills',on=>on(profile).skills.keptReserved({target:profile})],
 ['reserved names logged','POST /reserved-skills/logged',on=>on(profile).skills.loggedReserved({target:profile,renamed:[{from:'task-drafts',to:'task-drafts-own'}]})],
 ['a finished one-time Routine given a new time','POST /routine-again/{job}',on=>on(profile).routines.change({id:'cd0123456789',schedule:'2099-01-01T09:00:00Z'})],
 ['a Routine\'s runs read','GET /routine-runs/{job}',on=>on(profile).routines.runs({id:'0123456789ab'})],
 ['what Routines look at read','GET /routine-looks',async on=>{ const read=await on(profile).routines.read(); return {state:read.state,older:read.routines?.some(one=>one.look?.older)}; }],
 ['what Routines run, as prints','GET /routine-prints',on=>on(profile).routines.prints()],
 ['what Routines start after read','GET /routine-after',async on=>{ const read=await on(profile).routines.read(); return {state:read.state,older:read.routines?.some(one=>one.startsAfter?.older)}; }],
 ['a command App saved','POST /server-restarts',async on=>({state:await on(profile).apps.prepareCommandServer({key:'notes',command:'npx',args:['notes']})??'done'})],
 ['several Agents given one sign-in','POST /app-sign-ins/join',on=>on(profile).apps.joinSignIn({app:'notion',profiles:[profile,`co-${'c'.repeat(32)}`]})],
 ['a look\'s kinds read','POST /gtmworks/routine-looks/kinds',on=>on(profile).routines.lookKinds({source:'odoo'})],
 ['a look turned on','POST /gtmworks/routine-looks/on',on=>on(profile).routines.look({id:'0123456789ab',look})],
 ['a look turned off','POST /gtmworks/routine-looks/off',on=>on(profile).routines.look({id:'0123456789ab',look:null})],
 ['what a Routine starts after set','POST /gtmworks/routine-after/on',on=>on(profile).routines.startAfter({id:'0123456789ab',sources:[{profile,id:'ab0123456789'}]})],
 ['what a Routine starts after taken off','POST /gtmworks/routine-after/off',on=>on(profile).routines.startAfter({id:'0123456789ab',sources:null})],
 ['what is paused read','GET /pause',on=>on().plugin.pauses(0)],
 ['an Agent paused','POST /pause',on=>on().plugin.pause({act:'pause',scope:profile,person:'10000000-0000-4000-8000-000000000001',reason:''})],
 ['a look\'s fields read','POST /gtmworks/routine-looks/fields',on=>on(profile).routines.lookFields({source:'odoo',kind:'crm.lead'})],
 ['the Saved figures read','POST /gtmworks/figures',on=>on().figures.read({profiles:[profile]})],
 ['a figure asked of by an Agent','POST /gtmworks/figures/agent',on=>on().figures.agent({profiles:[profile],by:profile,ask:{do:'list'}})],
 ['a figure switched on','POST /gtmworks/figures/press',on=>on().figures.press({profiles:[profile],press:randomUUID(),act:{do:'switch_on',key:'visits',version:1}})],
];

// An answer that stands but for a part the plugin cannot say yet names it beside its state.
const said=answer=>answer.older?'older':answer.state;
test('what an earlier plugin lacks is `older` on every call, and a fault stays a fault',async()=>{
 await withEngine(async(on,fake)=>{
  for(const [name,route,act] of acts) {
   // Lacking the route with this release's own revision loaded is no earlier plugin: it is a fault, told as one.
   fake.settings.earlierPlugin={revision:pluginRevision(await releasePlugin()),lacks:[route]}; forgetOlderPlugins();
   assert.notEqual(said(await act(on)),'older',`${name}, this release's plugin`);
   fake.settings.earlierPlugin={revision:'0123456789ab',lacks:[route]}; forgetOlderPlugins(); asked(fake);
   assert.equal(said(await act(on)),'older',`${name}, an earlier plugin`);
   // Nothing but the plugin itself was asked to change anything.
   assert.deepEqual(asked(fake).filter(one=>!one.includes('/api/plugins/gtmworks/')),[],`${name}: nothing is stored first`);
   // The Engine updated: it works again by itself.
   fake.settings.earlierPlugin=null; forgetOlderPlugins();
   assert.notEqual(said(await act(on)),'older',`${name}, once updated`);
  }
 });
});

test('what an earlier plugin does not know how to read is `older`, not a bad request',async()=>{
 await withEngine(async(on,fake)=>{
  fake.settings.earlierPlugin={revision:'0123456789ab',lacks:[],refuses:['POST /card-edits']};
  const edit=()=>on('board').board.editText({card,person:'Mona',was:'Old',title:'New'});
  assert.equal((await edit()).state,'older');
  fake.settings.earlierPlugin=null; forgetOlderPlugins();
  assert.equal((await edit()).state,'missing');
 });
});

test('every route of the plugin is one of those acts, or says here why it has no line',()=>{
 const routes=pluginRoutes('lib/engine/gtmworks-plugin');
 assert.ok(routes.length>40,'the plugin\'s routes are read from its source');
 const none=new Map([
  ['GET /owner-sessions','asked by the install proof alone'],
  ['DELETE /plan-grants','a grant ends by itself, and its Run is over'],
  ['POST /reads','each route is asked by itself then (tests/plugin-profile-reads.test.mjs)'],
  ['GET /routine-week','each Routine\'s history is read by itself then (tests/routine-runs.test.mjs)'],
  ['GET /abouts','the Engine\'s own list of profiles is read then (tests/roster.test.mjs)'],
  ['GET /projects','each Agent\'s projects are read by themselves then (tests/roster.test.mjs)'],
  ['GET /cards','each such Task is read by itself then (tests/board-tasks-together.test.mjs)'],
  ['GET /waiting','nobody is told that a Team chat\'s message waits then, and its end is told all the same (tests/team-chat-told.test.mjs)'],
  ['GET /asked-call','the card shows the Engine\'s own text of the call and says that part of it is not shown (tests/conversation-turns-requests.test.mjs)'],
  ['GET /gtmworks/asked-call','as in a private Conversation (tests/conversation-turns-team-answers.test.mjs)'],
  ['GET /bot-chat','the Engine\'s roster names the chat then, as before (tests/team-chat-open.test.mjs)'],
  ['GET /session-marks','each Agent\'s own list says whether it was written then (tests/hermes-session-list.test.mjs)'],
  ['GET /session-list','the Engine\'s own list is read then (tests/hermes-session-list.test.mjs)'],
  ['GET /session-message','the session is read back page by page then, as before (tests/hermes-session-messages.test.mjs)'],
  ['GET /session-files','the newest 1,000 messages are read then, as before (tests/conversation-files-list.test.mjs)'],
  ['POST /session-search','the Engine\'s own search and its 100 best hits are read then, as before (tests/conversation-search.test.mjs)'],
  ['POST /session-searches','each Agent is searched by itself then, a few at a time (tests/team-chat-search.test.mjs)'],
  ['GET /session-rows','a message is known by its row then, as before (lib/engine/turns/message-rows.mjs)'],
  ['POST /gtmworks/agent-plugins','that plugin has none of the three, and the management route says so first (tests/agent-plugins.test.mjs)'],
  ['POST /gtmworks/work-faults','nothing is told of what failed, so no alert is raised or taken down (lib/company-work-faults.mjs)'],
  ['POST /session-marks','the resume goes on, held by its own guards (tests/conversation-turns-subagents.test.mjs)'],
  ['POST /turn-stops','the Turn is stopped; only its mark in the session is missing'],
  ['GET /app-sign-ins/waiting','the App is tested then, and the Engine\'s words say it waits, as before (tests/hermes-apps.test.mjs)'],
  ['POST /app-reach','the App\'s test stands as the Engine answered it, as before (tests/hermes-apps.test.mjs)'],
  ['POST /app-sign-ins/start','the Engine\'s own route begins it then, in the Agent\'s profile, as before (tests/hermes-apps.test.mjs)'],
  ['POST /app-sign-ins/share','each Agent keeps the sign-in it made, as that plugin has it (tests/company-apps.test.mjs)'],
  ['POST /app-sign-ins/leave','that plugin shares no sign-in, so the App is turned off or removed as before (tests/company-apps.test.mjs)'],
  ['POST /app-sign-ins/prune','that plugin shares no sign-in, so a deleted Agent leaves none'],
  ['WEBSOCKET /team-chat-watch','the chat is read from its session, as while the Engine is away'],
 ]);
 assert.deepEqual(routes.filter(route=>!acts.some(([,needs])=>needs===route)&&!none.has(route)),[]);
});

// The plugin answers one call only when it knows every path in it, so one path of a newer release would send a whole
// part's reads to the Engine one by one, which took a Company of 19 Agents 10 to 18 seconds (#2478).
test('a path an earlier plugin does not list costs its own reads alone, never the whole call',async()=>{
 await withEngine(async(on,fake)=>{
  fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['GET /account-states']};
  const engine=on('board'); const profiles=[profile,'default'];
  await inReadScope(async()=>{
   await engine.prefetch([...profiles.flatMap(name=>[readPath.config(name),readPath.env(name)]),readPath.accountStates(profile)]);
   fake.settings.managed.splice(0);
   for(const name of profiles) assert.equal((await on(name).config.read()).state,'found');
   assert.deepEqual(fake.settings.managed.map(one=>one.path),[],'the rest was kept from the call');
   assert.equal((await on(profile).providers.accountStates()).state,'older');
  });
 });
});
