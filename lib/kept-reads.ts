// What the Device app keeps in this browser (#5796, device/kept.ts, device/worker.js), told apart by name, for what ends it: the last
// reads, each person's under a name of their own, and the app's files. A page that is not served over https has neither.
const readsPrefix='gtmworks-reads:', filesPrefix='gtmworks-app:';
export const readsOfPerson=(person:string)=>readsPrefix+person;
const drop=async(which:(name:string)=>boolean)=>{ if('caches' in globalThis) await Promise.all((await caches.keys()).filter(which).map(name=>caches.delete(name))); };

// The same word to this browser's other tabs, each of which holds reads in its own memory and storage.
const word='gtmworks-reads';
const forgetTab=()=>{ try { for(const key of Object.keys(sessionStorage)) if(key.startsWith('gw-conversation:')) sessionStorage.removeItem(key); } catch { /* the browser keeps nothing */ } };
/** `then` is called as another tab forgets what was read, this tab's storage forgotten too. Answers how to end it. */
export function onForgotten(then:()=>void):()=>void {
 if(!('BroadcastChannel' in globalThis)) return ()=>{};
 const channel=new BroadcastChannel(word); channel.onmessage=()=>{ forgetTab(); then(); }; return ()=>channel.close();
}

// The last time what was read was forgotten in this browser, by a mark of its own: a read asked for before it is not kept after it, whichever tab forgot.
const forgotten='gtmworks-reads-forgotten';
let here='';
/** The mark as it is now, to be asked again once a read has come: the browser's and this tab's own, which changes also where storage takes none. */
export const lastForgotten=()=>{ let stored:string|null=null; try { stored=localStorage.getItem(forgotten); } catch { /* the browser keeps nothing */ } return `${stored}|${here}`; };
function markForgotten() { here=crypto.randomUUID(); try { localStorage.setItem(forgotten,here); } catch { /* the browser keeps nothing: this tab's own */ } }

/** Forgets what was read, here and in this tab (app/conversation/engine-page.ts): the person signed out, or another (`but`) is signed in. */
export async function forgetReads(but?:string) {
 // Before they go: a read kept between the two would stay.
 if(!but) markForgotten();
 if(but===undefined) { forgetTab(); if('BroadcastChannel' in globalThis) { const channel=new BroadcastChannel(word); channel.postMessage(null); channel.close(); } }
 await drop(name=>name.startsWith(readsPrefix)&&(but===undefined||name!==readsOfPerson(but))).catch(()=>undefined);
}
/** The Device app is turned off on this browser: its files and its worker go with what it read. */
export async function forgetDeviceApp() {
 const worker=navigator.serviceWorker, registration=await worker?.getRegistration('/').catch(()=>undefined);
 if(registration&&new URL(registration.scope).pathname==='/') await registration.unregister();
 await Promise.all([forgetReads(),drop(name=>name.startsWith(filesPrefix)).catch(()=>undefined)]);
}
