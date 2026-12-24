import { appUrl } from './app-origin.mjs';
import { createHash } from 'node:crypto';
import { appByKey, appKey, mergedState, offeredApp, presetOf, tokenKeyName, tokenNameFits } from './app-catalogue.mjs';
import { agentEngine, companyEngine, seenAgents } from './engine/handle.mjs';
import { engineOf } from './company-engine.mjs';
import { installClient } from './app-oauth-client.mjs';
import { signInOnce, relinkEndedSignIn, engineFailed, shareFinishedSignIn, latestSignIn } from './company-app-sign-in.mjs';
import { loopbackAnswer } from './app-loopback.mjs';
import { sandboxKeyRowsOk } from './sandbox-command.mjs';
import { appSignInFailedLine } from './diagnostics.mjs';
import { callGate } from './call-gate.mjs';
import { appPaths, profilesOf, usagePaths } from './engine-read-plans.mjs';
import { isUuid } from './uuid.mjs';
import { engineNote } from './engine-notes.mjs';
import { sameMessage } from './conversation-same-message.mjs';
import { keptCatalogue, keptTest, keptTestRead, partFailed } from './settings-part-kept.mjs';

// A Company's apps (#30, #458), each on or off per Agent: an app is on for an Agent when its server is in that Agent's own
// profile in the bundled Engine (ADR 0016), which is the only record of it. `db` is the signed-in person's own session,
// which says which Agents they see, the profile each runs on and whether they are the Owner; the Engine is reached with
// the install's key (#342). The browser gets each app's state and, to connect, the vendor's https sign-in page; the
// Engine's flow stays on the server, kept as the person's own sign-in in the database, and nothing the Engine says beyond
// a state is passed on. A token a person pastes goes only to the Engine: it is never a database argument, a log row or a
// response.

const actions=['connect','poll','finish','cancel','disconnect','rotate','record'];
// Where the vendor sends the person back: gtmworks's own address, never the Engine's private listener.
export const callbackOf=key=>appUrl(`/api/apps/callback/${key}`).href;
// A key the routes accept: a catalogue or ready-made app's, or a server the Owner added (not the form's own card).
const serverKey=key=>{ const entry=offeredApp(key); return entry?entry.key:appKey.test(String(key))&&key!=='own'?String(key):null; };
// A catalogue entry's declared field and a pasted token are validated here before either reaches the Engine.
const fieldName=/^[A-Z][A-Z0-9_]{1,63}$/;
const badFields=fields=>fields!==undefined&&(!fields||typeof fields!=='object'||Array.isArray(fields)||Object.entries(fields).some(([name,value])=>!fieldName.test(name)||typeof value!=='string'||value.length>4096||/[\r\n\u0000-\u001f]/.test(value)));
export const badToken=token=>token!==undefined&&(typeof token!=='string'||!token||token.length>8192||/[\r\n\u0000-\u001f]/.test(token));
// The Agents one press connects an App for: a list of them, each once.
/** @param {unknown} several @returns {several is string[]} */
export const pickedOk=several=>Array.isArray(several)&&several.length>0&&several.length<=500&&several.every(isUuid)&&new Set(several).size===several.length;
// A token a person pasted is theirs, not the Engine's to repeat: should the Engine's own words echo it, it leaves as
// `[redacted]` (#947), as a sign-in's detail already did (#914). The words a reason is shown in are flattened first, and a
// pasted token may carry spaces (the API accepts them), so its trimmed and flattened forms are taken out as well.
export const withoutToken=(text,token)=>{
 if(typeof token!=='string'||!token) return text;
 const forms=[token.trim(),token.replace(/\s+/g,' ').trim(),token].filter((form,index,all)=>form&&all.indexOf(form)===index);
 return forms.reduce((said,form)=>said.split(form).join('[redacted]'),text);
};

// A sign-in that did not start, answered with why. It is logged once with Hermes's own words, a token the request carried
// taken out; the browser is told only the reason. A vendor that takes neither way back signs in only Apps it has approved
// (#4621). One that refuses registration is fixed by the install's own client only where the catalogue names a setting for
// one (`client`); anywhere else nothing can connect it yet, and the reason says so. A fault of the Engine's own is the
// Engine's, never the vendor's.
/** @param {{company:string,agent:string,app:string,token?:unknown,client?:boolean,log?:(line:string)=>void}} asked */
export const signInRefused=({company,agent,app,token,client=false,log=console.error})=>(/** @type {any} */ started)=>{
 const byVendor=started.state==='vendorRefused';
 const said=typeof started.detail==='string'?started.detail:started.state;
 try { log(appSignInFailedLine({company,agent,app,reason:byVendor&&started.reason?started.reason:'engine',detail:withoutToken(said,token)})); } catch { /* A broken log never breaks the answer. */ }
 if(!byVendor) return engineFailed(started.state);
 const error=started.reason==='other'?'appsSignInRefused':client?'appsRegistrationRefused':started.reason==='redirect'?'appsVendorApproves':'appsRegistrationUnsupported';
 return {status:502,body:{error}};
};

// The Company's Agents the person sees on the bundled Engine, the main one first, each with its profile; null when the
// database does not answer. The profile never leaves this module.
/** @param {any} db @param {string} company @returns {Promise<{id:string,name:string,connection:string,main:boolean,own:boolean,profile:string}[]|null>} */
async function appAgents(db,company) {
 const data=await seenAgents(db,company);
 return data?data.map(row=>({id:row.agent,name:row.name,connection:/** @type {string} */(row.connection),main:row.main===true,own:row.own===true,profile:row.profile})):null;
}

