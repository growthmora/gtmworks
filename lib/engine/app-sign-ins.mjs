import { agentName, manage, query, reachable, stepState } from './wire.mjs';

// One sign-in of an App for every Agent an Administrator picked (#4449, ADR 0080). The Engine keeps a browser sign-in per
// profile; gtmworks's plugin keeps the files once and links each picked Agent's profile to them
// (gtmworks-plugin/app_sign_ins.py). These are its steps; only profile names and whether there is a sign-in come back.
// Each is a write to the Engine, so every kept test of its Apps is dropped with it (lib/settings-part-kept.mjs dropEngine):
// a refusal kept while an Agent had no sign-in is never shown after it has one.
/** @param {any} connection @param {string} step @param {{app:string,profiles:string[]}} [body]
 * @returns {Promise<{state:'done',shared:boolean,profiles:string[]}|{state:string,shared:false,profiles:string[]}>} */
async function signInStep(connection,step,body) {
 const none=/** @param {string} state */state=>({state,shared:/** @type {const} */(false),profiles:[]});
 if(!reachable(connection)) return none('unreachable');
 try {
  // A renewal of the sign-in that is under way is waited for, 30 seconds at most.
  const answered=await manage(connection,`/api/plugins/gtmworks/app-sign-ins/${step}`,{method:'POST',body:body??{},timeout:45000});
  if(!answered.response.ok||answered.result?.ok!==true) {
   const state=stepState(answered); const profiles=body?.profiles??[];
   // An earlier plugin (#4491) shares no sign-in: each Agent's is its own, so one Agent is signed in, turned off and removed
   // as before. Only one sign-in for several Agents needs the newer plugin.
   return state==='older'&&!(step==='join'&&profiles.length>1)?{state:'done',shared:false,profiles}:none(state);
  }
  return {state:'done',shared:answered.result.shared===true,profiles:Array.isArray(answered.result.profiles)?answered.result.profiles.filter(name=>typeof name==='string'&&agentName.test(name)):[]};
 } catch { return none('unreachable'); }
}
/** The App's sign-in given to the picked Agents' profiles, which have the App on: `shared` says whether there is one; with
 * none, they wait for the next that finishes. @param {any} connection @param {{app:string,profiles:string[]}} asked */
export const joinSignIn=(connection,asked)=>signInStep(connection,'join',asked);
/** A sign-in that finished in this connection's profile, given to every Agent that has the App: `profiles` are theirs.
 * @param {any} connection @param {string} app */
export const shareSignIn=(connection,app)=>signInStep(connection,'share',{app,profiles:[connection.profile]});
/** The profiles' sign-in taken away; the last Agent's takes the sign-in itself. @param {any} connection @param {{app:string,profiles:string[]}} asked */
export const leaveSignIn=(connection,asked)=>signInStep(connection,'leave',asked);
/** The sign-ins only deleted Agents had, removed. @param {any} connection */
export const pruneSignIns=connection=>signInStep(connection,'prune');
/** The Apps this profile has on that wait for their first sign-in (#4621): a browser sign-in with no token kept, by its files
 * and never by a value (gtmworks-plugin/apps.py waiting). Null when the Engine cannot say, an earlier plugin included.
 * @param {any} connection @returns {Promise<string[]|null>} */
export async function unsignedApps(connection) {
 if(!reachable(connection)) return null;
 try {
  const {response,result}=await manage(connection,`/api/plugins/gtmworks/app-sign-ins/waiting${query(connection.profile)}`);
  return response.ok&&Array.isArray(result?.apps)?result.apps.filter((/** @type {unknown} */ name)=>typeof name==='string'):null;
 } catch { return null; }
}
