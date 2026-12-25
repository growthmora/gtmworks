'use client';
// Mentioning a colleague in a Team chat (#5084): the Members its box's "@" list offers, the ones picked, each tied to its place in
// the words, and a mention drawn in a sent message. How a message carries whom it mentions is lib/team-chat-marks.mjs.
import { useRef, useState } from 'react';
import { readOrder } from '@/lib/read-order';
import { useI18n } from '@/lib/i18n-client';
import { isolate, ownDirection } from '@/lib/bidi';
import { holdsWords } from '@/lib/arabic-search.mjs';
import { mentionPieces, type Mentioned } from '@/lib/team-chat-marks.mjs';

/** A Member who may be mentioned here: `name` is what is written after the "@", `shown` tells two of one name apart. */
export type MentionReader={person:string,name:string,shown:string};
export type MentionSource={read:()=>Promise<MentionReader[]|null>};
/** A Member picked from the list: their "@" stands at `at` in the box's words. */
export type Picked={person:string,name:string,at:number};
const most=20;
/** The Members who may read an Agent's Team chat, for its box. */
export const mentionSource=(company:string,agent:string):MentionSource=>({read:async()=>{
 const response=await fetch(`/api/team-chat-readers?company=${company}&agent=${agent}`,{cache:'no-store'});
 return response.ok?(await response.json() as {readers:MentionReader[]}).readers:null;
}});

/** The people still mentioned after an edit made `next` of `was`: one after the edit moves with it, and one whose "@name" the edit
 * touched mentions nobody any more. */
export function followed(people:readonly Picked[],was:string,next:string):readonly Picked[] {
 if(!people.length||was===next) return people;
 let same=0; while(same<was.length&&same<next.length&&was[same]===next[same]) same++;
 let tail=0; while(tail<was.length-same&&tail<next.length-same&&was[was.length-1-tail]===next[next.length-1-tail]) tail++;
 return people.flatMap(one=>{
  const end=one.at+1+one.name.length;
  const at=end<=same?one.at:one.at>=was.length-tail?one.at+next.length-was.length:-1;
  return at>=0?[{...one,at}]:[];
 });
}
/** Those of them the words mention as they stand: a letter written against a name makes another word of it, until it is taken away. */
export function whole(people:readonly Picked[],text:string):readonly Picked[] {
 const stands=({at,name}:Picked)=>!/^[\p{L}\p{N}\p{M}_]/u.test(text.slice(at+1+name.length))&&!/[\p{L}\p{N}\p{M}_]$/u.test(text.slice(0,at));
 return people.every(stands)?people:people.filter(stands);
}
/** Whom the words mention, each with their id, as the box keeps and sends them: in the order of the words, each person once. */
const carried=(people:readonly Picked[]):Mentioned[]=>[...people].sort((a,b)=>a.at-b.at).filter((one,at,all)=>all.findIndex(other=>other.person===one.person)===at).map(({person,name})=>({name,ref:person}));
/** The other way: the places of the Members a kept message mentions, in its words. */
function placed(words:string,mentions:readonly Mentioned[]):Picked[] {
 let at=0;
 return mentionPieces(words,mentions).flatMap(piece=>{
  if(typeof piece==='string') { at+=piece.length; return []; }
  const here=at; at+=piece.name.length+1;
  const person=mentions[piece.at].ref; return person?[{person,name:piece.name,at:here}]:[];
 });
}

/** The Members picked in a Team chat's box whose words are `text`. A box with no `source` offers and mentions none. */
export function useMentions(text:string,source?:MentionSource) {
 const [held,setHeld]=useState<{text:string,people:readonly Picked[]}>({text,people:[]});
 const kept=followed(held.people,held.text,text), people=whole(kept,text);
 // Each change of the words is followed from the one before it, so two edits are never read as one.
 if(held.text!==text) setHeld({text,people:kept});
 const readers=useRef<MentionReader[]>([]); const reading=useRef(false); const [reads]=useState(readOrder);
 return {people,
  /** Every one picked, for the undo. */
  kept,
  carried:()=>carried(people),
  /** Whom a sent or kept message mentions, taken in with its words. */
  take:(words:string,mentions:readonly Mentioned[])=>setHeld({text:words,people:placed(words,mentions)}),
  /** The Member picked: their name stands at `at` in `next`, the box's words now. */
  pick:(next:string,{person,name}:MentionReader,at:number)=>setHeld({text:next,people:[...followed(kept,text,next),{person,name,at}]}),
  /** The people an undo or a redo brings back with the words they went with. */
  back:(words:string,then:readonly Picked[])=>setHeld({text:words,people:then}),
  clear:()=>setHeld({text,people:[]}),
  /** The Members whose name holds `q`. The list is read again each time "@" opens, and `landed` told once it is in. */
  offered(q:string,landed:()=>void) {
   if(source&&!reading.current) {
    reading.current=true;
    reads.ask(()=>source.read(),fresh=>{ readers.current=fresh; if(reading.current) landed(); });
   }
   const full=carried(people).length>=most;
   return readers.current.filter(one=>holdsWords(one.shown,q)&&(!full||people.some(picked=>picked.person===one.person)));
  },
  /** "@" is no longer being written: the next one reads the list again. */
  closed:()=>{ reading.current=false; }};
}

/** A person's own words with each mention in them drawn as one, the reader's own marked. The words keep the direction of the whole,
 * and a name of the other script its own. */
export function MentionedWords({text,mentions}:{text:string,mentions:readonly {name:string,own?:true}[]}) {
 const {t}=useI18n(); const dir=ownDirection(text); let key=0;
 return <>{mentionPieces(text,mentions).map(piece=>typeof piece==='string'
  ?<span key={key++}>{dir==='auto'?piece:isolate(piece,dir==='rtl')}</span>
  :<bdi key={key++} className="mention" data-own={mentions[piece.at].own?'':undefined}>@{piece.name}{mentions[piece.at].own&&<span className="sr-only"> ({t('teamChatMentionYou')})</span>}</bdi>)}</>;
}
