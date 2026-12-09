import { wordsOf } from './pages.mjs';
import { noteSaid } from './public/page/note-words.js';
import { pushRequest, pushSend } from './push.mjs';

// Each notification sent on to the browsers its person allowed to show it (#1377): written in the language they allowed
// it in, encrypted to each browser and sent to its push service (push.mjs). A Company the Plan board is off for is sent
// nothing (#1798). A browser its push service says is gone
// (404, 410) shows nothing more; any other failure is written to the log, and the bell still has the notification. A push
// service is connected to only at an address on the public internet, and its redirects are not followed (pushSend). A
// person who no longer reads the board is sent nothing of it. Each push names its person: the service worker shows what
// it says only while that person is the one signed in to the browser (public/sw.js, #1799).
/** @typedef {import('./store/frame.mjs').Note} Note */
/** The largest message one push record holds: a body of 4096 octets (RFC 8291 §4, rs 4096) less its header and tag. */
const largestMessage=3993;
/**
 * The message as it is sent, within one push record: the text cut first, then the board's name, then without the
 * subscription and its mark (the worker then forgets nothing), so a long push address or name never makes it too large.
 * @param {Record<string,unknown>&{title:string,body:string}} message
 */
export function fittedMessage(message) {
 const size=(/** @type {Record<string,unknown>} */ one)=>Buffer.byteLength(JSON.stringify(one));
 const cut=(/** @type {string} */ text,/** @type {number} */ over)=>{ const chars=[...text]; let length=chars.length; while(length>0&&Buffer.byteLength(chars.slice(0,length).join(''))>Buffer.byteLength(text)-over) length--; return chars.slice(0,length).join(''); };
 let fitted={...message};
 for(const field of /** @type {const} */(['body','title'])) {
  const over=size(fitted)-largestMessage;
  if(over>0) fitted={...fitted,[field]:cut(fitted[field],over)};
 }
 if(size(fitted)>largestMessage) { const {endpoint:_e,made:_m,mark:_k,...kept}=fitted; fitted=kept; }
 return JSON.stringify(fitted);
}
/**
 * @param {{store:Pick<import('./routes/requests.mjs').BoardStore,'noticeAll'|'browsersOf'|'browserGone'|'companyOn'>,install:ReturnType<typeof import('./push.mjs').pushKeys>,
 *  send?:(url:string,message:ReturnType<typeof pushRequest>&{signal:AbortSignal})=>Promise<{status:number}>}} options
 * @returns {()=>void} stops sending
 */
export function pushOut({store,install,send=pushSend}) {
 /** @param {Note} note */
 async function deliver(note) {
  if(!(await store.companyOn(note.company))) return;
  for(const browser of await store.browsersOf(note.company,note.person,note.board.id)) {
   const t=wordsOf(browser.language);
   const {text,path}=noteSaid(note,t);
   // The board's name as its title, what happened as its text, and where a click opens, under the Plan board; with whom
   // it is for, the neutral line the service worker shows anyone else signed in to the browser, and the subscription it
   // was sent to, when it was given to the person and its mark, by which the worker has the Add-on forget it when another
   // person is signed in there (#1799).
   const message=fittedMessage({title:note.board.name,body:[...text].slice(0,500).join(''),path,tag:note.card?`card-${note.card.id}`:`board-${note.board.id}`,id:note.id,lang:browser.language,
    for:note.person,neutral:t('pushNeutral'),endpoint:browser.endpoint,made:browser.made,mark:install.mark(note.company,note.person,browser.endpoint,browser.made)});
   try {
    const answer=await send(browser.endpoint,{...pushRequest(browser.endpoint,browser,message,install),signal:AbortSignal.timeout(10000)});
    if(answer.status===404||answer.status===410) await store.browserGone(note.company,browser);
    else if(answer.status>=300) console.error(`A push service refused a notification: ${answer.status}`);
   } catch(error) { console.error(`Sending a notification to a browser failed: ${/** @type {Error} */(error).message}`); }
  }
 }
 return store.noticeAll(note=>{ void deliver(note).catch(error=>console.error(`Sending a notification failed: ${error.message}`)); });
}
