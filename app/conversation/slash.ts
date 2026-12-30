import { useMemo } from 'react';
import type { SlashList, SlashSource } from '@/app/conversation-composer';
import type { RefusedFor } from '@/lib/engine-commands.mjs';
import { withinLimit } from '@/lib/within-limit';
import type { CommandNote, CommandSaid } from '@/lib/command-notes';
import type { Moved } from '@/lib/chat-choice';

// "/" of a chat's box, the same for a private Conversation (#1490) and an Agent's new chat, whose first message may be a
// command (#4828), both on app/api/conversation-commands; and for an Agent's Team chat (#4476, app/api/team-chat-commands).
// Each route lists what the person may run there, completes what follows a command and runs one, and both answer in one
// shape. `at` names the chat to its route.
export const commandsRoute='/api/conversation-commands';
export type SlashAt=Record<string,string>;

// How long an open list waits before it asks again: after an answer that nothing changed, and after none.
const askAgain=1000; const askAgainFailed=4000;
/** One answer of the route's list: the list, null when it cannot be read, or `same` for an open list that did not change. */
async function readList(route:string,at:SlashAt,signal?:AbortSignal):Promise<SlashList|'same'|null> {
 const response=await fetch(`${route}?${new URLSearchParams(at)}`,{cache:'no-store',signal});
 if(response.status===204) return 'same';
 if(!response.ok) return null;
 const read=await response.json() as {commands:SlashList['commands'],skills:SlashList['skills'],plugins:SlashList['commands'],version?:string};
 return {commands:[...read.commands,...read.plugins],skills:read.skills,version:read.version};
}

/** The list "/" opens and what can follow a command (#1509), as the chat's route filters them for the person. */
export function slashSource(route:string,at:SlashAt):SlashSource {
 return {complete:async typed=>{
  try {
   // In the body, never the address: the words are not sent yet.
   const response=await fetch(route,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({...at,intent:'complete',text:typed})});
   if(!response.ok) return null;
   return await response.json() as {items:{text:string,description:string}[],from:number};
  } catch { return null; }
 },read:async()=>{
  try { const read=await readList(route,at); return read==='same'?null:read; } catch { return null; }
 },changed:async(since,signal)=>{
  // The server holds each request until the list changed, for under a minute. One that gave what it holds to another process
  // answers at once, and one that failed is asked again too, so the next always waits a moment.
  while(!signal.aborted) {
   const read=await withinLimit(signal,within=>readList(route,{...at,since},within)).catch(()=>null);
   if(read&&read!=='same') return read;
   await new Promise(resolve=>setTimeout(resolve,read?askAgain:askAgainFailed));
  }
  return null;
 }};
}

/** The same list for a Conversation, or for a new chat whose Conversation its first message starts (#4828), with its Agent. */
export const useConversationSlash=(company:string,conversation:string,agent:string|null)=>useMemo(()=>slashSource(commandsRoute,{company,conversation,...(agent?{agent}:{})}),[company,conversation,agent]);

/** A typed "/" message run by its chat's route: its answer, or the failure in the catalogue's words; `failure: null` with no
 * answer when none came, so nobody can say whether it ran. */
export async function runSlash<Answer>(route:string,body:SlashAt&{text:string,sendKey:string}):Promise<{failure:string|null,answer:Answer|null}> {
 try {
  const response=await fetch(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!response.ok) return {failure:((await response.json()).error as string)||null,answer:null};
  return {failure:null,answer:await response.json() as Answer};
 } catch { return {failure:null,answer:null}; }
}

/** Whether a message may name a command: gtmworks's own /agent is the box's. */
export const isCommand=(typed:string)=>/^\/\w/.test(typed)&&!/^\/agent(\s|$)/.test(typed);

/** The line inside the box for a command the person may not run, by who may. */
export const refusalKey=(who:RefusedFor)=>commandRefusals[who]??commandRefusals.hidden;
const commandRefusals:Record<RefusedFor,string>={writer:'commandRefusedWriter',manager:'commandRefusedManager',administrator:'commandRefusedAdministrator',nobody:'commandRefusedNobody',hidden:'commandRefusedHidden',team:'commandRefusedTeam',fresh:'commandRefusedFresh',others:'chatChoiceCommandOthers',control:'chatChoiceCommandWords'};

/** What a command answered (lib/conversation-commands.mjs, CommandRun). */
export type CommandAnswer={state:'words'}|{state:'control',name:string}|{state:'refused',name:string,who:RefusedFor}|{state:'output',name:string,output:string,began?:string}|{state:'prefill',name:string,text:string,turns?:number,notice?:string}
 // #1509: a command the Engine runs once the reply ends, and an /undo with nothing to take back.
 |{state:'busy'|'nothing',name:string}
 |{state:'started',name:string,words:string,run?:string,queued?:boolean,row?:number,notice?:string,moved?:Moved}
 // Hermes's own commands of #1502, worded in the reader's language (command-line.tsx).
 |{state:'whoami',name:string,role:string}|{state:'needsWords',name:string}|{state:'background',name:string,conversation:string}|{state:'side',name:string,asked:string,answer:string|null}
 |({state:'agents',name:string}&Omit<Extract<CommandSaid,{kind:'agents'}>,'kind'>);
function saidOf(answer:CommandAnswer):CommandSaid|null {
 switch(answer.state) {
 case 'whoami': return {kind:'whoami',role:answer.role};
 case 'needsWords': return {kind:'needsWords'};
 case 'background': return {kind:'background',conversation:answer.conversation};
 case 'side': return {kind:'side',asked:answer.asked,answer:answer.answer};
 case 'agents': return {kind:'agents',agents:answer.agents,processes:answer.processes};
 case 'busy': return {kind:'busy'};
 case 'nothing': return {kind:'nothing'};
 default: return null;
 }
}
/** The line the thread says for a command that answered words, null for an answer that is no line of its own. */
export function noteOf(answer:CommandAnswer):Omit<CommandNote,'key'|'after'>|null {
 if(answer.state==='output') return {name:answer.name,output:answer.output};
 const said=saidOf(answer);
 return said&&'name' in answer?{name:answer.name,output:'',said}:null;
}
