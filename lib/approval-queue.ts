import { cache } from 'react';
import type { supabase } from './supabase';
// One item of "Waiting on you" (ADR 0013): anything addressed to this person by kind.
// A learning suggestion (#25, kind rule_suggestion: title the rule, body the Agent's name, asked_by who told it) also
// carries the whole rule and the Agent's face. A Member's request for an Agent (#17, kind agent_request: title its name,
// body its job, asked_by the Member) also carries its apps and the message that asked, or null when those could not be
// read, so the Owner never answers a request seen in part.
type RuleSuggestion={rule:string,agent:{id:string,name:string}|null};
type AgentRequest={apps:string[],asked_with:string};
// A proposed change to an Agent's settings (#19, kind agent_change: title the Agent it would change, body what, asked_by
// the Agent that proposed it) also carries the setting, the value after the change, the reason and both Agents' faces,
// or null when those could not be read, so the Owner never approves a change seen in part.
// `approved_value`: an approval whose Engine write was never confirmed, which approving again finishes with that value (#484).
type ChangeProposal={setting:string|null,value:unknown,approved_value?:unknown,reason:string,agent:{id:string,connection_id:string,name:string},by:{id:string,connection_id:string,name:string}};
// A request to open an Agent hidden from a Member (#167, kind agent_access: title the Agent, body its job, asked_by the
// Member) also carries the Agent's face.
export type WaitingItem={kind:string,id:number,title:string,body:string,asked_by:string,card_id:number|null,conversation_id:string|null,created_at:string,suggestion?:RuleSuggestion,request?:AgentRequest|null,change?:ChangeProposal|null,agent?:{id:string,name:string}|null};
// "Waiting on you" is one list (#16), read once per request from waiting_list(company) as the signed-in person, newest
// first. The Cards that wait are the Engine's board's, worked out from the board read in the browser (spec #831, #841,
// useWaitingCards in app/board-read.ts). The old board is switched off (#846): its approvals and the mentions in its
// Cards' notes are no part of the list, and a chat's question, hand or permission request is a row of its own. A
// Conversation's question, handed step and request to act were cards of its Runs on the old record, which no Run
// answers since #883: they wait on nobody, so they are no part of it either. Channels are switched off (#923, spec
// #921): an item a Channel left on an install that used them (a mention, a question, a handed step, a permission
// request) still comes back from waiting_list, which changes with the Channel tables, and is no part of the list or
// its count.
// The role is no part of the read's key: the database reads it from the session, so a page may start the read before it
// knows the role (the chat does) and its parts find the same read.
const oldBoard=new Set(['approval','mention']);
const oldConversationCards=new Set(['question','hand','permission']);
const channelKinds=new Set(['channel_mention','channel_question','channel_hand','channel_permission']);
const switchedOff=(item:WaitingItem)=>oldBoard.has(item.kind)||channelKinds.has(item.kind)||oldConversationCards.has(item.kind)&&!!item.conversation_id;
export const approvalQueue=(db:Awaited<ReturnType<typeof supabase>>,company:string,person:string,role?:string)=>{ void role; return queue(db,company,person); };
const queue=cache(async(db:Awaited<ReturnType<typeof supabase>>,company:string,person:string)=>{
 void person; // the database reads it from the session
 const listResult=await db.rpc('waiting_list',{c:company});
 const listed=((listResult.data || []) as WaitingItem[]).filter(item=>!switchedOff(item));
 const ruleIds=listed.filter(item=>item.kind==='rule_suggestion').map(item=>item.id);
 const requestIds=listed.filter(item=>item.kind==='agent_request').map(item=>item.id);
 const changeIds=listed.filter(item=>item.kind==='agent_change').map(item=>item.id);
 const accessIds=listed.filter(item=>item.kind==='agent_access').map(item=>item.id);
 const [ruleResult,requestResult,changeResult,accessResult]=await Promise.all([
  ruleIds.length?db.from('waiting_items').select('id,agent_rules(body,hermes_agents(id,name))').in('id',ruleIds):{data:[],error:null},
  requestIds.length?db.from('lead_agent_requests').select('id,apps,asked_with').eq('company_id',company).in('id',requestIds):{data:[],error:null},
  changeIds.length?db.from('agent_change_proposals').select('id,setting,value,approved_value,reason,agent:hermes_agents!agent_id(id,connection_id,name),by:hermes_agents!proposed_by(id,connection_id,name)').eq('company_id',company).in('id',changeIds):{data:[],error:null},
  accessIds.length?db.from('agent_access_requests').select('id,agent:hermes_agents!agent_id(id,name)').eq('company_id',company).in('id',accessIds):{data:[],error:null},
 ]);
 type RuleRow={id:number,agent_rules:{body:string,hermes_agents:{id:string,name:string}|null}|null};
 const rules=new Map(((ruleResult.data || []) as unknown as RuleRow[]).map(row=>[row.id,row.agent_rules]));
 const requests=new Map(((requestResult.data || []) as (AgentRequest&{id:number})[]).map(({id,...request})=>[id,request]));
 type ChangeRow={id:number,setting:string|null,value:unknown,approved_value?:unknown,reason:string,agent:ChangeProposal['agent']|null,by:ChangeProposal['by']|null};
 const accessFaces=new Map(((accessResult.data || []) as unknown as {id:number,agent:{id:string,name:string}|null}[]).map(row=>[row.id,row.agent]));
 const changes=new Map(((changeResult.data || []) as unknown as ChangeRow[]).flatMap(({id,agent,by,...change})=>agent&&by?[[id,{...change,agent,by}] as const]:[]));
 const items=listed.map(item=>{
  if(item.kind==='agent_request') return {...item,request:requests.get(item.id)??null};
  if(item.kind==='agent_change') return {...item,change:changes.get(item.id)??null};
  if(item.kind==='agent_access') return {...item,agent:accessFaces.get(item.id)??null};
  const rule=item.kind==='rule_suggestion'&&rules.get(item.id);
  return rule?{...item,suggestion:{rule:rule.body,agent:rule.hermes_agents}}:item;
 });
 return {items,rows:items.length,available:!listResult.error&&!ruleResult.error&&!requestResult.error&&!changeResult.error&&!accessResult.error};
});