// What a member who sees the section reads: the apps the Engine offers the Company, each with every Agent's state read
// from that Agent's profile (one read per profile, the main profile's included, which lists the apps) and the state
// they make together. null when the Company has no profile of its own in the bundled Engine, or the Engine or the
// database does not answer. An Agent whose profile cannot be read now has no state, never a guessed off. Without `test`
// (#898) an app that is on reads `checking` for that Agent, so listing never waits on a test; testCompanyApp tests one app.
// The profiles are read a few at a time (#899, lib/call-gate.mjs).
/** @param {any} db @param {{company:string,test?:boolean,kept?:boolean}} request */
export async function readCompanyApps(db,{company,test=true,kept=false}) {
 const target=await companyEngine(company,{reader:db});
 if(!target) return null;
 const agents=await appAgents(db,company);
 if(!agents) return null;
 const profiles=[...new Set([target.profile,...agents.map(agent=>agent.profile)])];
 // The Company's own profile's catalogue and every profile's saved config in one call to the Engine (#2478); the reads
 // below are answered from it, each Agent's apps read against that one catalogue.
 const catalogOf=typeof target.profile==='string'?target.profile:'default';
 await target.prefetch(appPaths(!test&&keptCatalogue(target.address)?null:catalogOf,profiles.filter(profile=>typeof profile==='string')));
 const gate=callGate();
 const reads=new Map(await Promise.all(profiles.map(async profile=>{
  const read=await gate(target.on(profile)).apps.read({test,catalogOf});
  // A list read without tests answers the recent verdict a test kept for this Engine and profile/app (#2612, #3892).
  if(test||!kept||read.state!=='found') return /** @type {const} */([profile,read]);
  const apps=read.apps.map(app=>{
   if(app.state!=='checking') return app;
   const known=keptTestRead(target.address,`${profile}|${app.key}`);
   return known&&typeof known.state==='string'&&known.state!=='checking'?{...app,state:known.state}:app;
  });
  return /** @type {const} */([profile,{...read,apps}]);
 })));
 const listed=reads.get(target.profile);
 if(listed?.state!=='found') return null;
 // An Agent whose profile could not be read has no state below: the list is partial, so it is no read to keep (#3042).
 if([...reads.values()].some(read=>read.state!=='found')) partFailed();
 // Every server an Agent's own profile holds that the catalogue does not name is its own card (#458), once, merged
 // across the profiles it is on.
 const cards=[...listed.apps];
 const seen=new Set(cards.filter(app=>app.source!=='own').map(app=>app.key));
 for(const found of reads.values()) if(found.state==='found') for(const app of found.apps) {
  if(app.source!=='custom'||seen.has(app.key)) continue;
  seen.add(app.key);
  // A server added under a preset's name (Open Design, decision 0079) takes the preset's card: one card per name.
  const preset=cards.findIndex(card=>card.key===app.key&&card.source==='own');
  if(preset<0) cards.push(app); else cards[preset]=app;
 }
 return cards.map(app=>{
  const each=agents.map(({id,name:agentName,connection,main,own,profile})=>{
   const found=reads.get(profile);
   const there=found?.state==='found'?found.apps.find(entry=>entry.key===app.key):undefined;
   // Each Agent's own command server names its own keys: two Agents' servers of one name can read different ones, and
   // turning one on asks for that Agent's names (#1037), and which of them are files (#1022).
   // A server an Administrator added names its address as this Agent's profile holds it (#2607): one name can stand for two.
   return {id,name:agentName,connection,main,own,state:found?.state==='found'?there?.state??'off':null,...(app.source==='custom'&&typeof there?.url==='string'?{url:there.url}:{}),...(app.auth==='command'&&there?.auth==='command'?{keys:Array.isArray(there.keys)?there.keys:[],...(Array.isArray(there.files)&&there.files.length?{files:there.files}:{})}:{})};
  });
  // A vendor that refuses dynamic registration, on an install with no client of its own yet (#914): the card says so.
  const client=installClient(appByKey(app.key));
  return {...app,...(client.state==='missing'?{clientNeeded:{guide:client.guide}}:{}),state:mergedState(each),agents:each};
 });
}

// An App's test of one profile, kept for the Company's every reader for a while (#2612, lib/settings-part-kept.mjs
// keptTest): Settings › Apps, the Connect apps sheet and an Agent's Connected tools, opened by several people or in several
// tabs, ask the Engine once. Only a verdict is kept; a test the Engine gave none is asked again. A write to the Engine drops it.
/** @param {{address?:string}} engine @param {string} profile @param {string} app @param {()=>Promise<{state:string,reason?:string}>} run */
const keptAppTest=(engine,profile,app,run)=>typeof engine?.address==='string'&&engine.address
 ?keptTest(engine.address,`${profile}|${app}`,run,{keep:answer=>answer.state!=='unchecked'})
 :run();

// One of the Company's apps tested on its own (#898), on every profile it is on: its state and each Agent's, as
// readCompanyApps gives them with the test, and the Engine's own short reason wherever the server answered and refused
// (#947, #1025). null when the app is not one the routes accept, the Company's Engine or the database cannot be read, or
// no Agent's own profile answered. Each profile's read and test wait their turn among a few (#899).
/** @param {any} db @param {{company:string,app:string}} request
 * @returns {Promise<{state:import('./app-catalogue.mjs').AppState,agents:{id:string,state:import('./app-catalogue.mjs').AppState|null,reason?:string}[]}|null>} */
export async function testCompanyApp(db,{company,app}) {
 if(!serverKey(app)) return null;
 const target=await companyEngine(company,{reader:db});
 if(!target) return null;
 const agents=await appAgents(db,company);
 if(!agents) return null;
 const profiles=[...new Set([target.profile,...agents.map(agent=>agent.profile)])];
 const gate=callGate();
 const tested=new Map(await Promise.all(profiles.map(async profile=>{
  const at=gate(target.on(profile));
  const read=await at.apps.read({test:false});
  if(read.state!=='found') return /** @type {const} */([profile,null]);
  const state=read.apps.find(entry=>entry.key===app)?.state??'off';
  return /** @type {const} */([profile,state==='checking'?await keptAppTest(target,profile,app,()=>at.apps.test(app)):{state}]);
 })));
 const each=agents.map(({id,own,profile})=>({id,own,...(tested.get(profile)??{state:null})}));
 // A test that read no Agent of its own is no answer: the app keeps reading checking and is tested again, never off.
 if(!each.some(agent=>agent.own&&agent.state!==null)) return null;
 return {state:mergedState(each),agents:each.map(({id,state,reason})=>({id,state,...(reason?{reason}:{})}))};
}

// The Engine profile of one Agent the person sees, with the Engine's sign-in target, or null (readAgentTools).
/** @param {any} db @param {string} company @param {string} agent */
async function agentProfile(db,company,agent) {
 // One call (the Engine handle): the Agent as the person sees it and its Engine, read at once (decision 0042).
 return (await agentEngine(db,{company,agent})).engine;
}

// One Agent's Hermes session (#346, #347), read from that Agent's profile alone, as the Engine handle gives it to this
// reader: a Conversation's steps and token use, which gtmworks never keeps. notSeen for an Agent hidden from the reader
// (the handle answers it, #782), and nothing is asked of the Engine; null when the Company has no Engine this install
// reaches, the Engine or the database does not answer, or the Engine does not know the session.
/** @param {any} db @param {{company:string,agent:string,session:string}} request
 * @returns {Promise<{turns:import('./engine.mjs').SessionTurn[],usage:import('./engine.mjs').SessionUsage|null}|'notSeen'|null>} */
export async function readAgentSession(db,{company,agent,session}) {
 const target=await agentEngine(db,{company,agent});
 if(target.state==='missing') return 'notSeen';
 if(!target.engine) return null;
 const read=await target.engine.sessions.read(session);
 return read.turns?{turns:read.turns,usage:read.usage}:null;
}

