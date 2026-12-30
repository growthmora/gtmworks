'use client';
// What went with an answer to an Agent's question (#5400), under its words on the card: the cites, the Tasks and nodes, and the files, each
// drawn as a person's message draws it. Where each part of the Conversation lives: docs/conversation-code.md.
import { citesOf } from '@/lib/cites.mjs';
import type { AnswerWith as Went, MessageFile } from '@/lib/conversations';
import { CiteCards } from '@/app/conversation/cites';
import { SentCarried } from '@/app/conversation/sent-carried';
import { SentFiles } from '@/app/conversation/sent-files';

/** The words of an answer as the card draws them, without the cites, which are drawn under them. */
export const answerWords=(said:string)=>citesOf(said).words;
export type DrawWith=(said:string|string[],went?:Went|null)=>React.ReactNode;
export const answerWith=(slug:string,href:(file:MessageFile)=>string):DrawWith=>function drawnWith(said,went) {
 const cites=[said].flat().flatMap(each=>citesOf(each).cites);
 if(!cites.length&&!went?.files?.length&&!went?.carries?.length) return null;
 return <div className="qcard__with"><CiteCards cites={cites}/><SentCarried carries={went?.carries} slug={slug}/>
  <SentFiles message={{id:0,author:'person',author_name:'',body:'',created_at:'',files:went?.files}} slug={slug} href={href}/></div>;
};
