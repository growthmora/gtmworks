import { loopbackBack } from './app-loopback.mjs';
import { companyEngine } from './engine/handle.mjs';

// One sign-in of an App for every Agent an Administrator picked (#4449, ADR 0080), as the Apps screen, a chat's connect card
// and the vendor's way back carry it out (lib/company-apps.mjs, lib/company-servers.mjs). The App is turned on in every
// picked Agent's profile first; where the Company has a sign-in that works, the Agents are given it and no window opens;
// else one sign-in is started, in the first picked Agent's profile, and given to all of them once it finishes. What the
// Engine keeps of it, and which Agents have it, is only in the Engine (gtmworks-plugin/app_sign_ins.py).
/** @typedef {{id:string,profile:string,own:boolean}} AppAgent */

/** What a step that failed in the Engine answers. @param {string} state */
export const engineFailed=state=>state==='older'?{status:409,body:{error:'agentsOlder'}}:({status:state==='unreachable'?503:502,body:{error:'appsFailed'}});

// The newest sign-in of an app the person started in a Company (for an Agent), or in any Company; `open` keeps only
// those not yet finished. Row-level security shows a person only the sign-ins of Companies they are an Owner of. A read the
// database did not answer is `unreachable`, never taken for a person with no sign-in: theirs may still be open (#4820).
/** @param {any} db @param {{app:string,person?:string,company?:string,agent?:string,open?:boolean}} filter */
export async function latestSignIn(db,{app,person,company,agent,open}) {
 let request=db.from('company_app_sign_ins').select('company_id,agent_id,flow_id,started_at,finished_at,companies(slug)').eq('app',app);
 if(person) request=request.eq('started_by',person);
 if(company) request=request.eq('company_id',company);
 if(agent) request=request.eq('agent_id',agent);
 if(open) request=request.is('finished_at',null);
 const {data,error}=await request.order('started_at',{ascending:false}).limit(1).maybeSingle();
 return error?{state:'unreachable',row:null}:{state:'read',row:data};
}

/** Turns the App on for the picked Agents with one sign-in. `prepare` writes the App into one Agent's profile, `start` asks
 * the first one's for the vendor's page; `refused` answers a sign-in that did not start. A sign-in there already is tested
 * before it is trusted: one the vendor no longer takes is renewed for all of them by the sign-in that follows.
 *
 * `back` is the way back to gtmworks. With `loopback`, a vendor that refuses it, or refuses the registration without saying for what
 * (#5888), is asked once more, in the same press, with the one on the person's own computer (#4621, ADR 0084,
 * lib/app-loopback.mjs), and the answer says
 * `paste`: the person pastes the last page's address. The Engine keeps the one that worked in each Agent's settings, so the
 * next sign-in begins with it; a vendor that takes neither leaves `back` there. `held` is the profiles of the Company's
 * Agents: an Agent given a sign-in that another has already is given the way back it was made with.
 * @param {any} db @param {{company:string,person:string,key:string,target:any,picks:(AppAgent&{was:'absent'|'off'|'on'})[],
 *  back:string,loopback?:boolean,held:string[],prepare:(pick:AppAgent,at:any,back:string)=>Promise<string|null>,start:(at:any,back:string)=>Promise<any>,
 *  refused:(started:any)=>{status:number,body:any}}} ask
 * @returns {Promise<{status:number,body:any}>} */
