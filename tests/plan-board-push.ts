import { expect, type BrowserContext } from '@playwright/test';

// The browser's push as the Plan board's tests use it (#1377, #1397): headless Chromium has no push service, so the page
// gets a stand-in subscription, and a push is handed to the service worker by the browser's debugging protocol. One copy
// for the desktop notifications' spec and the phone's (#2101).

/** The browser's push, as headless Chromium has no push service: a subscription with its own keys, as one gives it. */
export const pushService=()=>{
 const b64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const unb64=(text:string)=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),char=>char.charCodeAt(0)).buffer;
 let held:unknown=null;
 PushManager.prototype.getSubscription=async function() { return held as PushSubscription|null; };
 PushManager.prototype.subscribe=async function(options?:PushSubscriptionOptionsInit) {
  const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const point=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
  const auth=crypto.getRandomValues(new Uint8Array(16));
  const endpoint=`https://push.invalid/send/${b64(crypto.getRandomValues(new Uint8Array(12)))}`;
  held={endpoint,options:{applicationServerKey:unb64(String(options?.applicationServerKey))},toJSON:()=>({endpoint,keys:{p256dh:b64(point),auth:b64(auth)}}),unsubscribe:async()=>{ held=null; return true; }};
  return held as PushSubscription;
 };
};

/** The calls the worker made to show a notification that settled: how many succeeded, and the last rejection. */
type Shown={count:number,error:string|null};

/**
 * The Plan board's service worker, with the calls it makes to show a notification noted as they settle. Chrome writes a
 * notification to its database and then displays it; a read of the registration's notifications that arrives in between
 * makes Chrome treat the notification as obsolete and delete it, so no later read finds it (#1833, and the phone's #2101).
 * Chrome's own promise settles with the display, so a read made after `settled` is safe. Call it before the push is
 * delivered.
 */
export async function watchingShown(context:BrowserContext,scope:string) {
 const ours=(one:{url:()=>string})=>one.url().endsWith(`${scope}/sw.js`);
 // The browser's worker can be active a moment before Playwright is told of it.
 const worker=context.serviceWorkers().find(ours)??await context.waitForEvent('serviceworker',{predicate:ours,timeout:10000});
 await worker.evaluate(()=>{
  const shown:Shown=((self as unknown as {shown?:Shown}).shown={count:0,error:null});
  const real=ServiceWorkerRegistration.prototype.showNotification;
  ServiceWorkerRegistration.prototype.showNotification=function(this:ServiceWorkerRegistration,...args:Parameters<ServiceWorkerRegistration['showNotification']>) {
   return real.apply(this,args).then(made=>{ shown.count++; return made; },(error:unknown)=>{ shown.error=String(error); throw error; });
  };
 });
 const read=()=>worker.evaluate(()=>(self as unknown as {shown:Shown}).shown);
 /** Waits for a notification shown after the `before`th. The worker asks once more when the browser rejects one (sw.js),
  * so a recorded rejection is told only when no call succeeded. */
 const settled=async(before=0)=>{
  try { await expect.poll(async()=>(await read()).count,{timeout:10000}).toBeGreaterThan(before); } catch(wait) {
   const {error}=await read();
   throw new Error(`${(wait as Error).message}${error?` (the service worker could not show the notification: ${error})`:''}`);
  }
 };
 return {read,settled};
}

/**
 * The browser's push as pushService gives it, kept by the browser across its page loads as a push service's is (#2078):
 * the subscription is held in the origin's storage, so a page loaded after another person signs in finds it.
 */
export const keptPushService=()=>{
 const b64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const unb64=(text:string)=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),char=>char.charCodeAt(0)).buffer;
 const place='plan-board-test-push';
 const held=()=>{
  const kept=localStorage.getItem(place);
  if(!kept) return null;
  const {endpoint,p256dh,auth,key}=JSON.parse(kept);
  return {endpoint,options:{applicationServerKey:unb64(key)},toJSON:()=>({endpoint,keys:{p256dh,auth}}),unsubscribe:async()=>{ localStorage.removeItem(place); return true; }} as unknown as PushSubscription;
 };
 PushManager.prototype.getSubscription=async function() { return held(); };
 PushManager.prototype.subscribe=async function(options?:PushSubscriptionOptionsInit) {
  const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const p256dh=b64(new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey)));
  const auth=b64(crypto.getRandomValues(new Uint8Array(16)));
  const endpoint=`https://push.invalid/send/${b64(crypto.getRandomValues(new Uint8Array(12)))}`;
  localStorage.setItem(place,JSON.stringify({endpoint,p256dh,auth,key:String(options?.applicationServerKey)}));
  return held()!;
 };
};
