'use client';
import { offeredApp, type AppAuth } from '@/lib/app-catalogue.mjs';
import { pollHeader } from '@/lib/person-use.mjs';
import en from '@/lib/messages/apps.en.json';
import { askedAgain, lostAsk } from './sign-in-followed';
import { toast } from './toast';
// The Owner's sign-in to an app for one Agent, as Settings, Apps runs it (#30): the vendor's window opens at the press
// (before the answer, so the browser lets it open) and is pointed at the vendor's page once gtmworks has it, never
// knowing this page; the sign-in is then followed through /api/company-apps until it connects, fails or is stopped,
// and a stopped one is cancelled. Its window is closed while it is still blank; once it shows the vendor, a browser lets no
// page close it (its opener is cut), so a person who stops the sign-in is told it is theirs to close (#4791). The route
// checks the Owner again for every step, and the connect is logged there once. Used by an Agent's connect card (#203) and
// its details' Connect (#204).
//
// An app that needs a value gtmworks cannot ask for here (a token, or a field the Engine's catalogue declares) answers
// `needs: 'details'`: the Connect apps sheet opens at that app's own page, where the Owner types it. An app with no
// sign-in answers with its state alone and is connected at the press. Neither has a vendor's page, so no window is opened
// for them (#4517): the catalogue's `auth` says so, or for a server a person added (under a
// preset's name too) the caller's, from the Company's list.
//
// `shared`: another Agent has the App on (app/company-apps-read.ts `onForAnother`), so its sign-in is given to this one (#4449)
// and the server is asked before any window (#4487), as Settings, Apps does. Only if the vendor no longer takes that sign-in
// does a window open after the answer; a browser that blocks that late one is told so, and the next press opens it first.
// `why`: the App's server's own reason, its secrets taken out by the route.
export type SignInOutcome={state:'connected'}|{state:'manual'}|{error:'connectBlocked'|'connectFailed'|typeof refusals[keyof typeof refusals],why?:string};
// A vendor that would not start the sign-in is named with what it did, as the App's own page names it: "Try again" of one
// that registers nobody is never true. Each line takes the App's name.
const refusals={appsRegistrationUnsupported:'connectUnregistered',appsVendorApproves:'connectUnapproved',appsVendorSilent:'connectSilent',appsSignInRefused:'connectRefused'} as const;
// What the person typed for the App where it was asked for (app/conversation/app-box.tsx): sent once with the press, kept nowhere.
export type Typed={token?:string,fields?:Record<string,string>,keys?:{name:string,value:string}[]};

// Each request, its answer's body included, ends within its own deadline (cut to the time the caller has left) or
// when the caller stops, already stopped included, so the caller is always settled; the request is then aborted.
const askFor=30*1000;
type Answer={ok:boolean,lost:boolean,body:Record<string,unknown>};
async function ask(body:Record<string,unknown>,signal?:AbortSignal,within=askFor):Promise<Answer> {
 const ended=new AbortController(); const end=()=>ended.abort();
 const timer=setTimeout(end,Math.min(askFor,within)); signal?.addEventListener('abort',end,{once:true});
 const failed:Answer={ok:false,lost:lostAsk(),body:{}};
 const given=new Promise<Answer>(resolve=>ended.signal.addEventListener('abort',()=>resolve(failed),{once:true}));
 if(signal?.aborted) end();
 const asked=(async()=>{ try {
  const response=await fetch('/api/company-apps',{method:'POST',headers:{'Content-Type':'application/json',...(Reflect.get(body,'action')==='poll'?{[pollHeader]:'1'}:{})},body:JSON.stringify(body),signal:ended.signal});
  return {ok:response.ok,lost:lostAsk(response.status),body:await response.json().catch(()=>({})) as Record<string,unknown>};
 } catch { return failed; } })();
 try { return await Promise.race([asked,given]); } finally { clearTimeout(timer); signal?.removeEventListener('abort',end); end(); }
}
// A sign-in the Engine keeps for fifteen minutes is followed at most that long.
const pollEvery=2000, pollFor=15*60*1000;

