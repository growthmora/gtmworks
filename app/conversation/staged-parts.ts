'use client';
// What a person chose, wrote or skipped on the card of a question of several parts (app/question-parts-card.tsx) and has not
// confirmed yet (#5251), by the question's id and in this page's memory only. The card draws it, a look at another chat
// leaves it as it was, and words sent from the message box answer the parts it leaves open (app/conversation/transcript.tsx).
import { useSyncExternalStore } from 'react';
import type { LivePart } from '@/lib/conversation-live.mjs';

// A part's answer on its way: picks (their indexes), words, or skipped.
export type PartGiven={choice:number|number[]}|{text:string}|{skip:true};
export type Stage={picks:number[],words:string,skipped:boolean};
export const emptyStage:Stage={picks:[],words:'',skipped:false};
const none:readonly Stage[]=[];
const kept=new Map<string,readonly Stage[]>(); const listeners=new Set<()=>void>();
const listen=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
const tell=()=>{ for(const listener of listeners) listener(); };

export function stagePart(question:string,at:number,change:(now:Stage)=>Stage) {
 const now=[...kept.get(question)??none]; now[at]=change(now[at]??emptyStage); kept.set(question,now); tell();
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
