import { createHash, createHmac, randomBytes } from 'node:crypto';

// The fake Engine's webhooks (#3707, #4203), as the pinned Engine has them: the management routes that make, switch and
// delete one in a profile's own file (hermes_cli/web_routers/ops.py), gtmworks's plugin that copies a profile's to the
// listener's file (gtmworks-plugin/webhooks.py), and the listener itself (gateway/platforms/webhook.py), which knows only
// what the plugin copied. `settings.webhooks` is every profile's file by the route's whole name, `settings.webhookCopies`
// the listener's, and `settings.events` each event that started a Run.
/** @param {any} settings @param {string} profile */
export const settleWebhooks=(settings,profile)=>{
 for(const [key,route] of settings.webhookCopies) if(route.profile===profile) settings.webhookCopies.delete(key);
 const mine=[...settings.webhooks.values()].filter(route=>route.profile===profile);
 for(const route of mine) { if(route.signature==='generic') delete route.signature; settings.webhookCopies.set(route.name,{...route}); }
 return mine.map(({secret,name,profile:of,...route})=>({...route,name:name.slice(of.length+1),secret_set:!!secret}));
};
/** One webhook put in a profile's file and on the listener, as made on the Agent's page. @param {any} settings @param {string} profile @param {string} name @param {Record<string,any>} [route] */
export function giveWebhook(settings,profile,name,route={}) {
 const held={name:`${profile}-${name}`,profile,description:`Webhook: ${name}`,events:[],prompt:'Read it.',deliver:'log',enabled:true,secret:randomBytes(16).toString('hex'),...route};
 settings.webhooks.set(held.name,held); settleWebhooks(settings,profile);
 return held;
}

/** The plugin's webhook tool making one for the Administrator a session is marked for (#5330, webhook_tool.py): the answer the
 * Agent has, which names no secret, and its act. @param {any} settings @param {{profile:string,agent:string,session:string,person:string|null,events:string,name:string,power:string,prompt:string}} asked */
export function makeWebhook(settings,{profile,agent,session,person,events,name,power,prompt}) {
 if(!person) return {success:false,error:'Only an Administrator of this Company can manage an Agent\'s webhooks.'};
 const route=giveWebhook(settings,profile,name,{prompt,power}), copy=randomBytes(16).toString('hex');
 settings.webhookSecrets.set(copy,{profile,name,secret:route.secret,until:Date.now()+3600e3});
 keptAct(settings,{session,person,profile,agent,name,old:'made',value:power});
 return {success:true,made:true,agent,profile,webhook:{name,address:`${events}${name}`,enabled:true,power,prompt,events:[],filters:[],skills:[],routine:null,to_team_chat:false},
  secret_copy:copy,result:'Each result is kept with its run, and no chat gets it.'};
}
const keptAct=(/** @type {any} */ settings,/** @type {Record<string,string>} */ {session,person,profile,agent,name,old,value})=>settings.settingActs.push({seq:settings.settingActs.length+1,id:randomBytes(16).toString('hex'),
 tool:'gtmworks_manage_webhook',session,person,agent_profile:profile,agent_name:agent,setting:name,old,new:value,old_chars:null,new_chars:null,at:Date.now()/1000});

/** A management call for webhooks, answered; false when it is none. @param {any} settings @param {{url:URL,method:string|undefined,body:any,loaded:(name:string)=>boolean,send:(status:number,body:any)=>void}} call */
export function answerWebhooks(settings,{url,method,body,loaded,send}) {
 const profile=url.searchParams.get('profile')||'default';
 const shown=({secret,...route})=>({...route,secret_set:!!secret});
 if(url.pathname==='/api/plugins/gtmworks/webhooks'&&method==='POST') {
  if(!loaded(profile)||!settings.profiles.has(profile)) send(404,{detail:'Not found'});
  else if(settings.webhookReadFails) send(500,{detail:'The webhooks could not be read.'});
  else send(200,{ok:true,webhooks:settleWebhooks(settings,profile)});
  return true;
 }
 if(url.pathname==='/api/plugins/gtmworks/webhook-secrets'&&method==='POST') {
  if(!loaded(profile)) { send(404,{detail:'Not found'}); return true; }
  const held=settings.webhookSecrets.get(body?.copy_id), one=held&&held.until>Date.now()?held:null;
  if(!body?.person) { send(200,{ok:true,waits:!!one}); return true; }
  settings.webhookSecrets.delete(body.copy_id);
  if(one) keptAct(settings,{session:`secret:${body.copy_id}`,person:body.person,profile:one.profile,agent:'',name:one.name,old:'secret_copied',value:''});
  send(200,{ok:true,secret:one?.secret??null,webhook:one?.name??null,profile:one?.profile??null});
  return true;
 }
 if(url.pathname==='/api/webhooks/enable'&&method==='POST') { settings.webhooksOn=true; send(200,{ok:true,platform:'webhook',enabled:true,needs_restart:false}); return true; }
 if(url.pathname==='/api/webhooks'&&method==='GET') { send(200,{enabled:settings.webhooksOn,base_url:'http://localhost:8644',subscriptions:[...settings.webhooks.values()].filter(route=>route.profile===profile).map(shown)}); return true; }
 if(url.pathname==='/api/webhooks'&&method==='POST') {
  const name=String(body?.name??'').trim().toLowerCase().replaceAll(' ','-');
  if(!settings.webhooksOn) send(400,{detail:'Webhook platform is not enabled. Enable it from the Webhooks page first.'});
  else if(!/^[a-z0-9][a-z0-9_-]*$/.test(name)) send(400,{detail:'Invalid name. Use lowercase alphanumeric with hyphens/underscores.'});
  else {
   const route={name,profile,description:body?.description??'',events:body?.events??[],prompt:body?.prompt??'',deliver:body?.deliver??'log',enabled:true,signature:'generic',secret:randomBytes(24).toString('base64url')};
   settings.webhooks.set(name,route);
   send(200,{...shown(route),...(settings.webhookSecretUnsaid?{}:{secret:route.secret})});
  }
  return true;
 }
 const one=/^\/api\/webhooks\/([^/]+?)(\/enabled)?$/.exec(url.pathname);
 if(!one||(one[2]?method!=='PUT':method!=='DELETE')) return false;
 const key=decodeURIComponent(one[1]), route=settings.webhooks.get(key);
 if(route?.profile!==profile) send(404,{detail:`No subscription named '${key}'`});
 else if(one[2]) { route.enabled=body?.enabled!==false; send(200,{ok:true,name:key,enabled:route.enabled}); }
 else { settings.webhooks.delete(key); send(200,{ok:true}); }
 return true;
}