// The periods Usage shows, which gtmworks's plugin answers for many profiles in one call.
const usageDays=[7,30,90];
// A Company's token use and cost over the last `days` (#347, #3369, #3996), each Agent's profile's own as Hermes counts
// it, for an Owner or a Manager (#32): one entry per profile with the Agents on it, the main one first, and that
// profile's daily and by-model rows with the Engine's estimate, top Skills and tools and tokens by kind of work. null for
// anyone else, or when the Company has no profile of its own in the bundled Engine or the database does not answer; a
// profile Hermes does not answer for has unknown usage (nulls). Every profile's usage is asked of the Engine in one call
// (#2478); one it did not answer is read a few profiles at a time (#899): `gate` is the read's gate, shared by every Company
// of one read (readCompaniesUsage).
/** @param {any} db @param {{company:string,days:number,gate?:ReturnType<typeof callGate>}} request */
export async function readCompanyUsage(db,{company,days,gate=callGate()}) {
 const {data:manage}=await db.rpc('can_manage_company',{target:company});
 if(manage!==true) return null;
 const target=await companyEngine(company,{reader:db});
 const agents=target&&await appAgents(db,company);
 if(!agents) return null;
 const profiles=[...new Set(agents.map(agent=>agent.profile))];
 if(usageDays.includes(days)) await target.prefetch(usagePaths(profilesOf(profiles),days));
 return Promise.all(profiles.map(async profile=>{
  const {input,output,sessions,cost,actual,apiCalls,daily,models,skills,tools,byKind,hours,streak,failedRun,older}=await gate(target.on(profile)).sessions.usage(days);
  return {agents:agents.filter(agent=>agent.profile===profile).map(({id,name})=>({id,name})),input,output,sessions,cost,actual,apiCalls,daily,models,skills,tools,byKind,hours,streak,failedRun,...(older?{older}:{})};
 }));
}

// One Agent's own token use for its page (#3996), as the reader whose session is `db` sees it: an Agent hidden from them
// is `missing` and the Engine is asked nothing (agentEngine, ADR 0031), and a profile the Engine does not answer for is
// unknown, never zero. `days` is 7, 30 or 90. States: found, missing, noEngine, invalid, or the Engine's refused/unreachable.
/** @param {any} db @param {{company:string,agent:string,days:number}} request */
export async function readAgentUsage(db,{company,agent,days}) {
 if(!isUuid(company)||!isUuid(agent)||!usageDays.includes(days)) return {state:'invalid',usage:null};
 const target=await agentEngine(db,{company,agent});
 if(target.state==='missing') return {state:'missing',usage:null};
 if(!target.engine) return {state:target.state==='failed'?'failed':'noEngine',usage:null};
 await (await companyEngine(company))?.prefetch(usagePaths(profilesOf([target.agent?.profile]),days));
 const read=await target.engine.sessions.usage(days);
 return read.state==='found'?{state:'found',usage:read}:{state:read.state,usage:null};
}

// The usage of several Companies (#347, #32), each as readCompanyUsage reads it, in the order given, or null for one it
// could not read; every Company's profiles share one read's few calls at a time (#899), never a few each.
/** @param {any} db @param {{companies:string[],days:number}} request */
export async function readCompaniesUsage(db,{companies,days}) {
 const gate=callGate();
 return Promise.all(companies.map(company=>readCompanyUsage(db,{company,days,gate}).catch(()=>null)));
}

// One Agent's connected tools (#204), in the list's order: each app in that Agent's profile with its state (connected,
// waiting for its first sign-in, attention, unchecked when the Engine gave no answer, or turnedOff when it is there but
// switched off). The Engine's profile is the only record: an app the Agent was once asked for and its profile no longer
// has is not listed from a copy of the request (#1058). null as readAgentTools, and `cause` is told why. Without `test` (#770) an app that is on reads
// `checking`, and testAgentTool tests it on its own.
/** @param {any} db @param {{company:string,agent:string,test?:boolean,cause?:(cause:string)=>void,kept?:boolean}} request
 * @returns {Promise<{key:string,name:string,mark:string,state:'connected'|'waiting'|'attention'|'unchecked'|'turnedOff'|'checking'}[]|null>} */
export async function readAgentTools(db,{company,agent,test=true,cause,kept=false}) {
 const profile=await agentProfile(db,company,agent);
 if(!profile) { cause?.('noProfile'); return null; }
 const read=await profile.apps.read({test});
 if(read.state!=='found') { cause?.(read.state); return null; }
 // A list read without tests answers the recent verdict a test kept for this Engine and profile/app (#2612, #3892).
 const address=!test&&kept?String((await engineOf(company))?.address??''):'';
 return read.apps.filter(app=>app.installed).map(app=>{
  const known=address&&app.state==='checking'?keptTestRead(address,`${profile.profile}|${app.key}`):null;
  const state=known&&typeof known.state==='string'&&known.state!=='checking'?known.state:app.state;
  return {key:app.key,name:app.name,mark:app.mark,state:state==='off'?'turnedOff':state};
 });
}

// One of an Agent's connected apps tested on its own (#770): connected, attention, or unchecked when the Engine gave no
// answer, or null when the Agent or its profile cannot be read. The list (readAgentTools without `test`) reads `checking`
// until this answers.
/** @param {any} db @param {{company:string,agent:string,app:string}} request */
export async function testAgentTool(db,{company,agent,app}) {
 if(!appByKey(app)&&!appKey.test(app)) return null;
 const seen=await agentEngine(db,{company,agent});
 if(!seen.engine||!seen.agent) return null;
 const profile=seen.engine;
 const target=await companyEngine(company,{reader:db});
 return keptAppTest(target??{},String(seen.agent.profile),app,()=>profile.apps.test(app));
}

