/** The one entry of local storage that holds the queue (queue-store.ts). Apart from it, for the small part of every page that only asks whether there is any. */
export const entryKey='gtmworks:queued';
/** `then` is called as another tab of this browser changes the queue. Answers how to end it. */
export function queuedElsewhere(then:()=>void):()=>void {
 const heard=(event:StorageEvent)=>{ if(event.key===entryKey||event.key===null) then(); };
 window.addEventListener('storage',heard); return ()=>window.removeEventListener('storage',heard);
}
