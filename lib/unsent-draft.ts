import type { BoardCarried } from './carried-boards.mjs';
import { keepsPage } from './quiet-moment';

// A person's unsent message, kept in their own browser for each place they write in (#1478; spec #1460 A7, A8, A9): a
// Conversation by its id, a Team chat by its Company and Agent, a new chat by the page it is written on (#4239). Nothing of it reaches a table or another device (ADR
// 0033); Hermes Desktop keeps its drafts locally the same way.
//  - The words and the names of the attachments sit in local storage, one entry for the whole browser, so a second tab
//    reads them too.
//  - The attachments themselves sit in the browser's database, one row for each place. A browser may clear it or refuse
//    a large file; a name whose file is not there is one the box says could not be restored.
// The entry names the person it is for. Another person signing in on the same browser profile finds the entry not theirs,
// and it is emptied, files and all, before anything is read: they see none of it. Only that read, when a box opens for the
// person signed in, empties it: a write from a box still open for the person before them leaves theirs as it is
// (CodeRabbit on #1575).
// Every read and write is tried and let go: with storage blocked, nothing is kept and nothing breaks.

// `key` is the send key the words go with: a message refused and kept is sent again unchanged under the key it was first
// sent with, so a Run the Engine did start is the one replayed (Codex on #1575).
// `after` holds words typed after an early Enter whose message was refused: they wait aside, as in the open box, and come
// into the box once that message is sent (Codex on #1575).
// `links` are the links attached to the message (#1494): words, so they always come back. `chats` are the Conversations it
// links (#1505), each by its id and the title the list showed: they always come back too, and the server checks each again.
// `from` is the text a Card's title or description, or a Company knowledge page, opened on (#1746): a save is made over
// it, so one changed meanwhile is refused as changed (#1743, #1359) exactly as it was before the reload.
// `sent`: the page closed while the message was on its way (#4176), so it may have gone: it comes back with its key, and the
// box says so rather than calling it unsent.
// `carries` (#5173): the Tasks and nodes put into the message, and the board beside the chat of one refused under its `key`, which
// is a new message with another; the server checks each again.
export type KeptDraft={text:string,files:string[],key?:string,sent?:true,after?:string,links?:string[],chats?:{id:string,title:string}[],carries?:BoardCarried[],from?:string};
type Entry={person:string,drafts:Record<string,KeptDraft>};

const entryKey='gtmworks:unsent';
const database='gtmworks-unsent'; const shelf='files';

// The person the page was drawn for, once it has claimed the browser's drafts for them as it loaded (pageDrafts). Drafts
// that are another's after that are of someone who signed in since, in another tab: this page, left open, reads none of
// them and empties none.
let pagePerson:string|null=null;
/** The page as a whole is this person's (app/sidebar-live.tsx): the browser's drafts are theirs from its first drawing. */
export function pageDrafts(person:string) { pagePerson=null; readEntry(person); pagePerson=person; }
function readEntry(person:string):Entry {
 let entry:Entry|null=null;
 try {
  const raw=localStorage.getItem(entryKey);
  const parsed=raw?JSON.parse(raw) as Entry:null;
  if(parsed&&typeof parsed.person==='string'&&parsed.drafts&&typeof parsed.drafts==='object') entry=parsed;
 } catch { return {person,drafts:{}}; }
 if(entry&&entry.person!==person&&pagePerson===person) return {person,drafts:{}};
 if(entry?.person===person) return entry;
 // Someone else's, or nothing: theirs goes before this person writes a word, and the entry names this person from now
 // on, drafts or none, so a late write from a box of the person before them finds it is not theirs (Codex on #1575).
 if(entry) forget();
 const claimed={person,drafts:{}};
 writeEntry(claimed);
 return claimed;
}
function writeEntry(entry:Entry) {
 try { localStorage.setItem(entryKey,JSON.stringify(entry)); return true; } catch { return false; /* not kept */ }
}
function forget() {
 try { localStorage.removeItem(entryKey); } catch { /* blocked */ }
 opened=null;
 try { indexedDB.deleteDatabase(database); } catch { /* blocked */ }
}