// An Owner connects, follows, cancels or disconnects an app for one Agent, in that Agent's own profile and no other;
// a disconnect with no Agent turns the app off for every Agent that has it. A server the Owner added is followed,
// cancelled and removed through the same steps; it is added through lib/company-servers.mjs. A field a catalogue entry
// declares and a token are passed straight to the Engine and nowhere else. Returns the answer and its HTTP status.
// A sign-in the Engine could not start is written to the log once (docs/production-logs.md: app_sign_in_failed).
// An App that signs in is connected for several Agents with one sign-in (#4449): `agents` names them, `agent` one alone.
/** @param {any} db @param {{company:string,agent?:unknown,agents?:unknown,person:string,app:unknown,action:unknown,fields?:unknown,token?:unknown,keys?:unknown,log?:(line:string)=>void}} request */
export async function changeCompanyApp(db,{company,agents:several,agent=Array.isArray(several)?several[0]:undefined,person,app,action,fields={},token,keys,address,log=console.error}) {
 // A preset's name (Open Design) is a server the Owner added, once it is added: it connects as one.
 const entry=offeredApp(app); const key=serverKey(app);
 if(!key||!actions.includes(String(action))||agent!==undefined&&!isUuid(agent)) return {status:400,body:{error:'appsInvalid'}};
 if(several!==undefined&&(action!=='connect'||!pickedOk(several)||several[0]!==agent)) return {status:400,body:{error:'appsInvalid'}};
 if(badFields(fields)||badToken(token)||(keys!==undefined&&!sandboxKeyRowsOk(keys))) return {status:400,body:{error:badToken(token)?'appsTokenInvalid':'appsInvalid'}};
 // Checked on the server for every step: a person who is not an active Owner of the Company changes nothing.
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return {status:403,body:{error:'appsNotAllowed'}};
 if(agent===undefined&&action!=='disconnect') return {status:400,body:{error:'appsInvalid'}};
 // A vendor that refuses dynamic registration signs in only with the install's own client (#914): without one, no
 // sign-in is started that could only fail, and the browser opens no window.
 const client=installClient(entry);
 if(action==='connect'&&client.state==='missing') return {status:409,body:{error:'appsClientNeeded'}};
 const target=await companyEngine(company,{reader:db});
 if(!target) return {status:409,body:{error:'appsNoEngine'}};
 const failed=engineFailed;
 const agents=await appAgents(db,company);
 if(!agents) return failed('unreachable');
 // Off for one Agent keeps a server the Owner added in its profile, switched off, so its card and address stay; Remove
 // (no Agent) and every catalogue app delete it.
 // `was` is what the profile held, when it was read: the Activity log line says it and what the App is now (#2609). A
 // profile that held nothing to stop (removed meanwhile, in another tab or by another Administrator) writes no line, and
 // answers `gone` (#2614); one already off answers `off` with no line.
 const disconnect=async(/** @type {{id:string,profile:string}} */ one,keep=false,/** @type {'on'|'off'|undefined} */ was=undefined)=>{
  const removed=/** @type {{state:string,keys?:string[],was?:string}} */(await (keep?target.on(one.profile).apps.turnOff(key):target.on(one.profile).apps.disconnect(key)));
  if(removed.state!=='disconnected') return removed.state;
  // When Hermes had it turned off: the Write the line step's correction may have logged that Off already (#3180).
  const changed=new Date().toISOString();
  // A keyed command server turned off for one Agent loses that Agent's keys, named in the Activity log, never a value (#1023).
  const names=Array.isArray(removed.keys)?removed.keys:[];
  // An Agent whose copy was already off and only lost its keys says Off, never On (#2609).
  const held=removed.was==='on'||removed.was==='off'?removed.was:keep?'on':was;
  // Every argument is named, so the call reaches the form that writes `was` and `now` (#2609) and the time Hermes changed
  // (#3180), never an older one.
  const logged=await db.rpc('record_app_disconnected',{c:company,app_key:key,agent:one.id,env_names:names,was:held??null,now:keep?'off':'absent',after:changed});
  // The Engine already removed it: a failed log write fails the step and never stops the other Agents' removals.
  return logged.error?'failed':'done';
 };
 const quiet=new Set(['absent','already','done']);
 if(agent===undefined) {
  // Every own Agent that has it, or whose profile cannot be read now, is asked; all are tried, the first failure answers.
  const reads=await Promise.all(agents.filter(one=>one.own).map(async one=>({one,read:await target.on(one.profile).apps.read({test:false})})));
  // Every Agent whose profile holds the server, a switched-off copy included: Remove leaves no copy behind.
  const having=reads.flatMap(({one,read})=>{
   if(read.state!=='found') return [{one,was:undefined}];
   const held=read.apps.find(found=>found.key===key);
   return held?.installed?[{one,was:/** @type {'on'|'off'} */(held.state==='off'?'off':'on')}]:[];
  });
  const stopped=[]; for(const {one,was} of having) stopped.push(await disconnect(one,false,was));
  const first=stopped.find(state=>!quiet.has(state));
  if(first) return failed(first);
  // An Agent the App was turned off for before this release may still hold its sign-in's files (#4449).
  const without=reads.filter(({one})=>!having.some(held=>held.one.id===one.id)).map(({one})=>one.profile);
  if(without.length&&(entry?.auth==='oauth'||reads.some(({read})=>read.state==='found'&&read.apps.some(found=>found.key===key&&found.installed&&found.auth==='oauth')))) {
   const left=await target.on(without[0]).apps.leaveSignIn({app:key,profiles:without});
   if(left.state!=='done') return failed(left.state);
  }
  return {status:200,body:{status:stopped.includes('done')?'off':'gone'}};
 }
 // Only an Agent the person sees whose profile is its own: an Agent still on the main profile shares it with the main
 // Agent, and another Company's is never listed. The Engine is not asked.
 const one=agents.find(found=>found.id===agent&&found.own);
 if(!one) return {status:409,body:{error:'appsAgentNotOwn'}};
 const picks=several===undefined?[one]:several.map(id=>agents.find(found=>found.id===id&&found.own));
 if(!picks.every(pick=>pick!==undefined)) return {status:409,body:{error:'appsAgentNotOwn'}};
 const at=target.on(one.profile);
 // Each own Agent's copy of a server an Administrator added, as its profile holds it: one name can stand for two servers
 // (#2607), each copy named by what makes it that server (`same`).
 const heldCopies=async()=>{
  const served=await Promise.all(agents.filter(found=>found.own).map(async found=>({profile:found.profile,read:await target.on(found.profile).apps.read()})));
  return served.flatMap(({profile,read})=>{
   const app=read.state==='found'?read.apps.find(found=>found.key===key&&found.source==='custom'):null;
   const state=app?.state==='off'?'off':'on';
   if(app?.auth==='command'&&typeof app.command==='string'&&Array.isArray(app.args)) return [{profile,state,url:null,auth:'command',command:{command:app.command,args:app.args,keys:Array.isArray(app.keys)?app.keys:[],files:Array.isArray(app.files)?app.files:[]},same:JSON.stringify([app.command,app.args,app.keys??[],app.files??[]])}];
   return app&&typeof app.url==='string'?[{profile,state,url:app.url,auth:app.auth??'none',command:null,same:app.url}]:[];
  });
 };
 if(action==='connect') {
  // A server the Owner added lives only in the profiles it is on; its address, sign-in kind and, for a command, its key
  // names are read from one of them, never from the request. Turning it on for another Agent copies nothing but those, so a
  // token and a key's value are asked again. A command server's copy starts in that Agent's own work folder (#459).
  let url=null; let auth=entry?.auth??null; let command=null;
  /** @type {'absent'|'off'|'on'} */ let was='absent';
  // The addresses the picked Agents' own copies are at, and whether the App is there and on in each profile.
  /** @type {Set<string|null>} */ const addresses=new Set(); /** @type {Map<string,'absent'|'off'|'on'>} */ const states=new Map();
  if(!entry) {
   const defs=await heldCopies();
   // This Agent's own profile first; otherwise another profile's copy, but only when they agree on the address or command:
   // Agents that hold two servers under one name are said to, never blamed on a name the person did not type (#2607).
   const own=defs.find(found=>found.profile===one.profile);
   const differ=new Set(defs.map(found=>found.same)).size>1;
   if(!own&&differ) return {status:409,body:{error:'appsServerSplit'}};
   const chosen=own??defs[0];
   // A preset no Agent has yet is filled in on its own card: the browser opens it rather than guessing a command.
   if(!chosen&&presetOf(key)) return {status:200,body:{needs:'details'}};
   // No profile holds it any more: it was removed meanwhile, in another tab or by another Administrator (#2614).
   if(!chosen) return {status:409,body:{error:'appsGone'}};
   url=chosen.url; auth=chosen.auth; command=chosen.command;
   was=own?own.state:'absent';
   for(const pick of picks) { const held=defs.find(found=>found.profile===pick.profile); addresses.add(held?.url??url); states.set(pick.id,held?held.state:'absent'); }
   // One sign-in is one server's: Agents that hold two servers under this name are signed in a server at a time (#2607).
   if(addresses.size>1) return {status:409,body:{error:'appsServerSplit'}};
  } else {
   for(const pick of picks) {
    const read=await target.on(pick.profile).apps.read({test:false});
    const held=read.state==='found'?read.apps.find(found=>found.key===key):null;
    states.set(pick.id,held?.installed?held.state==='off'?'off':'on':'absent');
   }
   was=states.get(one.id)??'absent';
  }
  // A token or a field the Engine's catalogue declares is typed in the app's own page: this one-press route asks the
  // browser to open it rather than guessing or refusing.
  const noFields=!fields||typeof fields!=='object'||Object.keys(fields).length===0;
  if(auth==='header'&&!token) return {status:200,body:{needs:'details'}};
  // A key server's values are never kept: this one-press route asks for them again, under the names its card shows, and
  // refuses a set that names something else.
  if(auth==='command') {
   const named=command?.keys??[];
   const typed=keys??[];
   if(!typed.length&&named.length) return {status:200,body:{needs:'details'}};
   if(typed.length&&(typed.length!==named.length||!named.every(name=>typed.some(one=>one.name===name)))) return {status:400,body:{error:'appsServerInvalid'}};
  } else if(keys!==undefined) return {status:400,body:{error:'appsInvalid'}};
  if(entry?.source==='engine'&&noFields) {
   const read=await at.apps.read();
   const declared=read.state==='found'?read.apps.find(found=>found.key===key)?.fields:null;
   if(declared?.length) return {status:200,body:{needs:'details'}};
  }
  // A token server, or one with no sign-in, is turned on by the driver alone; its reach is the state the card shows.
  // A catalogue field is often a key too: a reason that repeats one is scrubbed like the pasted token (#947).
  const secretForms=[token,...Object.values(fields),...(keys??[]).flatMap(one=>[one.value,Buffer.from(one.value,'utf8').toString('base64')])];
  // The longest value goes first, so a shorter one it contains never leaves the rest of it behind (#1037).
  const longestFirst=secretForms.filter(value=>typeof value==='string'&&value).sort((a,b)=>b.length-a.length);
  const scrub=text=>longestFirst.reduce((said,value)=>withoutToken(said,value),text);
  if(auth!=='oauth') {
   // A key or a token is each Agent's own copy, turned on one Agent at a time.
   if(picks.length>1) return {status:400,body:{error:'appsInvalid'}};
   // Whether a key is given as a file is copied from the server's own entry, like its names, never taken from the request
   // (#1022).
   const files=command?.files??[];
   // On for this Agent already, and nothing new given: nothing is written and no line says it was (#2609, #2614). A token
   // given for an Agent that has the App on is a new token for it (#2851), logged as one.
   const given=Boolean(token)||!noFields||Boolean(keys?.length);
   const had=was==='on'&&!given;
   // A token whose key name the Activity log could not take is refused before the Engine takes it (#2908 review).
   if(token&&auth==='header'&&!tokenNameFits(key)) return {status:400,body:{error:'appsNameLong'}};
   const stopped=had?null:entry?await at.apps.prepare(key,null,{fields,token}):command?await at.apps.prepareCommandServer({command:command.command,args:command.args,key,keys:(keys??[]).map(one=>({name:one.name,value:one.value,file:files.includes(one.name)}))}):await at.apps.prepareServer({key,url,auth,token,redirectUri:null});
   if(stopped) return failed(stopped);
   // The App is on for the Agent from here, so its Activity log line is written before the test that may wait its turn
   // on the Engine: a test that does not pass, or a web process that stops while it waits, never leaves it on with no
   // line (#1448). The line names a keyed server's keys by name, never a value (#1021).
   const names=(keys??[]).map(row=>row.name);
   const logged=had?{error:null}:was==='on'&&auth==='header'&&token
    ?await db.rpc('record_app_keys_replaced',{c:company,app_key:key,agent:one.id,env_names:[tokenKeyName(key)]})
    :await db.rpc('record_app_connected',{c:company,app_key:key,agent:one.id,env_names:names,was});
   if(logged.error) return failed('failed');
   const tested=await at.apps.testServer(key,{secrets:secretForms});
   if(tested.state==='attention') return {status:200,body:{status:'attention',...(tested.reason?{reason:scrub(tested.reason)}:{})}};
   return tested.state==='connected'?{status:200,body:{status:'connected'}}:failed(tested.state);
  }
  // An install's own client is registered at the vendor with gtmworks's way back, so no other is tried for it.
  const installs=client.state!=='none'; const given=entry?{fields,token,client:client.state==='set'?client.client:null}:null;
  return signInOnce(db,{company,person,key,target,picks:picks.map(pick=>({...pick,was:states.get(pick.id)??'absent'})),
   back:callbackOf(key),loopback:!installs,held:agents.filter(found=>found.own).map(found=>found.profile),refused:signInRefused({company,agent:one.id,app:key,token,client:installs,log}),
   prepare:(_pick,on,back)=>given?on.apps.prepare(key,back,given):on.apps.prepareServer({key,url,auth,token,redirectUri:back}),
   start:(on,back)=>on.apps.startSignIn(key,back,{...(given??{url,auth,token}),prepared:true})});
 }
 // A rotated key (#1023): new values for some of the keys this Agent's own command server reads, while it is on for it.
 // Each Agent's profile holds its own copy, so a rotation is asked for one Agent at a time, and a server off for its Agent
 // has no values left to keep: turning it on asks for every one. The Activity log names the keys replaced.
 // A token server's new token (#2851): sent to one Agent that has it on, as a key is; the page sends it to each in turn.
 if(action==='rotate'&&typeof token==='string'&&token) {
  // A catalogue App that signs in with a token is replaced as a server an Administrator added is (#2908 review).
  if(entry&&!(entry.source==='remote'&&entry.auth==='header')||keys!==undefined) return {status:400,body:{error:'appsInvalid'}};
  // A name too long for the token's key name in the Activity log is refused before the Engine takes the token.
  if(!tokenNameFits(key)) return {status:400,body:{error:'appsNameLong'}};
  // One token is typed for every Agent that has it on: a name that stands for servers at different addresses never sends it
  // to one the person did not mean (#2908 review). A catalogue App is at the catalogue's address on every Agent.
  if(!entry&&new Set((await heldCopies()).map(copy=>copy.same)).size>1) return {status:409,body:{error:'appsTokenSplit'}};
  const stopped=await at.apps.replaceToken(key,token);
  if(stopped==='off') return {status:409,body:{error:'appsKeysOff'}};
  if(stopped==='absent') return {status:409,body:{error:'appsGone'}};
  if(stopped) return failed(stopped);
  const logged=await db.rpc('record_app_keys_replaced',{c:company,app_key:key,agent:one.id,env_names:[tokenKeyName(key)]});
  if(logged.error) return failed('failed');
  const tested=await at.apps.testServer(key,{secrets:[token]});
  if(tested.state==='attention') return {status:200,body:{status:'attention',...(tested.reason?{reason:withoutToken(tested.reason,token)}:{})}};
  return {status:200,body:{status:tested.state==='connected'?'connected':'unchecked'}};
 }
 if(action==='rotate') {
  const typed=/** @type {{name:string,value:string}[]|undefined} */(keys);
  if(entry||!typed?.length) return {status:400,body:{error:'appsInvalid'}};
  const read=await at.apps.read({test:false});
  if(read.state!=='found') return failed(read.state);
  const app=read.apps.find(found=>found.key===key&&found.source==='custom');
  const named=app?.auth==='command'&&Array.isArray(app.keys)?app.keys:[];
  if(!typed.every(row=>named.includes(row.name))) return {status:400,body:{error:'appsServerInvalid'}};
  if(app?.state==='off') return {status:409,body:{error:'appsKeysOff'}};
  const stopped=await at.apps.replaceCommandKeys(key,typed);
  // Turned off for this Agent since it was read: its keys are gone, and turning it on asks for every value.
  if(stopped==='off') return {status:409,body:{error:'appsKeysOff'}};
  if(stopped) return failed(stopped);
  const logged=await db.rpc('record_app_keys_replaced',{c:company,app_key:key,agent:one.id,env_names:typed.map(row=>row.name)});
  if(logged.error) return failed('failed');
  const secretForms=typed.flatMap(row=>[row.value,Buffer.from(row.value,'utf8').toString('base64')]).sort((a,b)=>b.length-a.length);
  const tested=await at.apps.testServer(key,{secrets:secretForms});
  // A kept key's value was not typed, so a reason that echoes it could not be redacted: it is passed on only when every
  // key the server reads was given again.
  const whole=named.every(name=>typed.some(row=>row.name===name));
  if(tested.state==='attention') return {status:200,body:{status:'attention',...(tested.reason&&whole?{reason:secretForms.reduce((said,value)=>withoutToken(said,value),tested.reason)}:{})}};
  return tested.state==='connected'?{status:200,body:{status:'connected'}}:failed(tested.state);
 }
 // An Add of the Owner's own server that turned it on for this Agent but could not write its Activity line (#3042) is
 // finished here, from the App's page, which has no Add for an Agent that has it on (#3111): the line is written only while
 // the Agent's own profile has the server on, naming its keys as the profile does; no key is sent again, and none is kept to
 // send. The database writes it once, and none after a turn-off logged since this step began, before its profile read
 // (that answer is null, apart from a line already there). A turn-off that changed Hermes without writing its line since
 // the read is logged after it, from the profile read again (#3180).
 if(action==='record') {
  if(entry&&entry.source!=='own') return {status:400,body:{error:'appsInvalid'}};
  const began=new Date().toISOString();
  const read=await at.apps.read({test:false});
  if(read.state!=='found') return failed(read.state);
  const app=read.apps.find(found=>found.key===key&&found.source==='custom');
  // A server that signs in writes its line as the sign-in finishes (finish_app_sign_in), never here: on is no sign-in.
  if(app?.auth==='oauth') return {status:400,body:{error:'appsInvalid'}};
  if(!app||app.state==='off') return {status:409,body:{error:'appsLogNotOn'}};
  const names=app.auth==='command'&&Array.isArray(app.keys)?app.keys:[];
  const missing=await db.rpc('record_app_connected_missing',{c:company,app_key:key,agent:one.id,env_names:names,began});
  if(missing.error) return failed('failed');
  // null: a turn-off was logged just now, so nothing is written yet; the line is still missing and a later press asks again.
  if(missing.data===null) return {status:409,body:{error:'appsLogWait'}};
  // The line says On as this step read the profile, but an Off may have changed Hermes since without writing its own line
  // (its write failed, #3180): the profile is read again, and the Off it finds is logged after that line, marked as written
  // later. The database writes it only while the repaired line is still the latest, so a later Add's own On is never
  // followed by an Off this step read before it.
  if(missing.data===true) {
   const after=await at.apps.read({test:false});
   const shown=after.state==='found'?after.apps.find(found=>found.key===key&&found.source==='custom'):undefined;
   const state=after.state!=='found'?null:shown?shown.state==='off'?'off':'on':'absent';
   if(state&&state!=='on') {
    const off=await db.rpc('record_app_disconnected_missing',{c:company,app_key:key,agent:one.id,env_names:names,was:'on',now:state});
    if(off.error) return failed('failed');
   }
  }
  return {status:200,body:{log:missing.data===true?'written':'present'}};
 }
 if(action==='disconnect') {
  const stopped=await disconnect(one,!entry);
  if(!quiet.has(stopped)) return failed(stopped);
  return {status:200,body:{status:stopped==='absent'?'gone':'off'}};
 }
 // A sign-in is closed only when it connected (finish_app_sign_in), here or by the vendor's way back.
 const open=await latestSignIn(db,{app:key,person,company,agent:one.id});
 // The last page's address, pasted by the person whose vendor takes no other way back (#4621): only their own open sign-in
 // in this Company takes it, and the Engine checks its `state`. One that is not this sign-in's leaves it open. The page that
 // follows the sign-in is told how it ended by its next ask, as after the vendor's own way back.
 if(action==='finish') {
  const answer=loopbackAnswer(address);
  if(!answer) return {status:400,body:{error:'appsPasteWrong'}};
  if(open?.finished_at) return {status:200,body:{status:'connected'}};
  const finished=open?await finishCompanyAppSignIn(db,{person,app:key,answer,company}):null;
  return !finished||finished.expired?{status:409,body:{error:'appsPasteWrong'}}:{status:200,body:{status:finished.outcome}};
 }
 if(!open) return {status:200,body:{status:action==='poll'?'failed':'cancelled'}};
 if(action==='cancel') {
  if(open.finished_at) return {status:200,body:{status:'connected'}};
  const cancelled=await at.apps.cancelSignIn(open.flow_id);
  if(cancelled.state==='cancelled') await relinkEndedSignIn(at,key,one.profile);
  return cancelled.state==='cancelled'?{status:200,body:{status:'cancelled'}}:failed(cancelled.state);
 }
 // One the vendor's way back finished has given the App to its Agents already: asked again, it names them.
 const polled=open.finished_at?{state:'approved'}:await at.apps.pollSignIn(open.flow_id);
 if(polled.state==='approved') {
  const having=await shareFinishedSignIn(db,{company,key,flow:open.flow_id,at,agent:one.id,agents});
  if(having) return {status:200,body:{status:'connected',agents:having}};
  return open.finished_at?{status:200,body:{status:'connected',agents:[one.id]}}:failed('failed');
 }
 if(polled.state==='waiting') return {status:200,body:{status:'waiting'}};
 if(['refused','unreachable'].includes(polled.state)) return failed(polled.state);
 await relinkEndedSignIn(at,key,one.profile);
 return {status:200,body:{status:'failed'}};
}

