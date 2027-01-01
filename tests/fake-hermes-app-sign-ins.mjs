import { randomUUID } from 'node:crypto';
// The fake Engine's shared App sign-ins (#4449), as gtmworks's plugin keeps them (gtmworks-plugin/app_sign_ins.py): one
// sign-in of an App for the profiles picked. `settings.appTokens` holds `<profile>:<App>` for a profile whose sign-in works,
// as the Engine's own files say it; `settings.appSharers` the profiles that share each App's one sign-in, one that waits for
// it included.
/** @param {any} settings @param {string} app */
const sharers=(settings,app)=>{ if(!settings.appSharers.has(app)) settings.appSharers.set(app,new Set()); return settings.appSharers.get(app); };
/** @param {any} settings @param {string} app */
const holding=(settings,app)=>[...settings.profiles].filter(([name,home])=>settings.appTokens.has(`${name}:${app}`)&&home.config?.mcp_servers?.[app]&&home.config.mcp_servers[app].enabled!==false).map(([name])=>name);
/** @param {any} settings */
export const pruneSharers=settings=>{ for(const names of settings.appSharers.values()) for(const name of [...names]) if(!settings.profiles.has(name)) names.delete(name); };

// What Hermes says of Buffer's own answer to gtmworks's way back, which names no address (#5888, asked of Buffer on 2027-01-01).
export const unnamedRefusal='Registration failed: 400 {"error":"invalid_client_metadata","error_description":"Invalid public MCP client registration request"}';
// And of a vendor that says plainly that it registers no App.
export const notOffered='Registration failed: 400 {"error":"invalid_client_metadata","error_description":"Dynamic registration is not available for this client."}';

// A sign-in begun, as the Engine's own route begins one and as gtmworks's plugin does in a folder apart: the plugin ends one still
// open for the same Agent and App, where the Engine's route answers 409.
/** @param {any} settings @param {{name:string,scoped:string,entry:any,host:string|undefined,apart:boolean,send:(status:number,body:any)=>void}} asked */
export function beginAppSignIn(settings,{name,scoped,entry,host,apart,send}) {
 const open=[...settings.appFlows.values()].filter(flow=>flow.server===name&&flow.profile===scoped&&['authorization_required','callback_received'].includes(flow.status));
 if(open.length&&!apart) return send(409,{detail:`MCP OAuth for '${name}' is already in progress`});
 for(const flow of open) flow.status='error';
 const id=randomUUID().replaceAll('-',''); const state=randomUUID();
 const redirect=entry.oauth?.redirect_uri||`http://${host}/api/mcp/oauth/callback/${name}`;
 if(settings.appAuthFailure) return send(settings.appAuthFailure.status,{detail:settings.appAuthFailure.detail});
 const ended=(/** @type {string} */ error)=>send(200,{flow_id:id,server_name:name,status:'error',authorization_url:null,error});
 if(typeof settings.appAuthError[name]==='string') return ended(settings.appAuthError[name]);
 const client=typeof entry.oauth?.client_id==='string'?entry.oauth.client_id:null;
 if(!client&&settings.dcrRefused.has(name)) return ended(notOffered);
 const taken=settings.wayBackTaken[name], given=redirect.startsWith('http://127.0.0.1:47613/')?'loopback':'public';
 if(!client&&taken&&taken!==given) return ended(settings.wayBackWords[name]?.[given]??'Registration failed: 400 {"error":"invalid_redirect_uri","error_description":"The provided redirect URIs are not approved for use by this authorization server."}');
 settings.appFlows.set(id,{server:name,profile:scoped,status:'authorization_required',state,redirect});
 const page=settings.appAuthPages[name]??`${settings.appAuthScheme}://auth.${name}.example/authorize`;
 return send(200,{flow_id:id,server_name:name,status:'authorization_required',authorization_url:`${page}?${client?`client_id=${encodeURIComponent(client)}&`:''}state=${state}&redirect_uri=${encodeURIComponent(redirect)}`,error:null});
}