// The sign-ins whose late window this browser blocked, until one opens.
const windowFirst=new Set<string>();

export async function signInToApp({company,agent,app,name=offeredApp(app)?.name??app,shared=false,auth,clientReady=false,typed,signal,openApp}:{company:string,agent:string,app:string,name?:string,shared?:boolean,auth?:AppAuth,clientReady?:boolean,typed?:Typed,signal?:AbortSignal,openApp?:(app:string)=>void}):Promise<SignInOutcome> {
 // A vendor that refuses dynamic registration signs in only with the install's own client (#914), which only the server
 // knows is there: its own page says whether it can connect, so no window opens here that could close by itself. A caller
 // that read the App from the Company's list knows it too (`clientReady`).
 const entry=offeredApp(app);
 if(entry?.oauthClient&&!clientReady) { if(!openApp) return {error:'connectFailed'}; openApp(app); return {state:'manual'}; }
 const key=`${company}:${agent}:${app}`; const kind=auth??entry?.auth;
 const askFirst=(shared||(kind!==undefined&&kind!=='oauth'))&&!windowFirst.has(key);
 let opened=askFirst?null:window.open('about:blank','_blank');
 if(!askFirst&&!opened) return {error:'connectBlocked'};
 // Every outcome but connected cancels the sign-in, in case one was made, and closes its window if it is still blank, once.
 let stopped=false, atVendor=false;
 const stop=()=>{ if(stopped) return; stopped=true; void fetch('/api/company-apps',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent,app,action:'cancel'})}).catch(()=>{}); if(!atVendor) opened?.close(); };
 const onAbort=()=>{ if(atVendor&&!stopped) toast(en.signInCancelled.replace('{0}',()=>name),{icon:'x'}); stop(); };
 signal?.addEventListener('abort',onAbort,{once:true});
 try {
  const started=await ask({company,agent,app,action:'connect',...typed},signal);
  if(signal?.aborted) { stop(); return {error:'connectFailed'}; }
  // A token or a declared field is typed in the app's own page, not guessed here.
  if(started.ok&&started.body.needs==='details') { opened?.close(); openApp?.(app); return {state:'manual'}; }
  // A token or no-sign-in app is turned on at the press, and so is one another Agent is signed in to (#4449): its answer is
  // the state, and no vendor page follows. One the
  // Engine cannot reach (attention) did not connect, so it says so.
  if(started.ok&&started.body.status==='connected') { opened?.close(); windowFirst.delete(key); return {state:'connected'}; }
  if(started.ok&&started.body.status==='attention') { opened?.close(); return {error:'connectFailed',...(typeof started.body.reason==='string'?{why:started.body.reason}:{})}; }
  if(!started.ok||typeof started.body.url!=='string') { stop(); return {error:refusals[started.body.error as keyof typeof refusals]??'connectFailed'}; }
  // Its last page does not open and its address is pasted (#4621), on the App's own page: the sign-in starts again there.
  if(started.body.paste===true) { stop(); if(!openApp) return {error:'connectFailed'}; openApp(app); return {state:'manual'}; }
  opened??=window.open('about:blank','_blank');
  if(!opened) { windowFirst.add(key); stop(); return {error:'connectBlocked'}; }
  windowFirst.delete(key);
  opened.opener=null; opened.location.href=started.body.url; atVendor=true;
  // The last wait and poll are cut to the time left, so the caller settles at fifteen minutes, not after.
  const again=askedAgain();
  for(const until=Date.now()+pollFor;Date.now()<until;) {
   await new Promise(resolve=>setTimeout(resolve,Math.min(pollEvery,until-Date.now())));
   if(signal?.aborted||Date.now()>=until) break;
   const polled=await ask({company,agent,app,action:'poll'},signal,until-Date.now());
   if(signal?.aborted) break;
   if(polled.ok&&polled.body.status==='connected') return {state:'connected'};
   if(!again(polled.lost)&&!(polled.ok&&polled.body.status==='waiting')) break;
  }
  stop(); return {error:'connectFailed'};
 } finally { signal?.removeEventListener('abort',onAbort); }
}
