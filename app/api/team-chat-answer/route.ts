import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { answerTeamChat, teamChatChoices, type TeamChatGiven } from '@/lib/team-chat';
import { isUuid } from '@/lib/uuid.mjs';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import type { PermissionChoice } from '@/lib/engine.mjs';

// A Member answers the question or the Permission request an Agent's Team chat Turn waits on (#2083, ADR 0041 items 6 and 7).
// The page names a chat, the prompt by the Engine's id, and the answer (a question's one part as its card sends it: a pick, picks
// or words) or the choice; nothing else: the Turn's generation, the words of a pick and the Engine's method are the server's
// (lib/team-chat.ts answerTeamChat). Only a Member who may write is let in, a Viewer's POST included in the refusal. The first
// answer settles the prompt; a later one is told it was taken (409), with who answered when the server knows.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refuse=(error:string,status:number,more:object={})=>reply({error,...more},status);
// The words a person may type into a question's card (app/question-parts-card.tsx).
const typedMost=20000;
// The choices a Team chat offers (never Always allow, lib/team-chat.ts); any other is refused before the Engine is asked.
const choices=new Set<PermissionChoice>(teamChatChoices);

/** A question's part as the card sends it (app/question-parts-card.tsx PartGiven), or null for anything else. */
function givenOf(part:unknown):TeamChatGiven|null {
 if(!part||typeof part!=='object'||Array.isArray(part)) return null;
 const {choice,text,skip}=part as Record<string,unknown>;
 // "Not now" on the box that connects an App (#4561).
 if(skip===true) return {skip:true};
 if(typeof text==='string') return text.trim()&&text.length<=typedMost?{text}:null;
 if(Number.isSafeInteger(choice)&&(choice as number)>=0) return {choice:choice as number};
 if(Array.isArray(choice)&&choice.length>0&&choice.length<=20&&choice.every(index=>Number.isSafeInteger(index)&&index>=0)) return {choice:choice as number[]};
 return null;
}

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('signedOut',401);
  // A page of another site cannot answer for a Member (as every write route here).
  if(crossSiteWrite(request.headers)) return refuse('teamChatNotAllowed',403);
  let body: unknown; try { body=await request.json(); } catch { return refuse('teamChatAnswerFailed',400); }
  if(!body||typeof body!=='object'||Array.isArray(body)) return refuse('teamChatAnswerFailed',400);
  const {company,agent,prompt,parts,choice}=body as Record<string,unknown>;
  if(!isUuid(company)||!isUuid(agent)||typeof prompt!=='string'||!/^[A-Za-z0-9_@-]{1,120}$/.test(prompt)) return refuse('teamChatAnswerFailed',400);
  // One of the two: a question's answer, as its one part, or a Permission request's choice.
  const given=Array.isArray(parts)&&parts.length===1?givenOf(parts[0]):null;
  const chosen=typeof choice==='string'&&choices.has(choice as PermissionChoice)?choice as PermissionChoice:null;
  if((parts===undefined)===(choice===undefined)||parts!==undefined&&!given||choice!==undefined&&!chosen) return refuse('teamChatAnswerFailed',400);
  // Signed out, refused and could not be checked are three answers (#4225): a Role that could not be read refuses nobody.
  const allowed=await routePermission(db,'app/api/team-chat-answer/route.ts','POST',company,user.id);
  if(allowed==='failed') return refuse('teamChatAnswerFailed',503);
  if(allowed!=='allowed') return refuse('teamChatNotAllowed',403);
  const answered=await answerTeamChat(db,{company,agent,person:user.id,prompt,...(given?{given}:{}),...(chosen?{choice:chosen}:{})});
  switch(answered.state) {
  // A question's answer as the private Conversation's route answers a card of parts, and a choice as its decided request.
  case 'answered': return answered.choice!==undefined
   ?reply({state:'decided',choice:answered.choice,at:new Date().toISOString(),first:true,...(answered.name?{by:answered.name}:{})})
   :reply({answer:[answered.answer??null],...(answered.name?{by:answered.name}:{})});
  case 'taken': return refuse('teamChatAnswerTaken',409,answered.name?{by:answered.name}:{});
  case 'gone': return refuse(chosen?'permissionClosed':'questionClosed',409);
  // The place read here and the watch's own latest read overlap without agreeing: the answer is declined, kept in the card
  // for a press once the live route's next check settles the chat (#3156).
  case 'declined': return refuse('teamChatUnsettled',409);
  case 'notFound': return refuse('teamChatNotFound',404);
  case 'buildNotAllowed': return refuse('buildNotAllowed',403);
  case 'notAllowed': return refuse('teamChatNotAllowed',403);
  case 'invalid': return refuse('teamChatAnswerFailed',400);
  default: return refuse('teamChatAnswerFailed',answered.state==='unreachable'?503:502);
  }
 } catch { return refuse('teamChatAnswerFailed',500); }
}
