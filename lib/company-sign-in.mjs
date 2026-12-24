import { companyEngine } from './engine/handle.mjs';
import { accountId, keyAccount } from './provider-names.mjs';
import { forgetProviderOrder, readProviderOrder } from './provider-order.mjs';
import { signInProviders } from './engine/handle.mjs';
import { profilesOf, signInPlan, spaceOfCompany } from './engine-read-plans.mjs';
import { readPath } from './engine/handle.mjs';
import { unmeasured } from './settings-part-kept.mjs';

// A Company's model sign-in (#3; #384, ADR 0018). It lives on the root profile of the Company's own Engine, and the
// Engine gives it to every Agent profile of that Company with none of its own. `db` is the signed-in person's own
// session: the database says which profiles are the Company's (company_engine_target) and is_company_owner says whether
// they may change it. The Engine is reached with the key of the Company's Engine record (#380). What goes back to the
// browser is the state of each provider, and for a ChatGPT sign-in its code, its https link and the session to poll:
// never a credential, a token preview or Hermes's own error text.

const root='default';
// The causes of a call nothing could connect to (lib/engine/transport.mjs failureCause): the Engine is not running. A
// stopped container refuses its port, or its name leaves the install's network with it; a network gone between two
// running hosts (noNetwork) also covers a connection dropped after it was made, so it stays a read asked again.
const notRunning=new Set(['refused','nameNotFound']);


// What a member of the Company sees: the state of ChatGPT and Claude for it. The root profile's sign-in serves every
// Agent of the Company; one an earlier version left on the Company's profile serves its main Agent only, and one left on
// an Agent's own profile that Agent only. Those are still read so the Owner can remove them. signIns is null when
// unknown. A Company whose Engine is not made, or is stopped (#3006), gets one plain state instead (`noEngine`) and no
// sign-in action: asking it would fail, and the person is told the install owner can start it. An Engine that is made but did
// not answer in time (busy, or just restarted) is not that (#2610): its sign-ins are unknown (`signIns` null with the
// Company's profiles named), a read that failed and is asked again, never a word that the Engine is not running.
// `accounts` are the root's subscription accounts one by one (#618), two of one kind apart by the Engine's id; null when
// the Engine did not list them, and the provider's state above still says whether it is connected. Each account is read
// as the Engine would use it now (accountNow below). A provider is `dead` when the Engine took its only sign-in out of the
// pool, refused for good (#4488). Beside another account of the provider it is not said: a new sign-in is then added beside
// that one and leaves the Engine's word of the old one as it was, so it would read as signed out for good. Asked with `keysOut`
// (the Providers list, #2702), it also says which keys are out of usage (keysOutOf below); `keysOut` null when no pool was
// read, which leaves the sign-ins a whole read: only the quota is read again, on its own (readCompanyKeysOut, #2997).
/** @param {any} db @param {{company:string,keysOut?:boolean,owner?:boolean}} request */
export async function readCompanySignIns(db,{company,keysOut:asked=false,owner=false}) {
 if(!await companyEngine(company)) return {profile:null,profiles:null,signIns:null,noEngine:true};
 const target=await companyEngine(company,{reader:db});
 if(!target) return {profile:null,profiles:null,signIns:null};
 const read=(/** @type {string} */ profile)=>target.on(profile)?.providers.signIns()??Promise.resolve({state:'failed',signIns:null});
 // The root's reads, each profile's own and the pool's accounts, in one call (#2478, ADR 0065): the profiles' answers are
 // used below only when the root does not hold every provider, but a second call after the root's answer cost a Company with
 // one provider on the root a whole round trip (#3274), and a few more reads in the same call cost none.
 const space=spaceOfCompany(company);
 await target.prefetch([...signInPlan(target),...(owner?[readPath.subscriptionAccounts(root)]:[]),...asked?poolPlan(target,space):[]]);
 // A pool that does not answer is the quota unread (`keysOut` null), never the sign-ins: its call is judged by that shape,
 // so the read stays whole and is kept, and the browser reads the quota again on its own (#2997).
 const outRead=asked?unmeasured(()=>keysOutOf(db,target,company)):null;
 const atRoot=await read(root);
 // A root read nothing could connect to (the connection refused, or the Engine's name gone with its container) is an
 // Engine made but not running (#3006): one plain state, as for none. A timeout or an error answer is a read asked again.
 if(atRoot.state==='unreachable'&&notRunning.has(/** @type {any} */(atRoot).cause)) return {profile:null,profiles:null,signIns:null,noEngine:true};
 if(atRoot.state!=='found') return {profile:target.profile,profiles:target.profiles,signIns:null};
 // Only a provider the root does not hold can be an older one of the Company's, so nothing is read otherwise.
 // A profile that could not be read is named (`unread`), so no caller takes its sign-ins as absent (#422).
 const elsewhere=new Map(); let unread=false;
 if(signInProviders.some(id=>!atRoot.signIns[id].connected)) {
  const own=target.profile?await read(target.profile):null;
  if(own&&own.state!=='found') unread=true;
  if(own?.state==='found') for(const id of signInProviders) if(own.signIns[id].connected) elsewhere.set(id,'mainAgentOnly');
  for(const profile of target.profiles.filter(name=>name!==target.profile)) {
   const other=await read(profile);
   if(other.state!=='found') { unread=true; continue; }
   for(const id of signInProviders) if(other.signIns[id].connected&&!elsewhere.has(id)) elsewhere.set(id,'someAgentsOnly');
  }
 }
 const signIns=Object.fromEntries(signInProviders.map(id=>[id,{state:atRoot.signIns[id].connected?'connected':elsewhere.get(id)??'notConnected',flow:atRoot.signIns[id].flow}]));
 const providers=/** @type {NonNullable<ReturnType<typeof target.on>>} */(target.on(root)).providers;
 const [listed,said]=await Promise.all([providers.accounts(owner?{email:true}:undefined),providers.accountStates()]);
 const states=said.accounts??[];
 const accounts=listed.state==='found'&&listed.accounts?listed.accounts.map(row=>accountNow(row,states,said.state==='older')):null;
 for(const row of states) if(accounts&&row.account===null&&row.state==='signed_out'&&signIns[row.provider]?.state==='notConnected') signIns[row.provider].dead=true;
 return {profile:target.profile,profiles:target.profiles,signIns,accounts,...(asked?await outRead:{}),...(unread?{unread}:{})};
}

