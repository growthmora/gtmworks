import { randomBytes } from 'node:crypto';
import { offeredApp, appKey, serverKeyOf, tokenNameFits } from './app-catalogue.mjs';
import { agentEngine, companyEngine, seenAgents } from './engine/handle.mjs';
import { appPaths } from './engine-read-plans.mjs';
import { sandboxCommandOk, sandboxKeyRowsOk } from './sandbox-command.mjs';
import { callbackOf, badToken, pickedOk, signInRefused, withoutToken } from './company-apps.mjs';
import { signInOnce } from './company-app-sign-in.mjs';
import { keptCatalogue } from './settings-part-kept.mjs';
import { isUuid } from './uuid.mjs';

// The Owner's own MCP server (#458): one card in the apps sheet adds any remote server by its name, address and sign-in
// kind, and the Agent it is added to gets every tool the server lists. gtmworks keeps no server and no token: the Engine's
// own profile is the only record, and a pasted token goes straight to the Engine's server route and never to a database
// call, a log row or a response. A command (stdio) server is its own kind (#459, ADR 0024): the Owner gives a command and
// its arguments and no address, and it runs in the Company's work sandbox (lib/sandbox-command.mjs), never in the
// Engine's own container (ADR 0018); a command beside an address is refused before the Engine is asked. Its keys (#1021,
// ADR 0061) go into the Agent profile's own secrets by name and are never kept by gtmworks.

const actions=['add','test'];
// What a server is, as two profiles' copies of one name are compared (#2607): its sign-in kind and address, or its command,
// arguments and key names. A token or a key's value is never part of it: gtmworks never reads one back.
/** @param {any} app */
// A key given as a file (#1022) is part of the server: the same names given another way are another server.
const definitionOf=app=>app?.auth==='command'
 ?JSON.stringify(['command',app.command??'',app.args??[],[...(app.keys??[])].sort(),[...(app.files??[])].sort()])
 :JSON.stringify([app?.auth??'none',app?.url??'']);
// The name a person types becomes the Engine's key for the server (serverKeyOf): English letters, digits and hyphens. A
// name with none of those has no key, and is refused for what it is (#2613), never as a wrong address.
// The address is the one thing that reaches the Engine, so it is a URL of http or https with no credentials and no more
// than a server address needs.
const addressOk=value=>{
 if(typeof value!=='string'||!value||value.length>2000||/[\s\u0000-\u001f]/.test(value)) return false;
 try { const url=new URL(value); return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&Boolean(url.hostname); } catch { return false; }
};