// Hermes's own connections tool (#1133), and the two parts of its answer this module reads.
export const connectionsTool='manage_connections';
// A sign-in the tool started is kept in the person's open sign-in row like any other. Its flow id names the Conversation
// it was asked in, and is the same for the same sign-in (a digest of the state the vendor's link carries): an answer read
// again can never open a second row, and so never replaces a newer sign-in of that App.
const toolFlow=(conversation,state)=>`c${conversation.replaceAll('-','')}-${createHash('sha256').update(state).digest('hex').slice(0,16)}`;
const flowState=/^[A-Za-z0-9_-]{8,128}$/;
const toolConversation=flow=>{
 const found=typeof flow==='string'?/^c([0-9a-f]{32})-[0-9a-f]{16}$/.exec(flow):null;
 return found?`${found[1].slice(0,8)}-${found[1].slice(8,12)}-${found[1].slice(12,16)}-${found[1].slice(16,20)}-${found[1].slice(20)}`:null;
};
// A Run's own message names it (`display_metadata.submission_id`, docs/engine-probes/conversation-read.md), and a turn's
// tool answers follow it: what makes an answer this turn's own, so a later turn never reads an older answer again.
const submissionOf=message=>{ const meta=message?.display_metadata; const id=meta&&typeof meta==='object'?meta.submission_id:undefined; return typeof id==='string'?id:null; };
// Hermes's own connections tool answers a Run with no card with the vendor's link per App it left waiting (v0.23.0
// tools/connectors/operation.py Target.snapshot, `state` and `connect_url`): that is the only sign-in there is to finish.
/** The sign-ins Hermes's own connections tool started in one turn of a Conversation, kept as this person's open sign-ins of
 * those Apps for the Agent whose profile the tool ran in, so the vendor's way back finishes one
 * (finishCompanyAppSignIn). Only that turn's answers count — every one of them, since a Run may authorize several Apps —
 * and a sign-in already kept is never opened again: its flow id is its own state's, so a later read can never replace a
 * newer sign-in of that App. An App gtmworks did not add with its own way back is not kept either: its link goes to the
 * Engine's loopback, which a person's browser cannot reach (docs/engine-probes/connections-tool.md, C8). Only an
 * Administrator opens the row: the database refuses everyone else, as it does on the Apps screen. Answers the Apps kept;
 * none when the session cannot be read.
 * @param {any} db the Conversation's person's own session
 * @param {{company:string,conversation:string,profile:string,session:string,person?:string,on:any,run?:string,turns?:{row:number,uid?:string}[]}} ask */