// One account as the Engine would use it now (#4488), by its own reading of its pool (account_states.py), as the bell judges it
// (lib/company-account-faults.mjs): the pool's mark alone stays after the account's reset until the next Run clears it, and
// says a refused sign-in as a used-up quota. A marked account the Engine gave no state for is not known (`exhausted` null);
// one with no mark works. `stateOlder`: the plugin the Engine runs cannot say it yet (#4491).
/** @param {import('./company-sign-in.mjs').SubscriptionAccount} row @param {import('./engine/providers.mjs').AccountStateRow[]} states @param {boolean} older */
function accountNow({exhausted,dead,...row},states,older) {
 const now=states.find(found=>found.provider===row.provider&&found.account===row.account)?.state;
 return {...row,exhausted:now==='quota'||(now===undefined&&exhausted?null:false),...dead||now==='signed_out'?{dead:/** @type {const} */(true)}:{},...older&&exhausted&&!dead?{stateOlder:/** @type {const} */(true)}:{}};
}

// The reads a quota read asks, in the one call of its part (#2478): the shared space's pool, which runs no model, and what
// each account of the Company's profiles can do now (gtmworks-plugin/account_states.py), a few milliseconds of the Engine a
// profile. Each profile's whole model list was asked for it too, 40 to 70 ms each of the Engine's one process, to learn of
// nearly every one of them that nothing is out.
/** @param {{profile:string|null,profiles:string[]}} target @param {string} space */
const poolPlan=(target,space)=>[readPath.pool(space),...profilesOf([target.profile,...target.profiles]).map(profile=>readPath.accountStates(profile))];
/** @param {any} target @param {string} profile @returns {Promise<string[]|null>} */
const poolOut=(target,profile)=>(target.on(profile)?.providers.keysOut()??Promise.resolve(null)).catch(()=>null);
// Which keys are out of usage, and for which Agent (#3406). Each Agent's profile holds its own copy of a key, and the Engine
// marks a key out only in the pool of the profile whose run hit the limit (credential_pool.py mark_exhausted_and_rotate):
// the shared space runs no model, so its pool alone says nothing of the Agents (#2965 read only it). So each Agent's own
// pool is read, and where it marks a key out, that profile's own model list says until when (an Agent whose list could
// not be read then is not sure) (its `limit`, read only on the Providers list's quota read: the Company's other screens
// ask no Agent's list, #2997); a list that names no limit for it is a mark the Engine no longer benches by (its reset
// passed), so the key is not out for that Agent. The same list names each model it cooled on every usable entry while the
// account is not benched (#3430), kept for that Agent as `provider/model`. That cooldown is kept apart from the pool's mark
// (credential_pool_model_cooldowns.py model_cooldown_until leaves `last_status` as it was), so an Agent's pool and list are
// asked when any of its accounts is not working now or has a model cooled (`calm`), marked or not (#3433), all of them in
// one more call; with every account working and no model cooled the Engine benches nothing, and its list has no limit to
// name. An Agent whose accounts could not be read is not sure; a cooled one whose list could not be read keeps answering.
// `agentsOut`: by Agent id, each provider out for that Agent, and each model cooled for it, with its reset time, or null
// for an Agent whose pool, or the list its marks are checked on, was not read ("not sure"); absent when the Company's
// Agents were not read. `keysOut`: each provider out for any Agent, or in the shared space's pool, which stays the answer
// when the Agents were not read; null when no pool was read. `agentsUnread`: some Agent's entry is null, or the Agents
// were not read, though `keysOut` was, so the browser asks the quota again on its own until they answer (#3430, #3435).
/** @typedef {{keysOut:string[]|null,agentsOut?:Record<string,Record<string,string|null>|null>,agentsUnread?:true}} KeysOutRead */
/** @param {any} db @param {any} target @param {string} company @returns {Promise<KeysOutRead>} */
async function keysOutOf(db,target,company) {
 const [rows,spaceOut]=await Promise.all([agentProfiles(db,company),poolOut(target,spaceOfCompany(company))]);
 // The Agents unread, the shared space's answer is the Company's, and the Agents are said unread (#3435 review).
 if(!rows) return {keysOut:spaceOut,...spaceOut?{agentsUnread:/** @type {const} */(true)}:{}};
 const profiles=profilesOf(rows.map(row=>row.profile));
 // Only an Agent the Engine record does not list is not in poolPlan's call: such ones are asked in one of their own.
 const planned=new Set(profilesOf([target.profile,...target.profiles]));
 const unplanned=profiles.filter(profile=>!planned.has(profile));
 if(unplanned.length) await target.prefetch(unplanned.map(profile=>readPath.accountStates(profile)));
 const states=new Map(await Promise.all(profiles.map(async profile=>/** @type {const} */([profile,await target.on(profile)?.providers.accountStates()??null]))));
 const calm=profiles.filter(profile=>states.get(profile)?.accounts?.every((/** @type {{state:string,cooled:string[]}} */ one)=>one.state==='working'&&!one.cooled.length));
 // An Engine whose plugin is of an earlier release has no such read (`older`, or `failed`): its pools and lists are asked, as before it.
 const limited=profiles.filter(profile=>['found','older','failed'].includes(states.get(profile)?.state)&&!calm.includes(profile));
 if(limited.length) await target.prefetch(limited.flatMap(profile=>[readPath.pool(profile),readPath.modelOptions(profile)]));
 /** @type {Map<string,string[]|null>} */
 const pools=new Map(calm.map(profile=>[profile,[]]));
 for(const [profile,out] of await Promise.all(limited.map(async profile=>/** @type {const} */([profile,await poolOut(target,profile)])))) pools.set(profile,out);
 const limits=new Map(await Promise.all(limited.filter(profile=>pools.get(profile)).map(async profile=>/** @type {const} */([profile,
  await (target.on(profile)?.models.poolLimits()??Promise.resolve(null)).catch(()=>null)]))));
 /** @type {Record<string,Record<string,string|null>|null>} */
 const agentsOut={};
 for(const row of rows) {
  const out=pools.get(row.profile); const back=limits.get(row.profile);
  // A mark whose list could not be read may be one the Engine no longer benches by: not sure, never stopped.
  agentsOut[row.agent]=!out||out.length&&!back?null:{...Object.fromEntries(out.filter(provider=>back?.accounts[provider]).map(provider=>[provider,/** @type {string} */(back?.accounts[provider])])),...back?.models};
 }
 // A cooled model (`provider/model`) is no key out: only providers count here.
 const named=[...Object.values(agentsOut).filter(found=>found!==null).map(found=>Object.keys(/** @type {object} */(found)).filter(name=>!name.includes('/'))),...spaceOut?[spaceOut]:[]];
 const keysOut=named.length?[...new Set(named.flat())]:null;
 return {keysOut,agentsOut,...keysOut&&Object.values(agentsOut).includes(null)?{agentsUnread:/** @type {const} */(true)}:{}};
}
// Each of the Company's Agents the reader sees, with the profile it runs on: the rows the Models part reads them by
// (company_agent_models, lib/engine-settings.mjs), so the browser matches each Agent's quota to its model. Null unread.
/** @param {any} db @param {string} company @returns {Promise<{agent:string,profile:string}[]|null>} */
async function agentProfiles(db,company) {
 try {
  const {data,error}=await db.rpc('company_agent_models',{c:company});
  return error||!Array.isArray(data)?null:data.filter(row=>typeof row?.agent==='string'&&typeof row.profile==='string'&&row.profile).map(row=>({agent:row.agent,profile:row.profile}));
 } catch { return null; }
}
// The Providers list's quota alone (#2702), read again by itself while a sign-in read could not read the pools (#2997):
// keysOutOf above; `keysOut` null when no pool was read, and none out `[]`. A Company whose Engine is not made gets
// `noEngine`, as its sign-ins do.
/** @param {any} db @param {{company:string}} request @returns {Promise<KeysOutRead&{noEngine?:true}>} */
export async function readCompanyKeysOut(db,{company}) {
 if(!await companyEngine(company)) return {keysOut:null,noEngine:true};
 const target=await companyEngine(company,{reader:db});
 if(!target) return {keysOut:null};
 await target.prefetch(poolPlan(target,spaceOfCompany(company)));
 return keysOutOf(db,target,company);
}

