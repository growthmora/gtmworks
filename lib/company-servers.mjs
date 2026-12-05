import { randomBytes } from 'node:crypto';
import { offeredApp, appKey, serverKeyOf } from './app-catalogue.mjs';
import { agentEngine, companyEngine } from './engine/handle.mjs';
import { sandboxCommandOk, sandboxKeyRowsOk } from './sandbox-command.mjs';
import { callbackOf, badToken, latestSignIn, withoutToken } from './company-apps.mjs';
import { isUuid } from './uuid.mjs';

// The Owner's own MCP server (#458): one card in the apps sheet adds any remote server by its name, address and sign-in
// kind, and the Agent it is added to gets every tool the server lists. gtmworks keeps no server and no token: the Engine's
// own profile is the only record, and a pasted token goes straight to the Engine's server route and never to a database
// call, a log row or a response. A command (stdio) server is its own kind (#459, ADR 0024): the Owner gives a command and
// its arguments and no address, and it runs in the Company's work sandbox (lib/sandbox-command.mjs), never in the
// Engine's own container (ADR 0018); a command beside an address is refused before the Engine is asked. Its keys (#1021,
// ADR 0038) go into the Agent profile's own secrets by name and are never kept by gtmworks.

const actions=['add','test'];
// The address is the one thing that reaches the Engine, so it is a URL of http or https with no credentials and no more
// than a server address needs.
const addressOk=value=>{
 if(typeof value!=='string'||!value||value.length>2000||/[\s\u0000-\u001f]/.test(value)) return false;
 try { const url=new URL(value); return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&Boolean(url.hostname); } catch { return false; }
};

// The Owner adds or tests one server for one Agent whose profile is its own. `add` starts the sign-in for an OAuth server
// and returns its https page; a token, no-sign-in or command server is turned on at once and its state is the Engine's
// reach. `test` probes without leaving a server the profile did not have; a server already there is probed as it stands.
/** @param {any} db @param {{company:string,person:string,agent:unknown,action:unknown,name:unknown,url:unknown,kind:unknown,token?:unknown,command?:unknown,args?:unknown,keys?:unknown}} request */
export async function changeCompanyServer(db,{company,person,agent,action,name,url,kind='none',token,command,args,keys}) {
 const sandboxed=kind==='command';
 if(!actions.includes(String(action))||!isUuid(agent)) return {status:400,body:{error:'appsInvalid'}};
 if(typeof name!=='string'||!name.trim()||!['none','header','oauth','command'].includes(String(kind))) return {status:400,body:{error:'appsServerInvalid'}};
 // A command server has a command and no address; every other kind has an address and no command, so a command never
 // reaches the Engine as the Engine's own process (ADR 0018, ADR 0024). A key's name, its value and its duplicates are
 // refused here, with the command, before the Engine is asked (#1021).
 const keysOk=keys===undefined||sandboxKeyRowsOk(keys);
 if(sandboxed) {
  if(url!==undefined&&url!==''||token!==undefined&&token!==''||!sandboxCommandOk(command,args)||!keysOk) return {status:400,body:{error:'appsServerInvalid'}};
 } else if(command!==undefined||args!==undefined||keys!==undefined||!addressOk(url)) return {status:400,body:{error:'appsServerInvalid'}};
 const key=serverKeyOf(name);
 if(!appKey.test(key)) return {status:400,body:{error:'appsServerInvalid'}};
 // A name gtmworks connects itself is taken; a preset's (Open Design) is the Owner's to add under.
 if(offeredApp(key)||key==='own') return {status:400,body:{error:'appsServerInvalid'}};
 if(kind==='header'&&(typeof token!=='string'||badToken(token))) return {status:400,body:{error:'appsTokenInvalid'}};
 // Checked on the server as every app step is: a person who is not an active Owner changes nothing.
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return {status:403,body:{error:'appsNotAllowed'}};
 const target=await companyEngine(company,{reader:db});
 if(!target) return {status:409,body:{error:'appsNoEngine'}};
 const failed=state=>({status:state==='unreachable'?503:502,body:{error:'appsFailed'}});
 const seen=await agentEngine(db,{company,agent});
 const one=seen.agent?.own===true?seen.agent:null;
 const at=seen.engine;
 if(!one||!at) return {status:409,body:{error:'appsAgentNotOwn'}};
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
   if(removed.state!=='disconnected') cleaned=removed.state;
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
   return {status:200,body:{key,state:tested.state,tools,...(tested.reason?{reason:withoutKeys(withoutToken(tested.reason,token))}:{})}};
  }
  return failed(tested?.state??'failed');
 }
 if(kind==='oauth') {
  // A person has one open sign-in per server; an earlier one gives way to the new one, as every app's does.
  const open=await latestSignIn(db,{app:key,person,open:true});
  if(open) { const before=open.company_id===company?target:await companyEngine(open.company_id,{reader:db}); if(before) await before.on(before.profile??'default')?.apps.cancelSignIn(open.flow_id); }
  const started=await at.apps.startSignIn(key,callbackOf(key),{url,auth:server.auth,token});
  if(started.state==='busy') return {status:409,body:{error:'appsBusy'}};
  if(started.state!=='started') return failed(started.state);
  const kept=await db.rpc('start_app_sign_in',{c:company,app_key:key,flow:started.flow,agent:one.agent});
  if(kept.error) { await at.apps.cancelSignIn(started.flow); return {status:403,body:{error:'appsNotAllowed'}}; }
  return {status:200,body:{key,url:started.url}};
 }
 const stopped=await prepare(server);
 if(stopped) return failed(stopped);
 // The server is on for the Agent from here, so its Activity log line is written now, before the test that may wait its
 // turn on the Engine: a test that does not pass, or a web process that stops while it waits, never leaves an App on with
 // no line for it (#1448). The line names a keyed server's keys by name, never a value (#1021).
 const names=/** @type {{name:string}[]|undefined} */(keys)?.map(row=>row.name)??[];
 const logged=await db.rpc('record_app_connected',{c:company,app_key:key,agent:one.agent,...(names.length?{env_names:names}:{})});
 if(logged.error) return failed('failed');
 const tested=await at.apps.testServer(key,{secrets});
 if(tested.state==='attention') return {status:200,body:{key,state:'attention',...(tested.reason?{reason:withoutKeys(withoutToken(tested.reason,token))}:{})}};
 return tested.state==='connected'?{status:200,body:{key,state:'connected'}}:failed(tested.state);
}
