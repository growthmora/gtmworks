import type { BrowserContext } from '@playwright/test';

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

/**
 * The Plan board's service worker, with the calls it makes to show a notification noted as they settle. Chrome writes a
 * notification to its database and then displays it; a read of the registration's notifications that arrives in between
 * makes Chrome treat the notification as obsolete and delete it, so no later read finds it (#1833, and the phone's #2101).
 * Chrome's own promise settles with the display, so a read made after it is safe. Call it before the push is delivered.
 */
export async function watchingShown(context:BrowserContext,scope:string) {
 const ours=(one:{url:()=>string})=>one.url().endsWith(`${scope}/sw.js`);
 // The browser's worker can be active a moment before Playwright is told of it.
 const worker=context.serviceWorkers().find(ours)??await context.waitForEvent('serviceworker',{predicate:ours,timeout:10000})
  .catch(()=>{ throw new Error('The Plan board\'s service worker is not running.'); });
 await worker.evaluate(()=>{
  const shown:{at:number,count:number,error:string|null}=((self as unknown as {shown?:{at:number,count:number,error:string|null}}).shown={at:0,count:0,error:null});
  const real=ServiceWorkerRegistration.prototype.showNotification;
  ServiceWorkerRegistration.prototype.showNotification=function(this:ServiceWorkerRegistration,...args:Parameters<ServiceWorkerRegistration['showNotification']>) {
   return real.apply(this,args).then(made=>{ shown.at=Date.now(); shown.count++; return made; },(error:unknown)=>{ shown.error=String(error); throw error; });
  };
 });
 return () => worker.evaluate(()=>(self as unknown as {shown:{at:number,count:number,error:string|null}}).shown);
}