// The signature the pinned Engine checks, in its order (webhook.py _validate_signature).
function signed(headers,body,secret) {
 const hmac=(/** @type {string} */ before,/** @type {'hex'|'base64'} */ as)=>createHmac('sha256',secret).update(before).update(body).digest(as);
 const fresh=(/** @type {string} */ at)=>Math.abs(Date.now()/1000-Number(at))<=300;
 for(const name of ['svix','webhook']) if(headers[`${name}-signature`]) {
  const id=headers[`${name}-id`], at=headers[`${name}-timestamp`];
  return !!id&&fresh(at)&&headers[`${name}-signature`].split(' ').includes(`v1,${hmac(`${id}.${at}.`,'base64')}`);
 }
 if(headers['x-hub-signature-256']) return headers['x-hub-signature-256']===`sha256=${hmac('','hex')}`;
 if(headers['x-webhook-signature-v2']) return fresh(headers['x-webhook-timestamp'])&&headers['x-webhook-signature-v2']===hmac(`${headers['x-webhook-timestamp']}.`,'hex');
 return !!headers['x-webhook-signature']&&headers['x-webhook-signature']===hmac('','hex');
}
// What makes an event the same event again, which is what its signature covers (webhook.py _SIGNED_DELIVERY_IDS): the id
// Svix and Standard Webhooks sign, the time and the body of a V2 signature, and the body alone of GitHub's.
export const eventIdentity=(/** @type {Record<string,string>} */ headers,/** @type {Buffer|string} */ body)=>headers['svix-id']??headers['webhook-id']
 ??`sha256:${createHash('sha256').update(headers['x-hub-signature-256']?'':`${headers['x-webhook-timestamp']}.`).update(body).digest('hex')}`;
/** The webhook listener. @param {any} settings @returns {import('node:http').RequestListener} */
export const webhookListener=settings=>async(request,response)=>{
 const parts=[]; for await(const part of request) parts.push(part);
 const body=Buffer.concat(parts), headers=/** @type {Record<string,string>} */(request.headers);
 settings.webhookRequests.push({method:request.method,path:request.url,headers,body:body.toString()});
 const send=(/** @type {number} */ status,/** @type {any} */ said)=>{ response.writeHead(status,{'content-type':'application/json'}); response.end(JSON.stringify(said)); };
 if(settings.webhookAnswer) return send(...settings.webhookAnswer);
 const [,profile,name]=/^\/p\/([^/]+)\/webhooks\/([^/]+)$/.exec(request.url??'')??[];
 const route=settings.webhookCopies.get(name);
 if(request.method!=='POST'||!settings.profiles.has(profile)||settings.parkedProfiles?.has(profile)) return send(404,{error:'Unknown or unconfigured profile'});
 if(route?.profile!==profile) return send(404,{error:`Unknown route: ${name}`});
 if(!route.enabled) return send(403,{error:`Route disabled: ${name}`});
 if(!signed(headers,body,route.secret)||(route.signature==='generic'&&headers['x-hub-signature-256'])) return send(401,{error:'Invalid signature'});
 const id=eventIdentity(headers,body);
 let said; try { said=JSON.parse(body.toString()); } catch { return send(400,{error:'Cannot parse body'}); }
 const event=headers['x-github-event']||headers['x-gitlab-event']||said.event_type||said.type||'unknown';
 if(route.events.length&&!route.events.includes(event)) return send(200,{status:'ignored',event});
 if(settings.events.some((/** @type {any} */ one)=>one.id===id&&one.route===name)) return send(200,{status:'duplicate',delivery_id:id});
 settings.events.push({profile,route:name,id,event,body:body.toString()});
 // A route with `batch` keeps the event for its Routine's next run and says so in its own word (webhook.py, measured: webhook-power.md W8).
 send(202,{status:route.batch?'queued':'accepted',route:name,event,delivery_id:id,...(route.cron_job&&!route.batch?{cron_job:route.cron_job}:{})});
};