export async function noteToolSignIns(db,{company,conversation,profile,session,person,on,run,turns=[]}) {
 // A note the Engine wrote for the Agent in the middle of a Turn is no one's message and ends no Turn (#4477).
 /** @param {any} message */
 const wrote=message=>message?.role==='user'&&!engineNote(message);
 // A Conversation's Turns on the Engine's socket (#1473) name each one's message by the Engine's row of it (its `id`), or by its
 // own uid, where the Engine has written it on another row since (#4477).
 const [oldest]=turns.toSorted((one,two)=>one.row-two.row);
 /** @param {any} message @param {{row:number,uid?:string}} turn */
 const begins=(message,turn)=>wrote(message)&&sameMessage({row:Number(message.id),uid:message.message_uid},turn);
 // A turn can be longer than one page of 50 messages, so pages are read back until its own message is on them.
 // shortcut: a turn longer than five pages loses an answer from its first 250 messages; upgrade if a Run grows so long.
 let list=[];
 for(let page=0;page<5;page++) {
  const read=await on.sessions.messages(session,{offset:page*50}).catch(()=>null);
  if(read?.state!=='found') break;
  list=[...read.messages,...list];
  if(!read.more) break;
  if(oldest?list.some(message=>begins(message,oldest)):run!==undefined?list.some(message=>wrote(message)&&submissionOf(message)===run):list.some(wrote)) break;
 }
 // Which answers are this turn's: those after its own message. A Run names that message; a read without it takes the
 // newest turn. A page that starts inside a turn is that turn's, so its answers count; one that starts a later turn's own
 // message holds none of the Run's.
 const own=run!==undefined?list.findLastIndex(message=>wrote(message)&&submissionOf(message)===run):-1;
 const lastUser=list.findLastIndex(wrote);
 const from=own>=0?own+1:run!==undefined?(list.length&&!wrote(list[0])?0:list.length):lastUser+1;
 // Named Turns: the answers after each one's own message, up to the next person's message, so a Turn that began after
 // one was read hides none of its answers, and a Turn not named is never read.
 let inNamed=false;
 const theirs=turns.length?list.filter(message=>{ if(wrote(message)) { inNamed=turns.some(turn=>begins(message,turn)); return false; } return inNamed; }):list.slice(from);
 const answers=[];
 for(const message of theirs) {
  if(message?.role!=='tool'||message.tool_name!==connectionsTool||typeof message.content!=='string') continue;
  try { answers.push({answer:JSON.parse(message.content),at:Number(message.timestamp)}); } catch { /* not the tool's answer */ }
 }
 // One sign-in per App: the latest authorization is the one whose link the Agent said last, so it is the one kept.
 const chosen=new Map(); const mine=new Set();
 for(const {answer,at} of answers) for(const target of Array.isArray(answer?.targets)?answer.targets:[]) {
  const key=typeof target?.name==='string'?target.name.trim().toLowerCase():'';
  if(target?.kind!=='mcp'||target?.action!=='authorize'||target?.state!=='initiated'||typeof target?.connect_url!=='string'||!appKey.test(key)) continue;
  let link=null; try { link=new URL(target.connect_url); } catch { link=null; }
  // Only an App gtmworks wrote into the profile comes back to gtmworks: a catalogue App the tool installed itself sends
  // the person's browser to the Engine's loopback, which it cannot reach, and that sign-in is never kept (C8).
  const state=link?.searchParams.get('state');
  if(!link||link.searchParams.get('redirect_uri')!==callbackOf(key)||typeof state!=='string'||!flowState.test(state)) continue;
  const flow=toolFlow(conversation,state);
  // A row for this sign-in already exists, waiting or finished: a second one would replace a newer sign-in of that App.
  const {data:held}=await db.from('company_app_sign_ins').select('flow_id').eq('flow_id',flow).maybeSingle();
  mine.add(flow);
  chosen.set(key,{flow,at,held:Boolean(held)});
 }
 const open=[...chosen].filter(([,signIn])=>!signIn.held);
 if(!open.length) return [];
 const agents=await seenAgents(db,company);
 const agent=agents?.find(row=>row.profile===profile&&row.own)?.agent??null;
 if(!agent) return [];
 const opened=[];
 for(const [key,{flow,at}] of open) {
  // Another sign-in of that App, from another Conversation or the Apps screen, that is still open and was started after
  // this turn answered is the one the way back must find: this turn's answer never takes it over. This turn's own
  // authorizations are its to order — the latest has just replaced the earlier — and one of a later turn is newer.
  let observed=null;
  if(person) {
   observed=await latestSignIn(db,{app:key,person,open:true});
   const started=observed?Date.parse(String(observed.started_at??''))/1000:NaN;
   if(observed&&observed.flow_id!==flow&&!mine.has(observed.flow_id)&&Number.isFinite(started)&&Number.isFinite(at)&&started>=at) continue;
  }
  // The database checks the open row again as it replaces it, under a lock, so a sign-in that started between this read
  // and the replace is never taken over; one it refuses opened no row (#2193).
  const kept=person
   ? await db.rpc('start_app_sign_in',{c:company,app_key:key,flow,agent,observed_flow:observed?.flow_id??null,observed_at:observed?.started_at??null})
   : await db.rpc('start_app_sign_in',{c:company,app_key:key,flow,agent});
  if(!kept.error&&kept.data!==false) opened.push(key);
 }
 return opened;
}

