import { companyEngine, listedBotChat, replyWaiting } from './engine/handle.mjs';
import { switchNote } from './engine-notes.mjs';

// An Agent carries on by itself when another profile's reply to its message lands in its team chat (#1031, ADR 0037
// item 6). The pinned Engine admits the reply into the asking Agent's Bot Chat and runs no turn for it: a Run API
// sender gets no completion wake (docs/engine-probes/bot-mode.md, question 6, `6-woken`). The first choice was to start
// the Run from inside the Engine, by gtmworks's plugin; the Engine gives a plugin no hook at that moment (the reply's
// admission, gateway/session_automation.py admit_process_notice, calls none), so this is the smallest check from the
// worker instead, written down as an exception to ADR 0036 item 3. It goes when the Engine wakes the Agent by itself.
//
// Each pass reads the sessions list of each Agent whose store was written since the last one, which the Engine answers with
// its Bot Chat's last activity; only a chat
// whose activity changed since the last pass is read, its newest messages only. When its newest message is a reply, one
// Run is started there, keyed by that reply, so the same reply replays the same Run and never starts a second one; once
// the Run's turn is stored, the reply is no longer the newest message. The worker keeps nothing but `seen`, in memory.
const page=1000;
const listed=20;
// A chat whose activity changed is read from its newest back, a page at a time, until its latest user turn is in what was
// read: a long asking turn's calls and their results can fill a page after the reply landed. A chat that holds none within
// these pages is asked again on the next pass.
const newest=50;
const pagesAtMost=5;

/** @param {any} db the worker's database @param {{seen?:Map<string,string>}} [options] */
export async function wakeAgentReplies(db,{seen=new Map()}={}) {
 const done={woken:0};
 /** @type {Map<string,any>} */ const engines=new Map();
 for(let from=0;;from+=page) {
  // Every Company's Agents, read by the worker's own client: each is then reached only through its own Company's Engine
  // (companyEngine), so no Company's chat is read with another's.
  const {data:agents,error}=await db.from('hermes_agents').select('company_id,profile').order('id').range(from,from+page-1);
  if(error) throw new Error(error.message);
  for(const {company_id:company} of agents||[]) if(!engines.has(company)) engines.set(company,await companyEngine(company).catch(()=>null));
  // Which of them were written since: asked of all at once, and one read of each Engine (#4510).
  const quiet=new Set((await Promise.all((agents||[]).map(async({company_id:company,profile})=>{
   const key=`${company}:${profile}`; const mark=seen.get(`list ${key}`);
   return mark&&await engines.get(company)?.on(profile)?.sessions.since(mark)==='unchanged'?key:null;
  }))).filter(key=>key!==null));
  for(const {company_id:company,profile} of agents||[]) {
   const on=engines.get(company)?.on(profile);
   if(!on) continue;
   const key=`${company}:${profile}`;
   // An Agent whose store was not written since its last settled pass is not listed again.
   if(quiet.has(key)) continue;
   const list=await on.sessions.newest({limit:listed,mark:seen.get(`list ${key}`)});
   if(list.state==='unchanged') continue;
   // An Engine that does not answer is asked again on the next pass, and nothing else of it on this one.
   if(list.state==='unreachable') { engines.set(company,null); continue; }
   const chat=list.state==='found'?listedBotChat(list.sessions):null;
   const settled=()=>{ if(list.state==='found') seen.set(`list ${key}`,list.mark); };
   if(!chat) { settled(); continue; }
   const mark=`${chat.id}:${chat.at}:${chat.messages}`;
   if(seen.get(key)===mark) { settled(); continue; }
   const read=await latestTurn(on,chat.id);
   if(!read) continue;
   const notice=replyWaiting(read);
   if(notice) {
    // A wake the Engine did not take leaves the chat unseen, so the next pass asks again with the same key.
    const started=await on.botChat.wake({session:chat.id,notice});
    if(typeof started!=='string') continue;
    done.woken++;
   }
   seen.set(key,mark); settled();
  }
  if(!agents||agents.length<page) break;
 }
 return done;
}

/** A chat's newest messages, oldest first, read back until they hold a user turn the page does not hide; null when a read
 * failed or none was found within the pages read. @param {any} on @param {string} session */
async function latestTurn(on,session) {
 /** @type {any[]} */ let messages=[];
 for(let page=0;page<pagesAtMost;page++) {
  const read=await on.botChat.read(session,{offset:page*newest,limit:newest});
  if(read.state!=='found') return null;
  messages=[...read.messages,...messages];
  if(read.messages.some((/** @type {any} */ message)=>message?.role==='user'&&message.display_kind!=='hidden'&&!switchNote(message))||!read.more) return messages;
 }
 return null;
}