// The Company's log names each connect and disconnect by its provider (record_subscription_change, Owner only). The
// Engine already did the step, so a failed write is not the step's failure.
/** @param {any} db @param {{c:string,provider:string,connected:boolean,session:string|null}} change */
async function logChange(db,change) {
 try {
  const {error}=await db.rpc('record_subscription_change',change);
  if(error) console.error('Subscription change not logged',error.code||'');
 } catch { console.error('Subscription change not logged'); }
}

// An Owner starts, follows, cancels or removes a sign-in. Returns the answer and its HTTP status. A disconnect that
// names an `account` removes that one account of the root's (#618), and every other one stays as it was.
/** @param {any} db @param {{company:string,provider:unknown,intent:unknown,session?:unknown,account?:unknown}} request */
export async function changeCompanySignIn(db,{company,provider,intent,session,account}) {
 if(typeof provider!=='string'||!signInProviders.includes(provider)||!['start','poll','cancel','disconnect'].includes(String(intent))) return {status:400,body:{error:'signInInvalid'}};
 if(account!==undefined&&(!['disconnect','poll'].includes(String(intent))||typeof account!=='string'||!accountId.test(account))) return {status:400,body:{error:'signInInvalid'}};
 // Checked on the server for every step: a person who is not an active Owner of the Company changes nothing.
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return {status:403,body:{error:'signInNotAllowed'}};
 const target=await companyEngine(company,{reader:db});
 if(!target) return {status:409,body:{error:'signInNoProfile'}};
 const atRoot=/** @type {NonNullable<ReturnType<typeof target.on>>} */(target.on(root)).providers;
 const failed=state=>({status:state==='unreachable'?503:502,body:{error:'signInFailed'}});
 if(intent==='start') {
  const started=await atRoot.startSignIn(provider);
  if(started.state==='terminal_only') return {status:409,body:{error:'signInTerminalOnly'}};
  if(started.state!=='started') return failed(started.state);
  return {status:200,body:{session:started.session,code:started.code,link:started.link,expiresIn:started.expiresIn,interval:started.interval}};
 }
 if(intent==='poll'||intent==='cancel') {
  if(typeof session!=='string') return {status:400,body:{error:'signInInvalid'}};
  const result=intent==='poll'?await atRoot.pollSignIn(provider,session):await atRoot.cancelSignIn(session);
  if(['refused','unreachable','failed'].includes(result.state)) return failed(result.state);
  if(result.state!=='approved') return {status:200,body:{status:result.state}};
  await logChange(db,{c:company,provider,connected:true,session});
  // The account the sign-in finished on, named by its email when the Engine knows it (#4163). The pool's accounts are
  // read with their emails for the Owner who just signed in.
  const held=await atRoot.accounts({email:true}).catch(()=>({state:'unreachable',accounts:null}));
  const accounts=held.state==='found'?(held.accounts??[]).filter(found=>found.provider===provider):[];
  const chosen=account!==undefined?accounts.find(found=>found.account===account):accounts.at(-1);
  const email=chosen?.email??null;
  // Sign in again on a named account (#3205) names it: the approval answers the provider's accounts as the root's pool now
  // lists them. The Engine keeps an account's id when the same account signs in again (#618), so a new id is another
  // login added beside the named one, which still needs its own sign-in. Null when the pool could not be read.
  if(account===undefined) return {status:200,body:{status:'approved',email}};
  return {status:200,body:{status:'approved',accounts:held.state==='found'?accounts.map(found=>found.account):null,email,
   emails:Object.fromEntries(accounts.map(found=>[found.account,found.email??null]))}};
 }
 if(account!==undefined) {
  const removed=await atRoot.removeAccount(provider,account);
  if(removed.state==='disconnected') await logChange(db,{c:company,provider,connected:false,session:null});
  if(removed.state!=='disconnected'&&removed.state!=='nothing') return failed(removed.state);
  // Its name, its place and its switch go with it: they are one row (#618, #619, #940).
  await forgetProviderOrder(db,{company,provider,account});
  return {status:200,body:{status:'disconnected'}};
 }
 // A disconnect of the whole provider clears every account the root holds of it, so it is refused while the root holds
 // more than one or cannot say how many: each account is removed by its own id (#618). An older sign-in left on a
 // profile, which the root does not hold, is still removed this way.
 const held=await atRoot.accounts();
 if(held.state!=='found'||(held.accounts??[]).filter(found=>found.provider===provider).length>1) return {status:409,body:{error:'signInAccountNeeded'}};
 // The root's sign-in, and any the Company's profiles still hold of their own (an older one keeps shadowing the root's
 // for its profile), and no other Company's. Each is asked even after one fails, so a removal that happened is logged.
 const profiles=[...new Set([root,...(target.profile?[target.profile]:[]),...target.profiles])];
 const removed=[];
 for(const profile of profiles) removed.push((await target.on(profile)?.providers.disconnectSignIn(provider))?.state??'failed');
 if(removed.includes('disconnected')) await logChange(db,{c:company,provider,connected:false,session:null});
 const failure=removed.find(state=>state!=='disconnected'&&state!=='nothing');
 if(failure) return failed(failure);
 // The root's one account of this provider went with it: its row goes too, its place, switch and name (#619, #940), so
 // the same account signed in again starts switched on at the end of the list, under its kind's name. A failed forget is logged, as the account's own removal does.
 // One the Engine had dropped is in no pool (#4488), so every row left of the provider's subscriptions goes, never its key's.
 const kept=Object.keys(await readProviderOrder(db,company)??{}).filter(key=>key.startsWith(`${provider}:`)).map(key=>key.slice(provider.length+1)).filter(id=>id!==keyAccount);
 for(const id of new Set([...(held.accounts??[]).filter(found=>found.provider===provider).map(found=>found.account),...kept])) await forgetProviderOrder(db,{company,provider,account:id});
 return {status:200,body:{status:'disconnected'}};
}
