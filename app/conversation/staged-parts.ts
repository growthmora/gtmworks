'use client';
// What a person chose, wrote or skipped on the card of a question of several parts (app/question-parts-card.tsx) and has not
// confirmed yet (#5251), by the question's id and in this page's memory only, which goes over the load a page makes of itself
// for a new version (#5814). The card draws it, a look at another chat
// leaves it as it was, and words sent from the message box answer the parts it leaves open (app/conversation/transcript.tsx).
import { useSyncExternalStore } from 'react';
import type { LivePart } from '@/lib/conversation-live.mjs';
import { broughtOver, goesOver, keepsPage, stillHolds, wordsKept } from '@/lib/quiet-moment';

// A part's answer on its way: picks (their indexes), words, or skipped.
export type PartGiven={choice:number|number[]}|{text:string}|{skip:true};
export type Stage={picks:number[],words:string,skipped:boolean};
export const emptyStage:Stage={picks:[],words:'',skipped:false};
const none:readonly Stage[]=[];
const mark='staged:', kept=new Map(broughtOver<readonly Stage[]>(mark)); const listeners=new Set<()=>void>();
const listen=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
const tell=()=>{ for(const listener of listeners) listener(); };

// A card being answered holds the Device app's page as fresh words do.
let staged=-Infinity; keepsPage(()=>kept.size>0&&stillHolds(staged));
goesOver(over=>{ for(const [question,stages] of kept) over[mark+question]=stages; });

export function stagePart(question:string,at:number,change:(now:Stage)=>Stage) {
 const now=[...kept.get(question)??none]; now[at]=change(now[at]??emptyStage); kept.set(question,now); staged=Date.now(); wordsKept(document.activeElement); tell();
}
// Once it is settled, whoever answered it.
export function clearStages(question:string) { if(kept.delete(question)) tell(); }

// What a part's stage sends, or null while it holds nothing.
function givenOf(part:LivePart,stage:Stage=emptyStage):PartGiven|null {
 if(stage.skipped) return {skip:true};
 if(stage.picks.length) return {choice:part.multiple?stage.picks:stage.picks[0]};
 return stage.words.trim()?{text:stage.words}:null;
}
export const partsGiven=(stages:readonly Stage[],parts:readonly LivePart[])=>parts.map((part,at)=>givenOf(part,stages[at]));
export const stagesOf=(question:string)=>kept.get(question)??none;
export const useStages=(question:string)=>useSyncExternalStore(listen,()=>stagesOf(question),()=>none);