/** A management call for shared sign-ins, answered; false when it is none. @param {any} settings @param {{url:URL,method:string|undefined,body:any,host?:string,send:(status:number,body:any)=>void}} call */
export function answerAppSignIns(settings,{url,method,body,host,send}) {
 // The Apps a profile has on that nobody signed in to (#4621, gtmworks-plugin/apps.py waiting).
 if(url.pathname==='/api/plugins/gtmworks/app-sign-ins/waiting'&&method==='GET') {
  const profile=url.searchParams.get('profile')??'';
  const servers=Object.entries(settings.profiles.get(profile)?.config?.mcp_servers??{});
  send(200,{apps:servers.filter(([name,entry])=>entry?.enabled!==false&&(entry?.auth==='oauth'||entry?.oauth)&&!settings.appTokens.has(`${profile}:${name}`)).map(([name])=>name)}); return true;
 }
 // Whether an App that lists its tools reads from its own service (#5145, gtmworks-plugin/app_reach.py): `appsUnreached` holds
 // the server's own words for one that does not, by the name a test set `appTools` for.
 if(url.pathname==='/api/plugins/gtmworks/app-reach'&&method==='POST') {
  const name=String(body?.app??'');
  if(!settings.profiles.get(url.searchParams.get('profile')??'')?.config?.mcp_servers?.[name]) { send(404,{detail:'the profile has no such App'}); return true; }
  const error=settings.appsUnreached[name.replace(/_probe_[a-f0-9]{8}$/,'_probe')];
  send(200,error?{reaches:false,error}:{reaches:true}); return true;
 }
 if(url.pathname==='/api/plugins/gtmworks/app-sign-ins/start'&&method==='POST') {
  const scoped=String(body?.profile??''), name=String(body?.app??''); const entry=settings.profiles.get(scoped)?.config?.mcp_servers?.[name];
  if(!entry||entry.enabled===false) { send(422,{detail:'the App is not on in the profile'}); return true; }
  beginAppSignIn(settings,{name,scoped,entry,host,apart:true,send}); return true;
 }
 const step=url.pathname.match(/^\/api\/plugins\/gtmworks\/app-sign-ins\/(join|share|leave|prune)$/)?.[1];
 if(!step||method!=='POST') return false;
 if(step==='prune') { pruneSharers(settings); send(200,{ok:true}); return true; }
 const app=body?.app, profiles=body?.profiles;
 if(typeof app!=='string'||!/^[a-z][a-z0-9_-]{0,63}$/.test(app)||!Array.isArray(profiles)||!profiles.length||!profiles.every(name=>/^(co|ag)-[0-9a-f]{32}$/.test(name))) { send(422,{detail:'app'}); return true; }
 if(settings.appSignInFail.has(step)) { send(500,{detail:'Internal Server Error'}); return true; }
 const names=sharers(settings,app); const token=(/** @type {string} */ name)=>`${name}:${app}`;
 if(step==='leave') {
  for(const name of profiles) { names.delete(name); settings.appTokens.delete(token(name)); }
  send(200,{ok:true,profiles}); return true;
 }
 if(!profiles.every(name=>{ const entry=settings.profiles.get(name)?.config?.mcp_servers?.[app]; return entry&&entry.enabled!==false; })) { send(422,{detail:'the App is not on in the profile'}); return true; }
 const having=holding(settings,app);
 if(step==='join') { for(const name of profiles) names.add(name); if(having.length&&![...names].some(name=>having.includes(name))) names.add(having[0]); }
 else if(having.includes(profiles[0])) for(const name of having) names.add(name);
 const shared=step==='join'?having.length>0:having.includes(profiles[0]);
 if(shared) for(const name of names) settings.appTokens.add(token(name));
 send(200,{ok:true,shared,profiles:step==='join'?profiles:[...names]});
 return true;
}
