// What the app does through gtmworks's plugin, done once on a real Engine through the app's own driver (#4491). Run by
// scripts/plugin-before.mjs, which starts the pinned Engine with a plugin and runs this file of an app's checkout in that
// checkout's folder, so `./lib` here is that app's: the app before a change says what worked with the plugin before it, and
// the changed app has to do the same. Writes one JSON object to WALK_OUT, each step by its name: `ok`, and what it said.
//
// A step's name is the promise it holds, kept while the promise stands: one a change takes away, or cannot keep with the
// plugin before it, fails the check. A new capability adds its step here; with a plugin that lacks it, it has to say
// `older` (lib/engine/older-plugin.mjs), never fail. tests/plugin-before.test.mjs fails while a route of the plugin has no
// step (`routes`), so a new route brings its step with it.
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const hex=()=>randomUUID().replaceAll('-','');
const company=randomUUID(), agentId=randomUUID();
const main=`co-${company.replaceAll('-','')}`, agent=`ag-${agentId.replaceAll('-','')}`, unnamed=`ag-${hex()}`, space=`cs-${company.replaceAll('-','')}`;
const days={profiles:[agent],days:7};
/** @typedef {{on:(profile?:string)=>any,engine:any,read:Record<string,Function>,kept:Record<string,any>,inReadScope:Function}} At */

/** What a read takes after its profile; `null` is a read this walk leaves out. @type {Record<string,string|number|null>} */
const secondArgument={usage:7,usageSessions:7,routineWeek:0,reveal:'OPENCODE_GO_API_KEY',skillContent:null};
/** The address of each kind of read (lib/engine/read-paths.mjs) on one profile. One that takes more than its profile and is
 * not in `secondArgument` is refused by its name, so it fails on its own pull request and not on the ones after it (#4585).
 * @param {Record<string,string|((profile:string,second?:any)=>string)>} readPath @param {string} profile @returns {Record<string,string>} */
export function partPaths(readPath,profile) {
 const paths=Object.entries(readPath).filter(([name])=>secondArgument[name]!==null).map(([name,path])=>[name,typeof path==='string'?path:path(profile,secondArgument[name])]);
 for(const [name,path] of paths) if(/NaN|undefined/.test(path)) throw new Error(`the read ${name} takes more than a profile (${path}): say what in \`secondArgument\`, scripts/plugin-walk.mjs`);
 return Object.fromEntries(paths);
}

/** Every step, each with the plugin's routes it needs: what is asked, and the answer that says it worked.
 * `parts`: each of the answer's parts is a step, named after it.
 * @type {Record<string,{routes:string[],parts?:true,does:(at:At)=>Promise<any>,works:(said:any)=>boolean}>} */