// The vendor sent the person back to gtmworks (/api/apps/callback/<app>). The answer goes on to the Engine only for an
// open sign-in of that app the person started, in a Company they are still an Owner of, and in the profile of the Agent
// it was started for (none: the main profile, as the previous version started it); the connect is then logged once.
// A sign-in Hermes's own connections tool started from a Conversation (#1133) has no flow the Engine's dashboard knows:
// its answer goes to the plugin's relay, the flow waiting in the gateway's own process (gtmworks-plugin/connections.py),
// and the person comes back to the Conversation it was asked in. Returns where to send the person: the Company's slug
// (null when no sign-in of theirs is known), the outcome, and that Conversation when there is one.
/** `company` narrows it to one Company's sign-in; `expired` says the Engine knows no sign-in that waits for this answer.
 * @param {any} db @param {{person:string,app:string,answer:Record<string,string>,company?:string}} request */
export async function finishCompanyAppSignIn(db,{person,app,answer,company}) {
 const key=serverKey(app);
 // Only an open sign-in is matched: the answer of a sign-in that was replaced or already finished is never applied to
 // another one.
 const open=key?await latestSignIn(db,{app:key,person,company,open:true}):null;
 if(!key||!open) return {slug:null,outcome:'failed'};
 const slug=typeof open.companies?.slug==='string'?open.companies.slug:null;
 const conversation=toolConversation(open.flow_id);
 const target=await companyEngine(open.company_id,{reader:db});
 if(!target) return {slug,outcome:'failed'};
 const agents=open.agent_id?await appAgents(db,open.company_id):[];
 const profile=open.agent_id?agents?.find(found=>found.id===open.agent_id&&found.own)?.profile:target.profile;
 if(!profile) return {slug,outcome:'failed'};
 const finished=await target.on(profile).apps.finishSignIn({key,flow:open.flow_id,answer});
 // The Engine's own callback route knows only the flows its dashboard started; one Hermes's connections tool started
 // answers `expired` there too, and is finished by the plugin's relay instead (C6 and C7 of the probe). Only that kind of
 // row is relayed — its flow id names the Conversation and the sign-in's own state — so an ordinary Apps-screen flow, or an
 // older link whose state is not this row's, never finishes and logs a row the link did not start.
 const relayable=conversation!==null&&toolFlow(conversation,String(answer?.state??''))===open.flow_id;
 const relayed=finished.state==='expired'&&relayable?await target.on(profile).plugin.relaySignIn({server:key,answer}):null;
 // The relay only hands the answer to the waiting flow: the Engine trades the code for the token in its own process, and
 // a vendor may refuse it there. What says the sign-in worked is the App itself, whose own test uses that token (the flow
 // saves it within a few seconds), so nothing is logged and no row closed until it answers.
 const signedIn=async()=>{
  for(let tries=0;tries<20;tries++) {
   const tested=await target.on(profile).apps.test(key).catch(()=>null);
   if(tested?.state==='connected') return true;
   await new Promise(resolve=>setTimeout(resolve,500));
  }
  return false;
 };
 const approved=finished.state==='approved'||Boolean(relayed?.state==='relayed'&&await signedIn());
 if(approved) {
  // Every Agent that has the App gets the sign-in with this one (#4449). One the Engine could not share now is shared by the
  // page that follows it, whose next ask finds the row still open.
  const having=await shareFinishedSignIn(db,{company:open.company_id,key,flow:open.flow_id,at:target.on(profile),agent:open.agent_id??null,agents:agents??[]});
  // A sign-in the Agent asked for in a Conversation has no page that asks again: it works for that Agent now, so its row
  // closes with its line, and the plugin shares it at the Agent's next turn.
  if(!having&&conversation) { const closed=await db.rpc('finish_app_sign_in',{app_key:key,flow:open.flow_id}); if(closed.error) throw closed.error; return {slug,outcome:'connected',conversation}; }
  return having?{slug,outcome:'connected',...(conversation?{conversation}:{})}:{slug,outcome:'waiting'};
 }
 return {slug,outcome:finished.state==='waiting'?'waiting':'failed',...(finished.state==='expired'?{expired:true}:{})};
}
