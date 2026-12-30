import type { BoardCarried } from '@/lib/carried-boards.mjs';
import { beginsTurn, type ConversationMessage } from '@/lib/conversations';
import { sameSentWords } from '@/lib/reference-text.mjs';
import type { NotAnswered } from '@/lib/model-causes';

// The messages this page sent to a Team chat, until the Engine's session holds them (#1027). A Run that fails before its
// model call never stores the message it carried (#4397), so that one stays the page's own, marked as not answered with
// the Run's cause. As a private Conversation's sends are (lib/sending.ts), what the Engine accepted is kept in this tab's
// sessionStorage, for its person alone, and goes once the session holds it: a reload shows the words the Engine dropped.

/** `known`: the messages on the page as it was sent, so an older one in the same words is never taken for it, and it keeps
 * its place after them. `run`: the Run that carries it, and `refs` the
 * lines the Engine kept its files under, once the send is answered. `end`: that Run ended, the message never stored.
 * `asked`: what was sent, for "Try again". `waits`: it was sent while another Turn ran, or after one of this page's whose own had not
 * begun, so the Engine keeps it for a Turn of its own, after the reply in progress. */
export type SentMessage={message:ConversationMessage,known:number[],run?:string,refs?:string[],end?:NotAnswered,asked?:Asked,waits?:true};

/** Whether a message sent now waits: a Turn is drawn at work, or one sent before it is still on its way. */
export const mustWait=(sent:readonly SentMessage[],working:boolean):{waits?:true}=>working||sent.some(one=>!one.end)?{waits:true}:{};
/** This page's messages with the first that waits let through: a Turn ended and the next began, before the session held its message. */
export function letNextIn(sent:SentMessage[]):SentMessage[] {
 const next=sent.findIndex(one=>one.waits&&!one.end);
 return next<0?sent:sent.map((one,at)=>{ if(at!==next) return one; const {waits:_,...rest}=one; void _; return rest; });
}
/** While a Turn is drawn at work, a message that waits is drawn under it, marked so (`behind`), as a private Conversation's is; its reply
 * is stored above it, too. */
export const drawnBehind=(sent:readonly SentMessage[],working:boolean):readonly SentMessage[]=>working&&sent.some(one=>one.waits&&!one.end)
 ?sent.map(one=>one.waits&&!one.end?{...one,message:{...one.message,behind:true as const}}:one):sent;

/** A send as the message box gave it, sent again by "Try again" (#5378): its words in the box's own form, with whom they mention and
 * the message they answer (lib/team-chat-marks.mjs), the page whose button it was, what it carried, and how many files. */
export type Asked={key:string,boxed:string,pressed?:string,carries?:readonly BoardCarried[],files?:number};
// The files of the sends this tab made, which only its memory can hold: after a reload a message with files is not offered again.
// shortcut: the newest `filesMost` sends' are held; upgrade if a tab is seen to hold so many that it matters.
const filesMost=20;
const filesBy=new Map<string,readonly File[]>();
export function holdFiles(key:string,files:readonly File[]) {
 if(!files.length) return;
 filesBy.delete(key); filesBy.set(key,files);
 while(filesBy.size>filesMost) filesBy.delete(filesBy.keys().next().value!);
}
/** The files of a send, none for words alone, or null when this tab holds them no more. */
export const filesOf=({key,files}:Asked):File[]|null=>{ const held=filesBy.get(key)??[]; return held.length===(files??0)?[...held]:null; };

/** A message marked as not answered: with the cause, and whether its reader is who can fix it, or with neither. */
export const notAnswered=(message:ConversationMessage,{cause,limited,resets}:NotAnswered,owner:boolean):ConversationMessage=>({...message,unanswered:cause?{cause,owner,...(resets?{resets}:{})}:limited?{limited,...(resets?{resets}:{})}:true});

// A message's words with its files, each by the name the Engine kept it under (#2084).
export const sentAs=(message:ConversationMessage)=>message.files?.length?`${message.files.map(file=>file.ref??'').join('\n')}\n\n${message.body}`:message.body;
/** This page's own messages the session does not hold yet. One it holds has the same words by the same Member with the same
 * files: the words as the session stores them, not a clock, and only a message this send put there, so a browser a few
 * seconds fast keeps no copy, and an older or another Member's identical words are not taken for it. Each stored message
 * stands for one of them. `held` is told each pair, and whether it is certain: by the names the Engine kept its files under,
 * or, before the send is answered, as the one message on its way that it can be. */
