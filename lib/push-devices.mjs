import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { browserKeys, fittedMessage, pushAddress, pushKeys, pushRequest, pushSend } from '../addons/plan-board/push.mjs';
import { isGateKey, uuid } from '../addons/plan-board/contract.mjs';

// The browsers a person allowed to show their notifications (#1377, #4439): a computer or a phone they turned on in
// Settings › Your account. The Plan board's notifications go to them, and an Administrator's alerts
// (lib/company-alert-push.mjs), an Agent's answer (lib/agent-answer-push.mjs) and a mention in a Team chat
// (lib/team-chat-mentions.mjs), so they are gtmworks's own (public.push_subscriptions) and are here with or without the
// Plan board. Their addresses stay under the Plan board's path, /c/<slug>/plan/addon/ (its sw.js and api/push), where the
// browsers turned on before are registered: the gate (lib/plan-board-gate.mjs) lets in a Member or a Guest of the Company
// and hands those two paths here, before it asks whether the Plan board is on, and the Add-on is asked nothing.
//
// The key that signs every message is drawn from the install's gate key (addons/plan-board/push.mjs), which every install
// has, so there is nothing to set up.

/** The install's push key pair, or null when it holds no gate key (the local app without the Plan board). */
export function pushInstall(env=process.env) {
 const key=env.PLAN_BOARD_KEY?.trim();
 return isGateKey(key)?pushKeys(/** @type {string} */(key),env.APP_ORIGIN):null;
}

/** @typedef {{person:string,endpoint:string,p256dh:string,auth:string,made:string}} Browser a browser a person turned on, as the database names it to the server */
/** @typedef {(url:string,message:ReturnType<typeof pushRequest>&{signal:AbortSignal})=>Promise<{status:number}>} Send */
/**
 * One message sent to one browser, at once and to a phone asleep too: `taken`; `refused`, which asking again would not change;
 * or `later`, when its push service was busy or failing. One that is gone is refused, and forgotten. Fails when the service
 * was not reached. @param {any} db the server's own client @param {{company:string,browser:Browser,message:string,install:NonNullable<ReturnType<typeof pushInstall>>,send?:Send}} push
 * @returns {Promise<'taken'|'refused'|'later'>}
 */
export async function pushMessage(db,{company,browser,message,install,send=pushSend}) {
 const {status}=await send(browser.endpoint,{...pushRequest(browser.endpoint,browser,message,install,{urgency:'high'}),signal:AbortSignal.timeout(10000)});
 if(status===429||status>=500) return 'later';
 if(status<300) return 'taken';
 if(status===404||status===410) {
  const {error}=await db.rpc('drop_push_subscription',{c:company,p:browser.person,address:browser.endpoint,browser_key:browser.p256dh});
  if(error) console.error('A browser that is gone was not forgotten:',error.message||'unknown error');
 }
 else console.error(`A push service refused a notification: ${status}`);
 return 'refused';
}

/**
 * One person's message sent once to each browser they turned on: a busy push service is asked once more after `pause` ms, and one
 * that fails holds back no other. Answers how many took it. @param {any} db the server's own client
 * @param {{company:string,person:string,browsers:Browser[],install:NonNullable<ReturnType<typeof pushInstall>>,send?:Send,pause?:number}} to
 * @param {{what:string,title:string,body:string,open:string,tag:string,neutral:string}} said `what`: what is told, as the log names it; `neutral`: what a browser where they are not signed in shows
 */
export async function pushToBrowsers(db,{company,person,browsers,install,send,pause=2000},said) {
 const sent=await Promise.all(browsers.map(async browser=>{
  const message=fittedMessage({title:said.title,body:said.body,open:said.open,tag:said.tag,lang:'en',
   for:person,neutral:said.neutral,endpoint:browser.endpoint,made:browser.made,mark:install.mark(company,person,browser.endpoint,browser.made)});
  const push=()=>pushMessage(db,{company,browser,message,install,...(send?{send}:{})});
  try {
   let answer=await push();
   if(answer==='later') { await new Promise(resolve=>setTimeout(resolve,pause)); answer=await push(); }
   return answer==='taken';
  } catch(failure) { console.error(`${said.what} was not told to a browser:`,/** @type {any} */(failure)?.message||'unknown error'); return false; }
 }));
 return sent.filter(Boolean).length;
}

/** @param {number} status @param {object} body */
const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
/** The largest body a page or the service worker sends: a push address of 2048 characters, its keys, and the one before it. */
const largest=8*1024;

/** The service worker that shows a notification, as every browser of the Company registers it. @param {string} method */
export async function pushWorker(method) {
 const script=await readFile(join(/*turbopackIgnore: true*/ process.cwd(),'addons','plan-board','public','sw.js'),'utf8');
 return new Response(method==='HEAD'?null:script,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}

/**
 * One request about the browsers of the person signed in: the key a browser subscribes with and who they are (GET, which
 * the service worker asks before it shows a push), a browser turned on or renewed (PUT), or forgotten (DELETE).
 *
 * A DELETE names the person's own browser, or, with the person (`person`), when it was given to them (`made`) and the
 * push's mark (`mark`), another person's whose push reached it after they left it (addons/plan-board/public/sw.js, #1799):
 * only a push to that person at that registration carries its mark, so whoever sends it is the browser the push reached,
 * not someone who knows the address alone, and a registration given since stays.
 * @param {Request} request @param {{db:any,company:string,person:string,install:NonNullable<ReturnType<typeof pushInstall>>}} asked `db`: the server's own client
 */
export async function pushDevices(request,{db,company,person,install}) {
 if(request.method==='GET'||request.method==='HEAD') return reply(200,{key:install.publicKey,person});
 if(request.method!=='PUT'&&request.method!=='DELETE') return reply(404,{error:'notFound'});
 /** @type {any} */
 let body=null;
 const raw=await request.text();
 if(raw.length<=largest) try { body=JSON.parse(raw); } catch { /* answered below */ }
 if(!body||typeof body!=='object') return reply(400,{error:'invalid'});
 /** @param {string} name @param {object} values */
 const ask=async(name,values)=>{ const {data,error}=await db.rpc(name,values); if(error) throw error; return data===true; };
 if(request.method==='PUT') {
  const endpoint=pushAddress(body.endpoint);
  if(!endpoint) return reply(400,{error:'pushAddressInvalid'});
  const keys=browserKeys(body.keys?.p256dh,body.keys?.auth);
  if(!keys) return reply(400,{error:'pushKeysInvalid'});
  return reply(200,{subscribed:await ask('keep_push_subscription',{c:company,p:person,address:endpoint,browser_key:keys.p256dh,browser_auth:keys.auth,
   renewing:body.refresh===true,previous:body.previous===undefined?null:pushAddress(body.previous)})});
 }
 if(typeof body.endpoint!=='string') return reply(400,{error:'pushAddressInvalid'});
 if(body.person===undefined) {
  await ask('drop_push_subscription',{c:company,p:person,address:body.endpoint});
  return reply(200,{subscribed:false});
 }
 if(typeof body.person!=='string'||!uuid.test(body.person)) return reply(400,{error:'personInvalid'});
 if(typeof body.made!=='string'||!/^\d{1,18}$/.test(body.made)||!install.marked(company,body.person,body.endpoint,body.made,body.mark)) return reply(403,{error:'pushMarkInvalid'});
 return reply(200,{subscribed:false,forgotten:await ask('drop_push_subscription',{c:company,p:body.person.toLowerCase(),address:body.endpoint,made:body.made})});
}