// Whether the browser's drafts are this person's, or nobody's yet; read without emptying another person's.
export function draftOwnedBy(person:string):boolean {
 try {
  const raw=localStorage.getItem(entryKey);
  const owner=raw?(JSON.parse(raw) as Partial<Entry>).person:undefined;
  return !owner||owner===person;
 } catch { return false; }
}
// A box opening for the person signed in: the browser's drafts are theirs from now on, whether or not it brings any
// back (words typed before the code arrived win over a kept draft, and are still theirs to keep; Codex on #1575).
export function claimDrafts(person:string) { readEntry(person); }
export function readDraft(person:string,place:string):KeptDraft|null {
 const kept=readEntry(person).drafts[place];
 if(!kept||typeof kept.text!=='string'||!Array.isArray(kept.files)) return null;
 const links=Array.isArray(kept.links)?kept.links.filter(link=>typeof link==='string'):[];
 const chats=Array.isArray(kept.chats)?kept.chats.filter(chat=>typeof chat?.id==='string'&&typeof chat.title==='string').map(chat=>({id:chat.id,title:chat.title})):[];
 const carries=Array.isArray(kept.carries)?kept.carries.filter(one=>typeof one?.board?.id==='string'&&typeof one.board.name==='string'):[];
 // An empty page that changed what it opened on is a draft too: the person cleared it (#1746).
 if(!kept.text&&!kept.files.length&&!links.length&&!chats.length&&!carries.length&&!(typeof kept.from==='string'&&kept.from!==kept.text)) return null;
 const files=kept.files.filter(name=>typeof name==='string');
 return {text:kept.text,files,...(typeof kept.key==='string'&&kept.key?{key:kept.key}:{}),...(typeof kept.after==='string'&&kept.after?{after:kept.after}:{}),...(links.length?{links}:{}),...(chats.length?{chats}:{}),...(carries.length?{carries}:{}),...(typeof kept.from==='string'?{from:kept.from}:{}),...(kept.sent===true?{sent:true as const}:{})};
}
// The words, the attachments' names and their send key, its links and its linked Conversations; a box that says what it
// opened on keeps nothing, and one with no box of its own to say it (a comment, an answer) keeps only what it holds.
// `from` is the text a title, a description or a knowledge page opened on (#1746), so a save over a change made meanwhile
// is refused as changed still after a reload (#1743, #1359); an empty one is a change too, a page cleared.
export function keepDraft(person:string,place:string,text:string,files:string[],key?:string,after?:string,links:string[]=[],chats:{id:string,title:string}[]=[],from?:string,carries:readonly BoardCarried[]=[]):boolean {
 if(!draftOwnedBy(person)) return false;
 const entry=readEntry(person);
 const changed=typeof from==='string'&&from!==text;
 if(text||files.length||links.length||chats.length||carries.length||changed) entry.drafts[place]={text,files,...(key?{key}:{}),...(after?{after}:{}),...(links.length?{links}:{}),...(chats.length?{chats:chats.map(chat=>({id:chat.id,title:chat.title}))}:{}),...(carries.length?{carries:[...carries]}:{}),...(typeof from==='string'?{from}:{})}; else delete entry.drafts[place];
 return writeEntry(entry);
}

// A message still on its way as its page closes (#4176): kept whole, with the key it went under, so the box can offer it
// again. Its files are on the shelf already, where they stay until the send is answered.
export function keepSending(person:string,place:string,draft:Omit<KeptDraft,'sent'|'from'>) {
 keepDraft(person,place,draft.text,draft.files,draft.key,draft.after,draft.links,draft.chats,undefined,draft.carries);
 const entry=readEntry(person); const kept=entry.drafts[place];
 if(!draftOwnedBy(person)||!kept) return;
 entry.drafts[place]={...kept,sent:true}; writeEntry(entry);
}

let opened:Promise<IDBDatabase>|null=null;
function open():Promise<IDBDatabase> {
 opened??=new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open(database,1);
  request.onupgradeneeded=()=>{ request.result.createObjectStore(shelf); };
  request.onsuccess=()=>{ const db=request.result; db.onversionchange=()=>{ db.close(); opened=null; }; resolve(db); };
  request.onerror=()=>reject(request.error);
  request.onblocked=()=>reject(new Error('blocked'));
 });
 opened.catch(()=>{ opened=null; });
 return opened;
}
type Shelved={person:string,files:File[]};
async function onShelf<T>(mode:IDBTransactionMode,act:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
 const db=await open();
 return await new Promise<T>((resolve,reject)=>{
  const step=db.transaction(shelf,mode); const request=act(step.objectStore(shelf));
  step.oncomplete=()=>resolve(request.result); step.onerror=()=>reject(step.error); step.onabort=()=>reject(step.error);
 });
}
// The places whose attachments are not on the shelf, on their way there or refused by the browser, each with its last write: a load
// would lose them, and only that write says they are there.
const unshelved=new Map<string,object>(); keepsPage(()=>unshelved.size>0);
// The attachments themselves. Writing none takes the row away.
export async function keepDraftFiles(person:string,place:string,files:readonly File[]):Promise<void> {
 if(!draftOwnedBy(person)) return;
 const mine={}; if(files.length) unshelved.set(place,mine); else unshelved.delete(place);
 try {
  if(files.length) await onShelf('readwrite',store=>store.put({person,files:[...files]} satisfies Shelved,place));
  else await onShelf('readwrite',store=>store.delete(place));
  if(unshelved.get(place)===mine) unshelved.delete(place);
 } catch { /* the names stay, and say these could not be restored */ }
}
// The attachments kept for this place and this person; none when the browser holds none.
export async function readDraftFiles(person:string,place:string):Promise<File[]> {
 try {
  const kept=await onShelf('readonly',store=>store.get(place) as IDBRequest<Shelved|undefined>);
  return kept?.person===person&&Array.isArray(kept.files)?kept.files.filter(file=>file instanceof File):[];
 } catch { return []; }
}

// The Conversation a new chat's first message goes to (#4239): the one it was first sent to under this key, also after a reload, so a
// message whose answer was lost never starts a second Conversation. One is kept, the last one sent.
const firstSend='gtmworks:first-send';
export function firstSentTo(key:string,agent:string,conversation:string):string {
 try {
  const held=JSON.parse(localStorage.getItem(firstSend)??'null') as {key?:string,agent?:string,conversation?:string}|null;
  if(held?.key===key&&held.agent===agent&&typeof held.conversation==='string') return held.conversation;
  localStorage.setItem(firstSend,JSON.stringify({key,agent,conversation}));
 } catch { /* not kept */ }
 return conversation;
}