export function notHeld(stored:readonly ConversationMessage[],sent:readonly SentMessage[],held?:(mine:ConversationMessage,one:ConversationMessage,certain:boolean)=>void):readonly SentMessage[] {
 const free=[...stored]; const ids=new Map<number,number>();
 const left=sent.filter(({message:mine,known,refs,end})=>{
  if(end) return true;
  const at=free.findIndex(one=>one.author==='person'&&sameSentWords(sentAs(one),sentAs(mine))&&!known.includes(one.id)&&(!one.author_name||one.author_name===mine.author_name)&&(!refs||(one.files??[]).map(file=>file.ref).join('\n')===refs.join('\n')));
  if(at<0) return true;
  held?.(mine,free[at],!!refs||sent.filter(one=>!one.end&&sameSentWords(sentAs(free[at]),sentAs(one.message))).length===1);
  ids.set(mine.id,free[at].id); free.splice(at,1); return false;
 });
 // One sent after it keeps its place after the stored message, whose id is another.
 return ids.size?left.map(one=>({...one,known:one.known.map(id=>ids.get(id)??id)})):sent;
}

/** The stored messages, each of `own` (this person's, known by what this page sent) by their `name` until the session's read has it:
 * the server keeps who wrote a message once its Run names its delivery, so a read made before that knows no writer (#4455). */
export function namedOwn(stored:ConversationMessage[],own:ReadonlySet<number>,name:string):ConversationMessage[] {
 return stored.some(one=>!one.author_name&&own.has(one.id))?stored.map(one=>!one.author_name&&own.has(one.id)?{...one,author_name:name}:one):stored;
}

/** The stored messages with this page's own among them, in the order sent: one never stored after those it was sent under and
 * the reply to the last of them, so a newer message of another Member's stays below it, and one still on its way last. */
export function withSent(stored:ConversationMessage[],sent:readonly SentMessage[],owner:boolean):ConversationMessage[] {
 if(!sent.length) return stored;
 const messages=[...stored];
 for(const {message,known,end} of sent) {
  if(!end) { messages.push(message); continue; }
  let at=messages.findLastIndex(each=>known.includes(each.id))+1;
  while(at>0&&at<messages.length&&!beginsTurn(messages[at])) at++;
  messages.splice(at,0,notAnswered({...message,kind:undefined},end,owner));
 }
 return messages;
}

/** Where one person's sends to one Team chat are kept in this tab. */
export const sentPlace=(person:string,company:string,agent:string)=>`gw-team-sending:${person}:${company}:${agent}`;
export function readSent(place:string):SentMessage[] {
 try {
  const held=JSON.parse(sessionStorage.getItem(place)??'[]') as SentMessage[];
  return Array.isArray(held)?held.filter(each=>Number.isSafeInteger(each?.message?.id)&&typeof each.message.body==='string'&&typeof each.run==='string'&&Array.isArray(each.known)):[];
 } catch { return []; }
}
export function keepSent(place:string,sent:readonly SentMessage[]) {
 // One still being sent is the message box's to keep (#4176).
 const accepted=sent.filter(each=>each.run);
 try { if(accepted.length) sessionStorage.setItem(place,JSON.stringify(accepted)); else sessionStorage.removeItem(place); } catch { /* The list stays in memory. */ }
}

// The Run of the reader's latest send, once the session holds its message (#4414): the page opened again names it, so a Run that
// ended with no reply is read from the Engine and never guessed open from the message's age. Kept until the reader's next send,
// or until it is read as answered.
const runPlace=(place:string)=>`${place}:run`;
export function readRun(place:string):string|null {
 try { return sessionStorage.getItem(runPlace(place)); } catch { return null; }
}
// What it was sent with is kept beside it, for "Try again" under its stored message (#5378).
const askedPlace=(place:string)=>`${place}:asked`;
export type AskedBy={run:string,asked:Asked};
export function readAsked(place:string):AskedBy|null {
 try {
  const held=JSON.parse(sessionStorage.getItem(askedPlace(place))??'null') as AskedBy|null;
  return typeof held?.run==='string'&&typeof held.asked?.boxed==='string'&&typeof held.asked.key==='string'?held:null;
 } catch { return null; }
}
export function keepRun(place:string,run:string|null,by:AskedBy|null) {
 try {
  if(run) sessionStorage.setItem(runPlace(place),run); else sessionStorage.removeItem(runPlace(place));
  if(run&&by?.run===run) sessionStorage.setItem(askedPlace(place),JSON.stringify(by)); else sessionStorage.removeItem(askedPlace(place));
 } catch { /* The next page guesses, as without it. */ }
}