export const steps={
 'quick commands are added, read and removed':{routes:['PUT /quick-commands','GET /quick-commands','DELETE /quick-commands'],
  does:async({on})=>[await on().quickCommands.add({name:'weekly',target:'/goal Write it'}),await on().quickCommands.read(),await on().quickCommands.remove('weekly')],
  works:([added,read,removed])=>added.state==='saved'&&read.commands?.[0]?.name==='weekly'&&removed.state==='saved'},
 'a webhook is made, turned off and deleted':{routes:['POST /webhooks'],
  does:async({on})=>[await on().webhooks.create({name:'lead',events:[],prompt:'Say hello.'}),await on().webhooks.toggle({name:'lead',enabled:false}),await on().webhooks.read(),await on().webhooks.remove('lead')],
  works:([made,off,read,gone])=>made.state==='saved'&&off.state==='saved'&&read.items?.[0]?.enabled===false&&gone.state==='saved'},
 // Nothing was made in a chat, so the id names no copy: the plugin's own words for that say it was asked.
 'a webhook\'s secret that no chat offered is not given':{routes:['POST /webhook-secrets'],
  does:async({on})=>[await on(main).plugin.webhookSecret({copy:hex()}),await on(main).plugin.webhookSecret({copy:hex(),person:randomUUID()})],
  works:said=>said.every((/** @type {any} */ one)=>one.state==='gone')},
 'the hub Skills a profile holds are read':{routes:['GET /hub-skills'],does:({on})=>on().hub.installed({check:false}),works:said=>said.state==='found'},
 'a hub Skill not there is not updated':{routes:['POST /hub-updates'],does:({on})=>on().hub.update({name:'pdf'}),works:said=>said.state==='absent'},
 // No plugin is on the Agent, and one that is not there is not switched: both of the Engine's processes answer for it.
 'an Agent\'s plugins are read, and one not there is not switched':{routes:['GET /agent-plugins','POST /agent-plugins','POST /gtmworks/agent-plugins'],
  does:async({on})=>[await on().plugins.read(),await on().plugins.switch({name:'not-here',on:false})],
  works:([read,off])=>read.state==='found'&&read.plugins?.length===0&&off.state==='kept'&&off.why==='unknown'},
 // This Engine has no Work sandbox: the plugin's own answer for that says it took the write as far as it goes.
 'a file is uploaded to the work folder':{routes:['POST /library-files'],does:({on})=>on().files.upload({name:'a.txt',body:new Uint8Array([1])}),works:said=>said.state==='sandboxStopped'},
 'a folder is made in the work folder':{routes:['POST /library-folders'],does:({on})=>on().files.makeFolder({name:'plans'}),works:said=>said.state==='sandboxStopped'},
 'a file of the work folder is deleted':{routes:['DELETE /library-files'],does:({on})=>on().files.remove({name:'a.txt',root:'work'}),works:said=>said.state==='sandboxStopped'},
 'an Agent is renamed':{routes:['POST /agent-names'],does:({on})=>on(main).plugin.renameAgent({profile:agent,name:'Sara'}),works:said=>said.state==='renamed'&&said.name==='Sara'},
 'an Agent with no name is given one':{routes:['POST /agent-names/if-empty'],does:({on})=>on(main).plugin.nameUnnamedAgent({profile:unnamed,name:'Quill'}),works:said=>said.state==='renamed'},
 'what Agents changed outside is read':{routes:['GET /outward-acts'],does:({on})=>on(main).plugin.outwardActs({agents:[main]}),works:said=>said.state==='found'&&said.total===0},
 'what the team tools did is read':{routes:['GET /agent-acts'],does:({on})=>on(main).plugin.agentActs({}),works:said=>said.state==='found'},
 'an Administrator\'s session is marked, and the mark taken off':{routes:['POST /owner-sessions','GET /owner-sessions','DELETE /owner-sessions'],
  does:async({on})=>{
   const {plugin}=on(main); const session=`s-${hex()}`, person=randomUUID();
   const mark={session,person,tools:['make'],access:[{provider:'openrouter',models:null}],members:[{name:'Mona',role:'owner',agents:['Sara']}],effort:'high'};
   const marked=await plugin.markOwner(mark), held=await plugin.ownerSessions(), cleared=await plugin.forgetOwnerSession({session}), after=await plugin.ownerSessions();
   await plugin.markOwner(mark);
   const all=await plugin.forgetOwner({person});
   const has=read=>read.sessions?.some((/** @type {any} */ one)=>one.session===session);
   return {marked,held:has(held),cleared,after:has(after),all};
  },
  works:said=>said.marked.state==='marked'&&said.held===true&&said.cleared.removed===1&&said.after===false&&said.all.removed===1},
 // The models offered come after the message (#4510): to the mark that waits for them, once, and to no other.
 'a mark is given the models offered':{routes:['POST /owner-sessions/offered'],
  does:async({on})=>{
   const {plugin}=on(main); const session=`s-${hex()}`, access=[{provider:'openrouter',models:null}];
   const {pending=0}=await plugin.markOwner({session,person:randomUUID(),unread:true,pending:true});
   return [await plugin.settleOwner({session,marked:1,access}),await plugin.settleOwner({session,marked:pending,access}),await plugin.settleOwner({session,marked:pending,access:null})];
  },
  works:said=>said.map((/** @type {any} */ one)=>one.state).join()==='gone,settled,gone'},
 'a Plan card\'s Run is granted and ended':{routes:['POST /plan-grants','DELETE /plan-grants'],
  does:async({on})=>[await on().plugin.grantPlanRun({session:'s1',grant:randomBytes(32).toString('base64url'),board:randomUUID(),card:randomUUID(),mention:randomUUID()}),await on().plugin.endPlanRun({session:'s1'})],
  works:([granted,ended])=>granted.state==='granted'&&ended.state==='ended'},
 'a Card\'s Business line is changed':{routes:['POST /card-lines'],does:async({engine,kept})=>engine.board.changeLine({card:(await kept.card).id,line:'sales',person:'Mona'}),works:said=>said.state==='changed'},
 'a Card\'s title and description are edited':{routes:['POST /card-edits'],
  does:async({engine,kept})=>{ const {id}=await kept.card; return [await engine.board.editText({card:id,person:'Mona',was:'Old title',title:'New title'}),await engine.board.editText({card:id,person:'Mona',was:'Old words',body:'New words'})]; },
  works:said=>said.every((/** @type {any} */ one)=>one.state==='edited')},
 'a Business line\'s Skill is removed':{routes:['DELETE /line-skills'],does:({on})=>on(main).skills.removeLineSkill({space,slug:'sales'}),works:said=>said.state==='absent'},
 'open Conversations are asked to rebuild their prompt':{routes:['POST /prompt-refreshes'],does:({on})=>on(main).skills.refreshPrompts(),works:said=>said.state==='refreshed'},
 'what a space\'s Skill locks are is read':{routes:['GET /skill-locks'],does:({on})=>on(main).skills.finishSpaceLock({space,skill:'task-drafts'}),works:said=>said.state==='missing'},
 'reserved Skill names are freed, read and logged':{routes:['POST /reserved-skills','GET /reserved-skills','POST /reserved-skills/logged'],
  does:async({on})=>[await on().skills.freeReserved({target:agent,names:['task-drafts']}),await on().skills.keptReserved({target:agent}),await on().skills.loggedReserved({target:agent,renamed:[{from:'task-drafts',to:'task-drafts-own'}]})],
  works:([freed,held,logged])=>freed.state==='freed'&&held.state==='kept'&&logged.state==='logged'},
 'the subscription accounts are read with their emails':{routes:['GET /subscription-accounts'],does:({read,kept})=>read.manage(kept.connection('default'),read.readPath.subscriptionAccounts('default')).then((/** @type {any} */ said)=>({state:read.refusal(said.response),read:Array.isArray(said.result?.accounts)})),works:said=>said.read},
 'what each AI account can do is read':{routes:['GET /account-states'],does:({on})=>on().providers.accountStates(),works:said=>said.state==='found'},
 'which side jobs\' models were refused is read':{routes:['GET /side-job-refusals'],does:({on})=>on().models.sideJobRefusals(),works:said=>said.state==='found'},
 'a session is listed, read, and its last words told':{routes:['GET /session-list','GET /session-messages','POST /session-words'],
  does:async({on,kept})=>{ const session=await kept.session; const {sessions}=on(); return [await sessions.newest({limit:50}),await sessions.messages(session),await sessions.words([session]).then((/** @type {any} */ said)=>({...said,sessions:said.sessions&&Object.fromEntries(said.sessions)})),session]; },
  works:([list,page,words,session])=>list.state==='found'&&!!list.mark&&list.sessions.some((/** @type {any} */ one)=>one.id===session)&&page.messages?.some((/** @type {any} */ one)=>one.content==='the reply')&&/the reply/.test(words.sessions?.[session]?.words??'')},
 // With a plugin that lacks it the newest sessions are read, and one older than those is drawn from its row, as before.
 'sessions are read by their ids, as the list gives them':{routes:['POST /sessions-named'],
  does:async({on,kept})=>{ const session=await kept.session; const {sessions}=on(); const said=await sessions.named([session,'no-such-session']); const list=await sessions.newest({limit:50}); return said.state==='found'?{...said,listed:list.sessions?.find((/** @type {any} */ one)=>one.id===session)}:said; },
  works:said=>said.state==='found'&&said.sessions.length===1&&JSON.stringify(said.sessions[0])===JSON.stringify(said.listed)},
 // With a plugin that lacks it the Engine's own search answers its 100 best hits, those of the sessions named kept.
 'the words of the sessions named are found, and of no other':{routes:['POST /session-search'],
  does:async({on,kept})=>{ const session=await kept.session; const {sessions}=on(); return {own:await sessions.search('repl',[session]),other:await sessions.search('repl',['no-such-session'])}; },
  works:({own,other})=>own.state==='found'&&own.hits[0]?.role==='assistant'&&/the reply/.test(own.hits[0].snippet)&&other.state==='found'&&!other.hits.length},
 // With a plugin that lacks it a hit names no message, and its Conversation opens at its end, as before (#5299).
 'a hit names the message it is in, as the page reads it':{routes:['POST /session-search'],
  does:async({on,kept})=>{ const session=await kept.session; const {sessions}=on(); const read=await sessions.search('repl',[session]); if(read.state==='found'&&read.hits.length&&!read.hits[0].message) return {state:'older'};
   return {...read,page:(await sessions.messages(session)).messages}; },
  works:said=>said.state==='found'&&said.hits[0].message.content==='the reply'&&said.page.some((/** @type {any} */ one)=>one.message_uid===said.hits[0].message.message_uid)},
 // With a plugin that lacks it the person's own are found as before, and nothing of a Team chat (#5082). In a profile of its own:
 // another step stops the Team chat of the Agent.
 'the words said in a Team chat are found, with their message':{routes:['POST /session-search'],
  does:async({on,kept})=>{ const name=`ag-${hex()}`; await kept.make(name); const {botChat,runs,sessions}=on(name);
   const {session}=await botChat.open({name:'Reem'}); const run=await botChat.send({session,input:'Message from Mona: Say the word.\nREPLY the heron reply',idempotencyKey:hex()});
   for(let tries=0;tries<120&&(await runs.read(run)).state!=='completed';tries++) await new Promise(resolve=>setTimeout(resolve,250));
   const read=await sessions.search('heron',[],{chat:true}); if(read.state==='found'&&read.said===null) return {state:'older'};
   return {...read,rows:(await sessions.messages(session)).messages?.map((/** @type {any} */ one)=>one.message_uid)}; },
  works:said=>said.state==='found'&&said.said.map((/** @type {any} */ one)=>one.message.role).sort().join()==='assistant,user'&&said.said.every((/** @type {any} */ one)=>one.matched.includes('heron')&&said.rows?.includes(one.message.message_uid))},
 // With a plugin that lacks it each profile is asked by itself, as before (#5465). One the Engine does not hold, or whose name it refuses, takes nothing from the other.
 'many Agents are searched in one request, each answered by itself':{routes:['POST /session-searches'],
  does:async({on,engine,kept})=>{ const session=await kept.session; const gone=`ag-${hex()}`; const [reads,alone]=await Promise.all([engine.searchProfiles('repl',[{profile:agent,sessions:[session],chat:true},{profile:gone,sessions:[session]},{profile:'x'.repeat(65),sessions:[session]}]),on().sessions.search('repl',[session],{chat:true})]);
   return {read:reads.get(agent),alone,gone:reads.get(gone)}; },
  works:({read,alone,gone})=>read.state==='found'&&read.hits.length>0&&JSON.stringify(read)===JSON.stringify(alone)&&gone.state==='missing'},
 'one message of a session is found again':{routes:['GET /session-message'],
  does:async({on,kept})=>{ const session=await kept.session; const {sessions}=on(); const reply=(/** @type {any} */ one)=>one?.content==='the reply'; const row=(await sessions.messages(session)).messages?.find(reply)?.id; return sessions.find(session,reply,{row}); },
  works:said=>said.state==='found'},
 // With a plugin that lacks it the newest pages are read, as before (#4482).
 'the messages a session\'s files are listed from are read':{routes:['GET /session-files'],
  does:async({on,kept})=>on().sessions.files(await kept.session),
  works:said=>said.state==='found'&&said.messages.some((/** @type {any} */ one)=>one.content==='the reply')},
 // With a plugin that lacks either, the Library reads each Conversation and each Task by itself, as before (#4814).
 'which of many sessions name a file is told':{routes:['POST /sessions-with-files'],
  does:async({on,kept})=>on().sessions.withFiles([await kept.session,'no-such-session']),works:said=>said.state==='found'&&said.sessions.size===0},
 'which Tasks of a board an Agent\'s file is on is told':{routes:['GET /cards-with-files'],
  does:async({engine})=>{ const {board}=engine; const [named,plain]=await Promise.all(['Named','Plain'].map(title=>board.make({title,body:'',assignee:null,key:hex(),triage:true})));
   await board.comment({id:named.card?.id,author:agent,body:`MEDIA:/work/${agent}/plan.pdf`}); await board.comment({id:plain.card?.id,author:agent,body:'Done.'});
   const said=await board.withFiles(); return said.state==='found'?{state:'found',told:[named,plain].map(one=>said.cards.has(one.card?.id))}:said; },
  works:said=>said.state==='found'&&said.told.join()==='true,false'},
 // A message the plugin cannot say this of is known by its row, as before, in no place of its own.
 'the row a message is on now is told':{routes:['GET /session-rows'],
  does:async({on,kept,read})=>{ const session=await kept.session; const row=(await on().sessions.messages(session)).messages?.at(-1)?.id; const told=await read.readRowsNow(kept.connection(agent),session,[row]);
   return told.state==='found'?{state:'found',row:told.rows.get(row)?.row===row}:{state:await on().plugin.knows('GET','/session-rows')?told.state:'older'}; },
  works:said=>said.state==='found'&&said.row},
 // What the alerts are raised from, in no place of its own: with a plugin that lacks it, nothing is told.
 'what stands failed in the Agents\' work is asked':{routes:['POST /gtmworks/work-faults'],
  does:async({on})=>{ const {work,plugin}=on(main); const told=await work.faults({[agent]:[]}); return told??{state:await plugin.knows('POST','/gtmworks/work-faults')?'failed':'older'}; },
  works:said=>!!said[agent]},
 'a session is made ready for its next Turn':{routes:['POST /session-marks'],does:async({read,kept,on})=>read.restoreSessionMarks(kept.connection(agent),await kept.session,on),works:said=>said.state==='found'},
 'a stopped Turn is asked to be marked':{routes:['POST /turn-stops'],does:async({read,kept})=>read.markStop(kept.connection(agent),{profile:agent,session:await kept.session}),works:said=>said.state==='unchanged'},
 'usage is read, with its kinds of work and its failed runs':{routes:['GET /usage-sessions','GET /usage-outcomes'],does:async({on,kept})=>{ await kept.session; return on().sessions.usage(7); },works:said=>said.state==='found'&&said.byKind!==null&&said.failedRun===false},
 'a Routine\'s runs are read':{routes:['GET /routine-runs/{job}','GET /routine-week'],
  does:async({on,kept})=>{ const {id}=await kept.routine; return [await on().routines.runs({id}),await on().routines.lastResult({id}),await on().routines.week({since:0})]; },
  works:([runs,last,week])=>runs.state==='found'&&last.state==='found'&&week.state==='found'&&week.unread===0&&!week.older},
 'what its Routines run is asked, as prints':{routes:['GET /routine-prints'],
  does:async({on,kept})=>{ const {id}=await kept.routine; const said=await on().routines.prints(); return {state:said.state,print:said.prints?.get(id)}; },works:said=>said.state==='found'&&/^[0-9a-f]{64}$/.test(said.print)},
 // No Agent here has the App: what the gateway's part of the plugin says of that comes from its route.
 'a Routine is asked to look for something new':{routes:['GET /routine-looks','POST /gtmworks/routine-looks/kinds','POST /gtmworks/routine-looks/fields','POST /gtmworks/routine-looks/on','POST /gtmworks/routine-looks/off'],
  does:async({on,kept,read})=>{ const {routines}=on(); const {id}=await kept.routine; const look={source:'odoo',kind:'crm.lead',filter:null};
   return [await routines.lookKinds({source:'odoo'}),await routines.lookFields({source:'odoo',kind:'crm.lead'}),await routines.look({id,look}),await routines.look({id,look:null}),{state:await read.readLooks(kept.connection(agent)).then((/** @type {any} */ said)=>said instanceof Map?'found':said==='older'?'older':'unread')}]; },
  works:([kinds,fields,turnedOn,off,looks])=>[kinds,fields,turnedOn].every(one=>one.state==='noApp')&&off.state==='done'&&looks.state==='found'},
 'what the Routines that wait start after is read':{routes:['GET /routine-after'],
  does:async({kept,read})=>({state:await read.readStarts(kept.connection(agent)).then((/** @type {any} */ said)=>said instanceof Map?'found':said==='older'?'older':'unread')}),
  works:said=>said.state==='found'},
 // A one-time one, which the route sets again whether or not it has run.
 'a one-time Routine is set to run again':{routes:['POST /routine-again/{job}'],
  does:async({on,kept,read})=>{ const {routines}=on(); const made=await routines.create({name:'Once',prompt:'Say it.',schedule:'2099-01-01T00:00:00Z'}); if(!made.routine) return made;
   const {response}=await read.manage(kept.connection(agent),`/api/plugins/gtmworks/routine-again/${made.routine.id}?profile=${agent}`,{method:'POST',body:{at:'2099-02-01T00:00:00Z'}});
   await routines.remove({id:made.routine.id}); return {state:response.ok?'done':read.refusal(response)}; },
  works:said=>said.state==='done'},
 // The rule it breaks is the plugin's own to say: a Routine that would wait for itself (#5426).
 'a Routine is asked to start after others':{routes:['POST /gtmworks/routine-after/on','POST /gtmworks/routine-after/off'],
  does:async({on,kept})=>{ const {routines}=on(); const {id}=await kept.routine; return [await routines.startAfter({id,sources:[{profile:agent,id}]}),await routines.startAfter({id,sources:null})]; },
  works:([itself,off])=>itself.state==='ruled'&&['loop','schedule'].includes(itself.why)&&off.state==='done'},
 // Of an Agent nothing else here asks for work, and lifted again (#5938).
 'an Agent is paused, and the Pause is lifted':{routes:['GET /pause','POST /pause'],
  does:async({on})=>{ const {plugin}=on(main); const press=(/** @type {'pause'|'lift'} */ act)=>plugin.pause({act,scope:unnamed,person:randomUUID(),reason:'the walk'});
   const paused=await press('pause'), read=await plugin.pauses(0), lifted=await press('lift'); return [paused,read,lifted]; },
  works:([paused,read,lifted])=>paused.changed===true&&read.standing?.some((/** @type {any} */ one)=>one.scope===unnamed&&one.reason==='the walk')&&lifted.changed===true&&!lifted.standing.some((/** @type {any} */ one)=>one.scope===unnamed)},
 'what the Company spent on ads is asked':{routes:['POST /gtmworks/ad-spend','POST /gtmworks/ad-spend/charts','POST /gtmworks/ad-campaigns','POST /gtmworks/ad-campaigns/ads','POST /gtmworks/ad-accounts','POST /gtmworks/ad-accounts/pick'],
  does:({on})=>{ const {ads}=on(main); return Promise.all([ads.spend(days),ads.charts(days),ads.campaigns(days),ads.campaignAds({...days,campaign:'Ramadan'}),ads.accounts({profiles:[agent]}),ads.pick({profiles:[agent],accounts:['1'],was:[]})]); },
  works:said=>said.every((/** @type {any} */ one)=>one.state==='no_app')},
 'what the Company sold is asked':{routes:['POST /gtmworks/sales','POST /gtmworks/sales/charts','POST /gtmworks/sales/campaigns','POST /gtmworks/sales/rule'],
  does:({on})=>{ const {sales}=on(main); const rule={sales:null,leads:null}; return Promise.all([sales.read(days),sales.charts(days),sales.campaigns(days),sales.rule({profiles:[agent],rule,was:rule})]); },
  works:said=>said.every((/** @type {any} */ one)=>one.state==='no_app')},
 'what the Company\'s campaigns were visited is asked':{routes:['POST /gtmworks/analytics/campaigns','POST /gtmworks/analytics/properties','POST /gtmworks/analytics/properties/pick'],
  does:({on})=>{ const {analytics}=on(main); return Promise.all([analytics.campaigns(days),analytics.properties({profiles:[agent]}),analytics.pick({profiles:[agent],property:'1'})]); },
  works:said=>said.every((/** @type {any} */ one)=>one.state==='no_app')},
 // No Agent here has the App a figure is proposed from, and there is none to press on: each answer is the figures' own. Its name is none
 // of the page's own figures, which are refused before the App is looked for.
 'the Company\'s Saved figures are asked, proposed and pressed':{routes:['POST /gtmworks/figures','POST /gtmworks/figures/agent','POST /gtmworks/figures/press'],
  does:({on})=>{ const {figures}=on(main), profiles=[main,agent]; return Promise.all([figures.read({profiles}),figures.agent({profiles,by:agent,ask:{do:'propose',name:'Shop visits',sentence:'Visits to the shop.',unit:'visits',window:'week',better:'more',app:'shop',tool:'count',question:{from:'{first}',to:'{last}'}}}),
   figures.press({profiles,press:'00000000-0000-4000-8000-000000000001',act:{do:'switch_on',key:'none',version:1}})]); },
  works:([read,proposed,pressed])=>read.state==='read'&&read.figures.length===0&&proposed?.why==='no_app'&&pressed.state==='changed'},
 'an App with a command is saved, and reaches the open Conversations':{routes:['POST /server-restarts'],
  does:async({on})=>({state:await on().apps.prepareCommandServer({key:'notes',command:'npx',args:['notes']})??'saved'}),works:said=>said.state==='saved'},
 // Of a server not known to the plugin, as nothing runs here for one it knows: its test stands as the Engine answered it.
 'an App that lists its tools is asked whether it reaches its service':{routes:['POST /app-reach'],
  does:async({on,read,kept})=>{ const {apps,plugin}=on(main), app='reaching'; const stopped=await apps.prepareCommandServer({key:app,command:'npx',args:['notes']}); if(stopped) return {state:stopped};
   const said=await read.manage(kept.connection(main),`/api/plugins/gtmworks/app-reach?profile=${main}`,{method:'POST',body:{app}}); return said.response.ok||await plugin.knows('POST','/app-reach')?said.result:{state:'older'}; },
  works:said=>said?.reaches===true},
 // Nobody signs in here: each Agent that has the App waits for the sign-in, and one that lets it go has none.
 'one sign-in of an App is given to several Agents':{routes:['POST /app-sign-ins/join','POST /app-sign-ins/share'],
  does:async({on})=>{ const app='several', profiles=[main,agent];
   for(const profile of profiles) { const stopped=await on(profile).apps.prepareServer({key:app,url:'http://127.0.0.1:9/mcp',auth:'oauth',redirectUri:'https://app.example/api/company-apps/callback'}); if(stopped) return {state:stopped}; }
   return [await on().apps.joinSignIn({app,profiles}),await on().apps.shareSignIn(app)]; },
  works:said=>Array.isArray(said)&&said.every(one=>one.state==='done'&&!one.shared)},
 // Asked before its address is, so nothing has to answer there: an App never signed in to waits for its sign-in.
 'an App nobody signed in to is told of':{routes:['GET /app-sign-ins/waiting'],
  does:async({on})=>{ const {apps}=on(main), key='unsigned'; const stopped=await apps.prepareServer({key,url:'http://127.0.0.1:9/mcp',auth:'oauth',redirectUri:'https://app.example/api/company-apps/callback'}); return stopped?{state:stopped}:apps.test(key); },
  works:said=>said.state==='waiting'},
 // Nothing answers at its address, so the Engine's words of that come back. With a plugin that lacks the step, the Engine's own
 // route begins it, and any other step here that tests an App ends it (docs/engine-probes/app-life.md, T).
 'a sign-in of an App is begun':{routes:['POST /app-sign-ins/start'],
  does:async({on})=>{ const {apps,plugin}=on(main), key='beginning', back='https://app.example/api/company-apps/callback', url='http://127.0.0.1:9/mcp'; const stopped=await apps.prepareServer({key,url,auth:'oauth',redirectUri:back}); if(stopped) return {state:stopped};
   const said=await apps.startSignIn(key,back,{url,auth:'oauth',prepared:true}); return said.state==='failed'&&!await plugin.knows('POST','/app-sign-ins/start')?{state:'older'}:said; },
  works:said=>said.state==='vendorRefused'&&said.reason==='silent'},
 'an App with a sign-in is turned off, and removed':{routes:['POST /app-sign-ins/leave'],
  does:async({on})=>{ const {apps}=on(main), key='leaving'; const stopped=await apps.prepareServer({key,url:'http://127.0.0.1:9/mcp',auth:'oauth',redirectUri:'https://app.example/api/company-apps/callback'}); return stopped?{state:stopped}:[await apps.turnOff(key),await apps.disconnect(key)]; },
  works:said=>Array.isArray(said)&&said.every(one=>one.state==='disconnected')},
 'an Agent is deleted':{routes:['POST /app-sign-ins/prune'],
  does:async({engine,kept})=>{ const name=`ag-${hex()}`; await kept.make(name); return engine.agents.remove(name); },works:said=>said.state==='removed'},
 'a page shows its Agents\' Abouts and projects':{routes:['GET /abouts','GET /projects'],
  does:async({on,engine,kept})=>{ await on().agents.writeAbout({name:agent,description:'Writes the posts.'}); if(await kept.lacks('/api/plugins/gtmworks/abouts')) return {state:'older'};
   return {abouts:(await engine.agents.abouts([agent])).descriptions,told:(await engine.projects([agent])).get(agent),own:await on().projects.list()}; },
  works:said=>said.abouts?.[agent]==='Writes the posts.'&&!!said.told&&JSON.stringify(said.told.projects)===JSON.stringify(said.own?.projects)},
 'the sidebar asks which Agents wrote nothing':{routes:['GET /session-marks'],
  does:async({on,kept})=>{ await kept.session; const {sessions}=on(); const {mark}=await sessions.newest({limit:50}); if(await kept.lacks(`/api/plugins/gtmworks/session-marks?seen=${agent}~${mark}`)) return {state:'older'};
   return Promise.all([sessions.since(mark),sessions.since('1.1')]); },works:said=>Array.isArray(said)&&said[0]==='unchanged'&&said[1]==='written'},
 'a board says what its waiting Tasks wait for':{routes:['GET /cards'],
  does:async({engine,kept})=>{ const board=engine.board; const first=await board.make({title:'First',body:'',assignee:null,key:hex(),triage:true}); const then=await board.make({title:'Then',body:'',assignee:null,key:hex()});
   const [parent,child]=[first.card?.id,then.card?.id]; await board.link({parent,child}); if(await kept.lacks(`/api/plugins/gtmworks/cards?task=${parent}`)) return {state:'older'};
   const [many,one]=await Promise.all([board.tasks([parent,child]),board.task(child)]); return {many:many.get(child),one}; },
  works:said=>said.many?.state==='found'&&said.many.card.parents===1&&JSON.stringify(said.many.card.events)===JSON.stringify(said.one?.card?.events)},
 // The words come from the plugin alone, which before #5243 said neither them nor when the Task was finished; an app goes on without them.
 'a whiteboard reads what came of a finished Task':{routes:['GET /cards'],
  does:async({engine})=>{ const {board}=engine; const made=await board.make({title:'Ask ten schools',body:'',assignee:null,key:hex()}); const id=made.card?.id; const done=await board.complete({id,summary:'Seven of ten said yes'});
   const one=(await board.tasks([id],{words:5})).get(id); return done.state==='completed'&&one?.state==='found'&&one.card.completedAt===null?{state:'older'}:{done,one}; },
  works:said=>said.one?.state==='found'&&said.one.card.status==='done'&&[said.one.card.result,said.one.card.summary].includes('Seven')},
 'a Team chat is opened again':{routes:['GET /bot-chat'],
  does:async({on,kept})=>{ const chat=on().botChat; await chat.open({name:'Sara'}); const again=await chat.open({name:'Sara',limit:50}); return again.state==='found'&&again.page===undefined&&await kept.lacks('/api/plugins/gtmworks/bot-chat')?{state:'older'}:again; },
  works:said=>said.state==='found'&&!said.created&&Array.isArray(said.page?.messages)},
 'which Team chat message waits for a person is read':{routes:['GET /waiting'],
  does:async({on,kept})=>await on().botChat.waiting()??(await kept.lacks('/api/plugins/gtmworks/waiting')?{state:'older'}:{state:'unreachable'}),
  works:said=>Array.isArray(said)},
 // Nothing is asked here, so each process says it holds no such call.
 'the whole call a Permission request asks about is read from both processes':{routes:['GET /asked-call','GET /gtmworks/asked-call'],
  does:async({on,kept})=>{ if(await kept.lacks('/api/plugins/gtmworks/asked-call?request=none')) return {state:'older'};
   const {managementAddress,key}=kept.connection(main);
   const held=await fetch(`${managementAddress}/api/plugins/gtmworks/asked-call?request=none`,{headers:{Authorization:`Bearer ${key}`}});
   return [await held.json(),await on(main).plugin.knows('GET','/gtmworks/asked-call')]; },
  works:said=>said[0]?.call===null&&said[1]===true},
 'a Team chat is watched':{routes:['WEBSOCKET /team-chat-watch'],
  does:async({on})=>{ const chat=await on().botChat.open({name:'Sara'}); const watch=on().teamChat.watch({agent:agentId,company}); try { return [chat,await on().teamChat.stop(agentId)]; } finally { watch.leave(); } },
  works:([chat,stopped])=>chat.state==='found'&&stopped.state==='none'},
 // Each kind of read a Settings part asks for many profiles at once, answered by the plugin and not by an ordinary call:
 // a step of its own for each (`parts`), so a kind a change adds is a new step.
 'a Settings part reads many profiles in one call':{routes:['POST /reads'],parts:true,
  does:async({engine,read,inReadScope,kept})=>{ await kept.session; const paths=partPaths(/** @type {any} */(read.readPath),agent);
   return Object.fromEntries(await Promise.all(Object.entries(paths).map(async([name,path])=>[name,await inReadScope(()=>engine.prefetch([path]))||(await kept.lacks(path)?'older':'the plugin does not answer it')]))); },
  works:said=>said===true},
};

