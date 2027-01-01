// What the Device app keeps in this browser (#5796, device/kept.ts, device/worker.js), told apart by name, for what ends it: the last
// reads, each person's under a name of their own, and the app's files. A page that is not served over https has neither.
const readsPrefix='gtmworks-reads:', filesPrefix='gtmworks-app:';
export const readsOfPerson=(person:string)=>readsPrefix+person;
const drop=async(which:(name:string)=>boolean)=>{ if('caches' in globalThis) await Promise.all((await caches.keys()).filter(which).map(name=>caches.delete(name))); };

/** Forgets what was read, here and in this tab (app/conversation/engine-page.ts): the person signed out, or another (`but`) is signed in. */
export async function forgetReads(but?:string) {
 if(but===undefined) try { for(const key of Object.keys(sessionStorage)) if(key.startsWith('gw-conversation:')) sessionStorage.removeItem(key); } catch { /* the browser keeps nothing */ }
 await drop(name=>name.startsWith(readsPrefix)&&(but===undefined||name!==readsOfPerson(but))).catch(()=>undefined);
}
/** The Device app is turned off on this browser: its files and its worker go with what it read. */
export async function forgetDeviceApp() {
 const worker=navigator.serviceWorker, registration=await worker?.getRegistration('/').catch(()=>undefined);
 if(registration&&new URL(registration.scope).pathname==='/') await registration.unregister();
 await Promise.all([forgetReads(),drop(name=>name.startsWith(filesPrefix)).catch(()=>undefined)]);
}
