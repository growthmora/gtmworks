// Moving inside a long Conversation (#1480; design-reference-conversation/7-conversations-list.html, "The long
// Conversation"): which of the person's prompts is in view, when it is kept at the top, when the reader is away from the
// end, and how many messages landed below since they went. What the page measures goes in; what it draws comes out.

import { namingWords } from './cites.mjs';

// A prompt is a message the person sent, by the id it is drawn with (`data-prompt` on its turn).
export type Prompt={id:number,body:string,file?:string,at:string};
export type Drawn={id:number,author:string,body:string,created_at:string,kind?:string,files?:{name?:string}[]};

// The rail shows once the Conversation holds four prompts or more; a shorter one has none.
export const railFrom=4;
// "Scroll to bottom" shows once the reader is more than this far from the end.
export const awayFrom=240;
// Within this of the end the reader is at the end: nothing is left under the kept prompt to read.
const atEnd=24;

export function promptsOf(messages:readonly Drawn[]):Prompt[] {
 return messages.filter(message=>message.author==='person').map(message=>({id:message.id,body:namingWords(message.body),file:message.files?.[0]?.name,at:message.created_at}));
}

// A prompt's first line, for the rail's card, the kept line and the phone's sheet: its words, else its first file's name.
export function firstLine(prompt:Pick<Prompt,'body'|'file'>) {
 return prompt.body.split('\n').map(line=>line.trim()).find(Boolean)??prompt.file??'';
}

// Where the reader is, from the transcript's scroll and each prompt's box in the transcript's own coordinates (from its
// scrolled content's top). `head`: how far down the transcript the head covers it.
// - current: the last prompt whose top has passed a line a third of the way down; before the first, the first.
// - kept: the current prompt, while all of it has scrolled up under the head and its answer is still on screen (the
//   reader is not at the very end, where nothing is left to read under it).
// - away: further than `awayFrom` from the end.
export type Place={current:number|null,kept:number|null,away:boolean};
export function placeOf(prompts:readonly {id:number,top:number,bottom:number}[],view:{scrollTop:number,clientHeight:number,scrollHeight:number,head:number}):Place {
 const fromEnd=view.scrollHeight-view.scrollTop-view.clientHeight;
 const line=view.scrollTop+view.clientHeight/3;
 const at=prompts.findLast(prompt=>prompt.top<=line)??prompts[0];
 const current=at?.id??null;
 const kept=at&&at.bottom<view.scrollTop+view.head&&fromEnd>atEnd?at.id:null;
 return {current,kept,away:fromEnd>awayFrom};
}

// The scrollTop the page last asked the transcript for, and the view's height it asked in.
export type Asked={top:number,client:number};
// The place and size of a transcript's scroll: what a scroll event reports, and what the page last saw of it.
export type Seen={scrollTop:number,scrollHeight:number,clientHeight:number};
// Within this of the end a scroll leaves the reader at the end, and in a Team chat within this.
export const nearEnd=80, teamNear=40;

// Whether a scroll event is the person's. `was`: the place and size the page last saw; `now`: the event's. A size change
// moves the place itself: a long answer folds as it is measured, and the browser clamps the place to the end, or to the
// end of the box it had before the box shrank, and its event comes once the page has drawn the new size. A place at one
// of those ends is the size's, not theirs; one below them, or one that moved with no size change, is theirs (#2380).
function theirs(was:Seen|null,now:Seen) {
 if(was===null) return true;
 if(now.scrollTop===was.scrollTop) return false;
 const shrank=now.scrollHeight<was.scrollHeight, resized=now.clientHeight!==was.clientHeight;
 if(!shrank&&!resized) return true;
 const ends=[Math.max(0,now.scrollHeight-now.clientHeight)];
 if(resized) ends.push(Math.max(0,now.scrollHeight-was.clientHeight));
 return !ends.includes(now.scrollTop);
}

// Whether a scroll of the transcript leaves the reader at its end: only the person's own scroll moves them from it. The
// page's own ask is not theirs (#1574), while it is pending: the place it asked for, or the place the browser clamped it
// to as the content folded under it, its event coming after a frame had changed size too (#2325). Once its event is
// consumed, `was` says the same: a place the last seen size explains is the size's, and one below it is theirs (#2380).
// `sticking`: whether the reader was at the end before this scroll; a scroll no one made does not take them from it, and
// still brings back one the content carried to the end.
export function keepsEnd(asked:Asked|null,was:Seen|null,view:Seen,sticking:boolean) {
 if(asked&&(view.scrollTop===asked.top||view.scrollTop===Math.max(0,view.scrollHeight-asked.client))) return true;
 const near=view.scrollHeight-view.scrollTop-view.clientHeight<nearEnd;
 return theirs(was,view)?near:sticking||near;
}

// The messages drawn below since the reader went away from the end (`seen`: what was drawn then), the live reply of a
// running Turn included: those below the first one they had, so older pages read above never count, and a reply drawn
// above the prompts still queued behind it does; none of the person's own (`mine`). `live`: the running Turn's reply they
// had, if any, and the turn drawn just before it (`after`). Once its Turn ends the Conversation draws the stored reply in
// its place, a new turn on the page but the same reply, so it is not counted again. A Run that fails stores none: nothing
// new stands where its live reply was, and the next reply counts.
export function newBelow<Key>(seen:ReadonlySet<Key>,drawn:readonly {key:Key,mine:boolean}[],live?:{key:Key,after?:Key}) {
 const first=drawn.findIndex(each=>seen.has(each.key));
 // Nothing they had is drawn any more: more than a page landed while the tab was away, and the newest page took the
 // place of what was drawn. All of it is new. (Another Conversation starts a rail of its own: the page is keyed by it.)
 const fresh=drawn.slice(first+1).filter(each=>!each.mine&&!seen.has(each.key)).length;
 return Math.max(0,fresh-(live&&storedIn(drawn,seen,live)?1:0));
}

// The live reply has gone and a new turn, not the person's own, is drawn where it stood.
function storedIn<Key>(drawn:readonly {key:Key,mine:boolean}[],seen:ReadonlySet<Key>,live:{key:Key,after?:Key}) {
 if(drawn.some(each=>each.key===live.key)) return false;
 const at=live.after===undefined?0:drawn.findIndex(each=>each.key===live.after)+1;
 const there=at>0||live.after===undefined?drawn[at]:undefined;
 return !!there&&!there.mine&&!seen.has(there.key);
}