/** Whether a step's answer says the running plugin is behind, in any of its parts. @param {any} said @returns {boolean} */
export const saysOlder=said=>said==='older'||(Array.isArray(said)?said.some(saysOlder):!!said&&typeof said==='object'&&(said.state==='older'||said.older===true||Object.values(said).some(saysOlder)));

async function walk() {
 const {ENGINE_RUN:address,ENGINE_MANAGE:management,ENGINE_KEY:key,WALK_OUT:out}=process.env;
 if(!address||!management||!key||!out) throw new Error('run by scripts/plugin-before.mjs: no ENGINE_RUN, ENGINE_MANAGE, ENGINE_KEY or WALK_OUT');
 const app=(/** @type {string} */ path)=>import(pathToFileURL(join(process.cwd(),path)).href);
 // The one record the app finds a Company's Engine by (lib/engine-record.mjs), from a small PostgREST of this process.
 process.env.WEBHOOK_ENCRYPTION_KEY=randomBytes(32).toString('base64');
 process.env.SUPABASE_SERVICE_ROLE_KEY='walk';
 const {encryptSecret}=await app('lib/agent-crypto.mjs');
 const records=createServer((request,response)=>{
  const row=request.url?.startsWith('/rest/v1/companies')?{engine_id:company}:{address,key_encrypted:encryptSecret(key,process.env.WEBHOOK_ENCRYPTION_KEY)};
  response.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(row));
 });
 await new Promise(resolve=>records.listen(0,'127.0.0.1',()=>resolve(null)));
 process.env.NEXT_PUBLIC_SUPABASE_URL=`http://127.0.0.1:${/** @type {any} */(records.address()).port}`;
 const ask=async(/** @type {string} */ path,/** @type {string} */ method,/** @type {any} */ body)=>{
  const answer=await fetch(`${management}${path}`,{method,headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${(await answer.text()).slice(0,300)}`);
 };
 const make=async(/** @type {string} */ profile)=>{
  await ask('/api/profiles','POST',{name:profile});
  await ask(`/api/env?profile=${profile}`,'PUT',{key:'API_SERVER_KEY',value:key});
 };
 for(const profile of [main,agent,unnamed,space]) await make(profile);
 // An Agent's Company is the one whose shared Skills it reads (pause.py `team`), as the app sets when it makes one. Left out,
 // it is told only while its Company is the Engine's one, which the second walk on an Engine is not (#5950).
 for(const profile of [agent,unnamed]) await ask(`/api/config?profile=${profile}`,'PUT',{config:{skills:{external_dirs:[`/opt/data/profiles/${space}/skills`]}}});
 await ask(`/api/env?profile=${agent}`,'PUT',{key:'OPENROUTER_API_KEY',value:'walk-key'});
 // The first read of a profile's variables takes the Engine seconds, once.
 await fetch(`${management}/api/env?profile=${agent}`,{headers:{Authorization:`Bearer ${key}`}});
 const [{companyEngine},{inReadScope},{readPath},{restoreSessionMarks,readRowsNow},{markStop},{readLooks},{readStarts},{manage,refusal}]=await Promise.all(['handle','read-scope','read-paths','sessions','plugin','routine-looks','routine-after','wire'].map(name=>app(`lib/engine/${name}.mjs`)));
 const engine=await companyEngine(company);
 if(!engine) throw new Error('the app finds no Engine for the walk\'s Company');
 const on=(profile=agent)=>engine.on(profile);
 const kept={
  make,
  // Whether the Engine has no such route, as it answers itself.
  lacks:async(/** @type {string} */ path)=>{ const answer=await fetch(`${management}${path}`,{headers:{Authorization:`Bearer ${key}`}}); return answer.status===404&&(await answer.json().catch(()=>null))?.detail==='Not Found'; },
  connection:(/** @type {string} */ profile)=>({address,managementAddress:management,key,profile}),
  // One Run with a reply, so there is a session to read.
  session:(async()=>{
   const session=`walk-${hex()}`; const run=await on().sessions.send({session,input:'Say it.\nREPLY the reply',idempotencyKey:session});
   for(let tries=0;tries<120;tries++) { const read=await on().runs.read(run); if(read.state==='completed') return session; if(!['running','unreachable'].includes(read.state)) throw new Error(`the walk's Run ended ${read.state}`); await new Promise(resolve=>setTimeout(resolve,250)); }
   throw new Error('the walk\'s Run did not end');
  })(),
  card:engine.board.make({title:'Old title',body:'Old words',assignee:null,key:hex(),triage:true}).then((/** @type {any} */ made)=>{ if(!made.card) throw new Error(`the walk's Card: ${made.state}`); return made.card; }),
  routine:on().routines.create({name:'Leads',prompt:'Say them.',schedule:'0 9 * * *'}).then((/** @type {any} */ made)=>{ if(!made.routine) throw new Error(`the walk's Routine: ${made.state}`); return made.routine; }),
 };
 for(const one of [kept.session,kept.card,kept.routine]) one.catch(()=>{});
 /** @type {At} */ const at={on,engine,kept,inReadScope,read:{readPath,readRowsNow,restoreSessionMarks,markStop,readLooks,readStarts,manage,refusal}};
 /** @type {[string,{ok:boolean,older:boolean,said:string}][]} */ const said=[]; const left=Object.entries(steps).filter(([,step])=>!step.parts), alone=Object.entries(steps).filter(([,step])=>step.parts);
 const next=async()=>{ for(let one;(one=left.shift());) said.push(...await taken(...one)); };
 /** @returns {Promise<[string,{ok:boolean,older:boolean,said:string}][]>} */
 const taken=async(/** @type {string} */ name,/** @type {(typeof steps)[string]} */ {does,works,parts})=>{
  const told=(/** @type {any} */ answer)=>{ const ok=works(answer)===true; return {ok,older:!ok&&saysOlder(answer),said:ok?'':JSON.stringify(answer)?.slice(0,600)??''}; };
  try { const answer=await does(at); return parts?Object.entries(answer).map(([part,one])=>[`${name}: ${part}`,told(one)]):[[name,told(answer)]]; }
  catch(error) { return [[name,{ok:false,older:false,said:String(/** @type {any} */(error)?.stack??error).slice(0,600)}]]; }
 };
 // A few at a time, as the app's own reads are: the Engine answers a busy listener late, which is no missing route.
 await Promise.all(Array.from({length:4},next));
 // The many-profile reads go after the steps that write: a write of this process overtakes a read beside it, and after three
 // the reader leaves the route to an ordinary call (lib/engine/read-batch.mjs), which this step would tell as a missing one.
 for(const one of alone) said.push(...await taken(...one));
 writeFileSync(out,JSON.stringify(Object.fromEntries(said)));
 process.exit(0);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) await walk();