// The Owner adds or tests one server for one Agent whose profile is its own. `add` starts the sign-in for an OAuth server
// and returns its https page; a token, no-sign-in or command server is turned on at once and its state is the Engine's
// reach. An OAuth server is added for several Agents with one sign-in (#4449): `agents` names them. `test` probes without leaving a server the profile did not have; a server already there is probed as it stands.
/** @param {any} db @param {{company:string,person:string,agent?:unknown,agents?:unknown,action:unknown,name:unknown,url:unknown,kind:unknown,token?:unknown,command?:unknown,args?:unknown,keys?:unknown}} request */
export async function changeCompanyServer(db,{company,person,agents:several,agent=Array.isArray(several)?several[0]:undefined,action,name,url,kind='none',token,command,args,keys}) {
 const sandboxed=kind==='command';
 if(!actions.includes(String(action))||!isUuid(agent)) return {status:400,body:{error:'appsInvalid'}};
 if(several!==undefined&&(action!=='add'||kind!=='oauth'||!pickedOk(several)||several[0]!==agent)) return {status:400,body:{error:'appsInvalid'}};
 if(typeof name!=='string'||!name.trim()||!['none','header','oauth','command'].includes(String(kind))) return {status:400,body:{error:'appsServerInvalid'}};
 // A command server has a command and no address; every other kind has an address and no command, so a command never
 // reaches the Engine as the Engine's own process (ADR 0018, ADR 0024). A key's name, its value and its duplicates are
 // refused here, with the command, before the Engine is asked (#1021).
 const keysOk=keys===undefined||sandboxKeyRowsOk(keys);
 if(sandboxed) {
  if(url!==undefined&&url!==''||token!==undefined&&token!==''||!sandboxCommandOk(command,args)||!keysOk) return {status:400,body:{error:'appsServerInvalid'}};
 } else if(command!==undefined||args!==undefined||keys!==undefined||!addressOk(url)) return {status:400,body:{error:'appsServerInvalid'}};
 const key=serverKeyOf(name);
 if(!appKey.test(key)||key==='own') return {status:400,body:{error:'appsNameInvalid'}};
 // A name gtmworks connects itself is taken, and that App's page is where it is given (#2607); a preset's (Open Design)
 // is an Administrator's to add under.
 const catalogue=offeredApp(key);
 if(catalogue&&catalogue.source!=='own') return {status:409,body:{error:'appsNameTaken',key:catalogue.key}};
 if(kind==='header'&&(typeof token!=='string'||badToken(token))) return {status:400,body:{error:'appsTokenInvalid'}};
 // The Engine keeps a token under a name made from the key (MCP_<KEY>_API_KEY), and the Activity log names it: a name too
 // long for that is refused before the Engine is asked (#2908 review).
 if(kind==='header'&&!tokenNameFits(key)) return {status:400,body:{error:'appsNameLong'}};
 // Checked on the server as every app step is: a person who is not an active Owner changes nothing.
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return {status:403,body:{error:'appsNotAllowed'}};
 // When the Add began, before any profile is read: a turn-off logged since then is one this Add did not see (#3111).
 const began=new Date().toISOString();
 const target=await companyEngine(company,{reader:db});
 if(!target) return {status:409,body:{error:'appsNoEngine'}};
 const failed=state=>state==='older'?{status:409,body:{error:'agentsOlder'}}:({status:state==='unreachable'?503:502,body:{error:'appsFailed'}});
 const seen=await agentEngine(db,{company,agent});
 const one=seen.agent?.own===true?seen.agent:null;
 const at=seen.engine;
 if(!one||!at) return {status:409,body:{error:'appsAgentNotOwn'}};
 // The name is checked against every own Agent's profile before anything is written (#2607): a server of that name that
 // is another server (another address, sign-in kind or command) is never replaced, on this Agent or another; the person
 // is sent to that App's page. The same server is given to this Agent as a switch on its page would give it. A profile
 // that cannot be read now could hold it, so nothing is written.
 const agents=await seenAgents(db,company);
 if(!agents) return failed('unreachable');
 const picks=several===undefined?[agents.find(row=>row.agent===one.agent)??one]:several.map(id=>agents.find(row=>row.agent===id&&row.own===true));
 if(!picks.every(pick=>pick&&typeof pick.profile==='string')) return {status:409,body:{error:'appsAgentNotOwn'}};
 const profiles=[...new Set(agents.filter(row=>row.own===true&&typeof row.profile==='string').map(row=>String(row.profile)))];
 // One catalogue for every profile (#2478), any one of them, here the first own Agent's: only each profile's own servers
 // are read below.
 const catalogOf=profiles[0];
 if(catalogOf) await target.prefetch(appPaths(keptCatalogue(target.address)?null:catalogOf,profiles));
 const wanted=definitionOf(sandboxed?{auth:'command',command,args,keys:/** @type {{name:string,file?:boolean}[]|undefined} */(keys)?.map(row=>row.name)??[],files:/** @type {{name:string,file?:boolean}[]|undefined} */(keys)?.filter(row=>row.file===true).map(row=>row.name)??[]}:{auth:String(kind),url});
 /** @type {'absent'|'off'|'on'} */ let was='absent'; let taken=false;
 /** @type {Map<string,'off'|'on'>} */ const states=new Map();
 for(const profile of profiles) {
  const read=await target.on(profile).apps.read({test:false,catalogOf});
  if(read.state!=='found') return failed(read.state);
  const held=read.apps.find(app=>app.key===key&&app.source==='custom');
  if(!held) continue;
  if(definitionOf(held)!==wanted) taken=true;
  states.set(profile,held.state==='off'?'off':'on');
  if(profile===one.profile) was=held.state==='off'?'off':'on';
 }
 // A Test touches no server of that name (#1448), so it still probes; its answer says the name is taken, and Add is refused.
 if(taken&&String(action)==='add') return {status:409,body:{error:'appsNameTaken',key}};
 const server={key,url,auth:String(kind),token,redirectUri:kind==='oauth'?callbackOf(key):null};
 // A key the Administrator typed is never repeated in an answer: should the Engine's own reason echo one, it leaves as
 // `[redacted]`, as a pasted token does (#947, #1021).
 const forms=/** @type {{name:string,value:string}[]|undefined} */(keys)?.flatMap(one=>[one.value,Buffer.from(one.value,'utf8').toString('base64')]);
 // The longest value goes first, so a shorter one it contains never leaves the rest of it behind (#1037).
 forms?.sort((a,b)=>b.length-a.length);
 const withoutKeys=text=>forms?.reduce((said,value)=>withoutToken(said,value),text)??text;
 const prepare=(/** @type {any} */ given)=>sandboxed?at.apps.prepareCommandServer({key:given.key,command:/** @type {string} */(command),args:/** @type {string[]} */(args),keys:keys??[]}):at.apps.prepareServer(given);
 const secrets=forms??[];
 if(String(action)==='test') {
  // A probe never touches a server of that name: it is added fresh under a key of this Test's own and removed again. The
  // key ends in `_probe_` and eight random hex digits, which no own server's key can (serverKeyOf keeps letters, digits
  // and hyphens) and no catalogue key does, so two Tests of one name, from two tabs or two Owners, never probe or remove
  // each other's staged server, and each answer is redacted against its own request's values (#1448). A removal that
  // fails answers a failure, even when the tools were listed; the leftover card is the Owner's to Remove.
  const testKey=`${key.slice(0,49)}_probe_${randomBytes(4).toString('hex')}`;
  let tested=null; let stopped=null; let cleaned='disconnected';
  try {
   stopped=await prepare({...server,key:testKey});
   if(!stopped) tested=await at.apps.testServer(testKey,{secrets});
  } finally {
   const removed=await at.apps.disconnect(testKey);
   // A staged server that was never added leaves nothing to remove; its token goes with it (#2850).
   if(removed.state!=='disconnected'&&removed.state!=='absent') cleaned=removed.state;
  }
  if(cleaned!=='disconnected') return failed('failed');
  if(stopped) return failed(stopped);
  // A probe is never signed in to, so an OAuth server's probe waits for its sign-in (#1362): it answered, as a refusal
  // does, and its Test keeps saying so.
  if(tested?.state==='waiting') tested={...tested,state:'attention'};
  if(tested&&(tested.state==='connected'||tested.state==='attention')) {
   // A tool's name comes from the server that just received the keys or the token, so a name echoing one is redacted like
   // a reason (#1448).
   const tools=Array.isArray(tested.tools)?tested.tools.map(name=>withoutKeys(withoutToken(name,token))):tested.tools;
   return {status:200,body:{key,state:tested.state,tools,...(tested.reason?{reason:withoutKeys(withoutToken(tested.reason,token))}:{}),...(taken?{taken:true}:{})}};
  }
  return failed(tested?.state??'failed');
 }
 if(kind==='oauth') {
  const result=await signInOnce(db,{company,person,key,target,picks:picks.map(pick=>({id:String(pick?.agent),profile:String(pick?.profile),own:true,was:states.get(String(pick?.profile))??'absent'})),
   back:callbackOf(key),loopback:true,held:profiles,refused:signInRefused({company,agent:one.agent,app:key,token}),
   prepare:(_pick,on,back)=>on.apps.prepareServer({...server,redirectUri:back}),start:(on,back)=>on.apps.startSignIn(key,back,{url,auth:server.auth,token,prepared:true})});
  return result.status===200?{status:200,body:{key,...result.body}}:result;
 }
 const names=/** @type {{name:string}[]|undefined} */(keys)?.map(row=>row.name)??[];
 // An Agent that has this server on already keeps it as it is: Add never replaces a server or its token (#2607, #2851),
 // and writes no line for what did not change (#2609). Its page replaces a token. An earlier Add whose line could not be
 // written left it on with no line (#3042): the database writes that line now, once, when the log holds none saying the
 // App is on for the Agent, so an ordinary repeated Add still writes none, nor does one that a turn-off logged since it began
 // may have left off (#3111). The answer says which it was.
 if(was==='on') {
  const missing=await db.rpc('record_app_connected_missing',{c:company,app_key:key,agent:one.agent,env_names:names,began});
  return {status:200,body:{key,state:'had',...(missing.error||missing.data===null?{log:'missing'}:missing.data===true?{log:'written'}:{})}};
 }
 const stopped=await prepare(server);
 if(stopped) return failed(stopped);
 // The server is on for the Agent from here, so its Activity log line is written now, before the test that may wait its
 // turn on the Engine: a test that does not pass, or a web process that stops while it waits, never leaves an App on with
 // no line for it (#1448). The line says what the profile held before and that it is on now, never "connected" before the
 // server answered (#2609). It names a keyed server's keys by name, never a value (#1021). A line that could not be
 // written leaves the server on all the same: the answer says it was added and its line is missing (#3042), never "not
 // added", and the next Add of it for this Agent writes that line (above).
 const logged=await db.rpc('record_app_connected',{c:company,app_key:key,agent:one.agent,env_names:names,was});
 const log=logged.error?{log:'missing'}:{};
 // Added is added (#2608): a test that the Engine did not answer leaves the App on and unchecked, never "the engine
 // didn't answer" as if nothing was written.
 const tested=await at.apps.testServer(key,{secrets});
 if(tested.state==='attention') return {status:200,body:{key,state:'attention',...(tested.reason?{reason:withoutKeys(withoutToken(tested.reason,token))}:{}),...log}};
 return {status:200,body:{key,state:tested.state==='connected'?'connected':tested.state==='waiting'?'waiting':'unchecked',...log}};
}

/** The server an address is on, with nothing after it, for a reader who is not told the whole of it; nothing for one that
 * cannot be read. @param {string} address @returns {string|undefined} */
export const serverOf=address=>{ try { return new URL(address).origin; } catch { return undefined; } };
