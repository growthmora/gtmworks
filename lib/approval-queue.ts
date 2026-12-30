import { cache } from 'react';
import type { supabase } from './supabase';
import { askerName, type Question } from './agent-questions/words.mjs';
import { companyPageReads } from './company-page-reads';
// One item of "Waiting on you" (ADR 0013): anything addressed to this person by kind.
export type WaitingItem={kind:string,id:number,title:string,body:string,asked_by:string,card_id:number|null,conversation_id:string|null,created_at:string,agent?:{id:string,name:string}|null};
// One item the person acted on (#3997): the same row once its resolved_at is set, read from existing records.
// `question` (#5559): one an Agent left, which ended, answered or not.
export type DoneItem=WaitingItem&{resolved_at:string,question?:Question};
// "Waiting on you" is one list (#16), read once per request from waiting_list(company) as the signed-in person, newest
// first. The Cards that wait are the Engine's board's, worked out from the board read in the browser (spec #831, #841,
// useWaitingCards in app/board-read.ts). The old board is switched off (#846): its approvals and the mentions in its
// Cards' notes are no part of the list or of the function behind it. A chat's question, handed step and request to act
// were cards gtmworks stored, and the tables that held them are off (#1059): an item of one of those kinds waits on
// nobody, also one left from before, and is no part of the list or its count; waiting_list leaves it out too (#1093). The
// Engine's own question and permission request draw in the Run's live turn, never here. Channels are switched off (#923,
// spec #921): an item a Channel left on an install that used them (a mention, a question, a handed step, a permission
// request) is no part of the list or its count, and the function behind the list reads no Channel table for it (#1093).
// Every kind a Channel wrote starts with "channel_". The rule record is gone (#929): a learning suggestion (kind
// rule_suggestion) waits on nobody, also one left from before, and is no part of the list or its count. The three request
// queues are gone (#930): a Member's request for an Agent (agent_request), a request to open an Agent hidden from them
// (agent_access) and a change an Agent proposed to its settings (agent_change) wait on nobody, also one left from before,
// and are no part of the list or its count. A Manager or a Contributor tells an Administrator instead.
// The role is no part of the read's key: the database reads it from the session, so a page may start the read before it
// knows the role (the chat does) and its parts find the same read.
const oldBoard=new Set(['approval','mention']);
const storedCardKinds=new Set(['question','hand','permission']);
const ruleRecordKinds=new Set(['rule_suggestion']);
const requestKinds=new Set(['agent_request','agent_access','agent_change']);
const switchedOff=(item:WaitingItem)=>oldBoard.has(item.kind)||storedCardKinds.has(item.kind)||ruleRecordKinds.has(item.kind)||requestKinds.has(item.kind)||item.kind.startsWith('channel_');
export const approvalQueue=(db:Awaited<ReturnType<typeof supabase>>,company:string,person:string,role?:string)=>{ void role; return queue(db,company,person); };
const queue=cache(async(db:Awaited<ReturnType<typeof supabase>>,company:string,person:string)=>{
 void person; // the database reads it from the session
 // The list comes with the Company's page reads when a page asked them (lib/company-page-reads, #3672).
 const given=await companyPageReads(db,company);
 const listResult=given?{data:given.waiting,error:null}:await db.rpc('waiting_list',{c:company});
 const items=((listResult.data || []) as WaitingItem[]).filter(item=>!switchedOff(item));
 return {items,waiting:items.length,available:!listResult.error};
});
// The questions Agents, and the person's own Outside assistants (#5561, ADR 0106), left that wait on this person (#5559, ADR 0103), each whole, newest first: the Inbox draws them as cards, and the
// list above holds a row for each, which the counts and Home read.
export async function questionsWaiting(db:Awaited<ReturnType<typeof supabase>>,company:string):Promise<{questions:Question[],available:boolean}> {
 const {data,error}=await db.rpc('agent_questions_waiting',{c:company});
 return error||!Array.isArray(data)?{questions:[],available:false}:{questions:(data as {card:Question}[]).map(row=>row.card),available:true};
}
// The most ended questions the database lists (public.agent_questions_done): Done then has at least that many (`more`).
const questionsKept=200;
const questionDone=(question:Question):DoneItem=>({kind:'agent_question',id:question.id,title:question.question,body:'',asked_by:askerName(question),card_id:null,conversation_id:question.conversation??null,
 created_at:question.asked_at,resolved_at:question.ended_at??question.asked_at,question});
const newestEnded=(items:DoneItem[],questions:Question[])=>questions.length?[...items,...questions.map(questionDone)].sort((a,b)=>Date.parse(b.resolved_at)-Date.parse(a.resolved_at)):items;
// The items this person decided (#3997), newest decision first: the person's own waiting_items rows with resolved_at set,
// filtered by the same rules as Waiting on you so a removed feature's row never comes back. Reads only existing records.
export const doneQueue=(db:Awaited<ReturnType<typeof supabase>>,company:string,person:string)=>done(db,company,person);
const done=cache(async(db:Awaited<ReturnType<typeof supabase>>,company:string,person:string)=>{
 type Row=DoneItem&{agent_rule_id?:string|null,channel_message_id?:number|null,note_id?:number|null};
 const listed=(data:Row[],questions:Question[])=>({items:newestEnded(data.filter(row=>!row.agent_rule_id&&!row.channel_message_id&&!row.note_id&&!switchedOff(row))
  .map(row=>({kind:row.kind,id:row.id,title:row.title,body:row.body,asked_by:row.asked_by,card_id:row.card_id,conversation_id:row.conversation_id,created_at:row.created_at,resolved_at:row.resolved_at})),questions),more:questions.length>=questionsKept,available:true});
 // The list comes with the Company's page reads when a page asked them (lib/company-page-reads, #3672).
 const given=await companyPageReads(db,company);
 if(given) return listed((given.done??[]) as Row[],(given.questions_done??[]) as Question[]);
 try {
  const [{data,error},questions]=await Promise.all([db.from('waiting_items')
   .select('kind,id,title,body,asked_by,card_id,conversation_id,created_at,resolved_at,agent_rule_id,channel_message_id,note_id')
   .eq('company_id',company).eq('person_id',person).not('resolved_at','is',null)
   .order('resolved_at',{ascending:false}).order('id',{ascending:false}),db.rpc('agent_questions_done',{c:company})]);
  if(error||!Array.isArray(data)||questions.error) return {items:[] as DoneItem[],more:false,available:false};
  return listed(data as Row[],(questions.data??[]) as Question[]);
 } catch { return {items:[] as DoneItem[],more:false,available:false}; }
});