export async function signInOnce(db,{company,person,key,target,picks,back,loopback=false,held,prepare,start,refused}) {
 // One sign-in for several Agents is the newer plugin's: refused before the App is turned on for any of them (#4491).
 if(picks.length>1&&!await target.on(picks[0].profile).plugin.knows('POST','/app-sign-ins/join')) return engineFailed('older');
 // A person has one open sign-in per app, in whichever Company and for whichever Agent they start it: the vendor's way
 // back then always matches it. An earlier one left open (its window closed) gives way to this one, before the Agents'
 // files are linked: the Engine puts back what that sign-in had set aside as it ends.
 const {state,row:open}=await latestSignIn(db,{app:key,person,open:true});
 if(state!=='read') return engineFailed(state);
 if(open) { const before=open.company_id===company?target:await companyEngine(open.company_id,{reader:db}); if(before) await before.on(before.profile??'default')?.apps.cancelSignIn(open.flow_id); }
 // Read before the App is written into any profile, which writes the way back anew.
 let way=back;
 if(loopback) for(const pick of picks) if(pick.was!=='absent'&&await target.on(pick.profile).apps.wayBack(key)===loopbackBack) { way=loopbackBack; break; }
 for(const pick of picks) { const stopped=await prepare(pick,target.on(pick.profile),way); if(stopped) return engineFailed(stopped); }
 // One sign-in is every picked Agent's, so each keeps the way back it is made with. One that could not be written keeps no
 // other from its own (#5888): what stopped one is answered once all were asked.
 const turnTo=async(/** @type {string} */ next)=>{ way=next; let stopped=null; for(const pick of picks) stopped=await target.on(pick.profile).apps.setWayBack(key,next)||stopped; return stopped; };
 const joined=await target.on(picks[0].profile).apps.joinSignIn({app:key,profiles:picks.map(pick=>pick.profile)});
 if(joined.state!=='done') return engineFailed(joined.state);
 const at=target.on(picks[0].profile);
 if(joined.shared) {
  // None of the picked had the App: the first other Agent that has it says which way back its sign-in needed.
  if(loopback&&way===back&&picks.every(pick=>pick.was==='absent')) for(const profile of held.filter(name=>!picks.some(pick=>pick.profile===name))) {
   const kept=await target.on(profile).apps.wayBack(key);
   if(kept===loopbackBack) { const stopped=await turnTo(kept); if(stopped) return engineFailed(stopped); }
   if(kept) break;
  }
  const tested=await at.apps.testServer(key);
  if(tested.state!=='attention'&&tested.state!=='waiting') {
   // The App is on for these Agents from here, whatever the test said: each has its Activity log line (#1448).
   const began=new Date().toISOString();
   for(const pick of picks) {
    const logged=await db.rpc(...(pick.was==='on'?['record_app_connected_missing',{c:company,app_key:key,agent:pick.id,env_names:[],began}]:['record_app_connected',{c:company,app_key:key,agent:pick.id,env_names:[],was:pick.was}]));
    if(logged.error) return engineFailed('failed');
   }
   return tested.state==='connected'?{status:200,body:{status:'connected',agents:picks.map(pick=>pick.id)}}:engineFailed(tested.state);
  }
 }
 let started=await start(at,way);
 if(loopback&&started.state==='vendorRefused'&&started.otherBack) {
  const first=started;
  // An earlier plugin cannot say that the App waits for its sign-in, so a list read while the person pastes would have the
  // Engine test it, which ends the sign-in they have open (shared-app-sign-in.md, L2): the update is asked for first.
  if(!await at.plugin.knows('GET','/app-sign-ins/waiting')) return engineFailed('older');
  const stopped=await turnTo(way===back?loopbackBack:back);
  started=stopped?{state:stopped}:await start(at,way);
  if(started.state!=='started'&&way!==back) await turnTo(back);
  // Refused again with no word on the address, or told that registration is not offered, the first refusal is the one told: it names the address, or says the same.
  if(started.state==='vendorRefused'&&started.reason==='registration') started=first;
 }
 if(started.state==='busy') return {status:409,body:{error:'appsBusy'}};
 if(started.state!=='started') return refused(started);
 const kept=await db.rpc('start_app_sign_in',{c:company,app_key:key,flow:started.flow,agent:picks[0].id});
 if(kept.error) { await at.apps.cancelSignIn(started.flow); return {status:403,body:{error:'appsNotAllowed'}}; }
 return {status:200,body:{url:started.url,...(way===loopbackBack?{paste:true}:{})}};
}

/** A sign-in that finished in one Agent's profile, given to every Agent that has the App, then logged: the Agent it was
 * started for by the row it closes, each other one that got the App by a line of its own. Asked again, by the browser that
 * follows it after the vendor's way back did, it changes and writes nothing more. Answers the Agents that have it, or
 * null when the Engine could not share it now: the row stays open, and the next ask or the next Connect shares it.
 * @param {any} db @param {{company:string,key:string,flow:string,at:any,agent:string|null,agents:AppAgent[]}} done @returns {Promise<string[]|null>} */
export async function shareFinishedSignIn(db,{company,key,flow,at,agent,agents}) {
 const shared=await at.apps.shareSignIn(key);
 if(shared.state!=='done') return null;
 const began=new Date().toISOString();
 const finished=await db.rpc('finish_app_sign_in',{app_key:key,flow});
 if(finished.error) throw finished.error;
 const having=agents.filter(one=>one.own&&(one.id===agent||shared.profiles.includes(one.profile)));
 for(const one of having) {
  if(one.id===agent) continue;
  const logged=await db.rpc('record_app_connected_missing',{c:company,app_key:key,agent:one.id,env_names:[],began});
  if(logged.error) throw logged.error;
 }
 return having.map(one=>one.id);
}

/** A sign-in that ended with no answer from the vendor: the Agent it ran in goes back to the shared one, as the Engine puts
 * its files back in that profile alone. One that could not be asked now is done at the Agent's next turn.
 * @param {any} at @param {string} key @param {string} profile */
export const relinkEndedSignIn=(at,key,profile)=>at.apps.joinSignIn({app:key,profiles:[profile]}).catch(()=>null);
