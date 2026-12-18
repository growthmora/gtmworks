import { cache } from 'react';
import type { supabase } from './supabase';
import { companyPageReads } from './company-page-reads';
// One item of "Waiting on you" (ADR 0013): anything addressed to this person by kind.
export type WaitingItem={kind:string,id:number,title:string,body:string,asked_by:string,card_id:number|null,conversation_id:string|null,created_at:string,agent?:{id:string,name:string}|null};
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
