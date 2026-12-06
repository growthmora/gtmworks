import { wordsOf } from './pages.mjs';
import { noteSaid } from './public/page/note-words.js';
import { publicHost, pushRequest } from './push.mjs';

// Each notification sent on to the browsers its person allowed to show it (#1377): written in the language they allowed
// it in, encrypted to each browser and sent to its push service (push.mjs). A browser its push service says is gone
// (404, 410) shows nothing more; any other failure is written to the log, and the bell still has the notification. A push
// service's host is sent to only while it resolves to the public internet, and its redirects are not followed (push.mjs).
/** @typedef {import('./store/frame.mjs').Note} Note */
/**
 * @param {{store:Pick<import('./routes/requests.mjs').BoardStore,'noticeAll'|'browsersOf'|'browserGone'>,install:ReturnType<typeof import('./push.mjs').pushKeys>,
 *  send?:(url:string,init:RequestInit)=>Promise<{status:number}>,resolve?:(host:string)=>Promise<Array<{address:string,family:number}>>}} options
 * @returns {()=>void} stops sending
 */
export function pushOut({store,install,send=fetch,resolve}) {
 /** @param {Note} note */
 async function deliver(note) {
  for(const browser of await store.browsersOf(note.company,note.person)) {
   const t=wordsOf(browser.language);
   const {text,path}=noteSaid(note,t);
   // The board's name as its title, what happened as its text, and where a click opens, under the Plan board.
   const message=JSON.stringify({title:note.board.name,body:[...text].slice(0,500).join(''),path,tag:note.card?`card-${note.card.id}`:`board-${note.board.id}`,id:note.id,lang:browser.language});
   try {
    if(!await publicHost(browser.endpoint,resolve)) { console.error('A browser\'s push address is not on the public internet: nothing was sent to it.'); continue; }
    const answer=await send(browser.endpoint,{...pushRequest(browser.endpoint,browser,message,install),redirect:'manual',signal:AbortSignal.timeout(10000)});
    if(answer.status===404||answer.status===410) await store.browserGone(note.company,browser.endpoint);
    else if(answer.status>=300) console.error(`A push service refused a notification: ${answer.status}`);
   } catch(error) { console.error(`Sending a notification to a browser failed: ${/** @type {Error} */(error).message}`); }
  }
 }
 return store.noticeAll(note=>{ void deliver(note).catch(error=>console.error(`Sending a notification failed: ${error.message}`)); });
}
