import type { SlashList, SlashSource } from '@/app/conversation-composer';
import type { RefusedFor } from '@/lib/engine-commands.mjs';

// "/" of a chat's box, the same for a private Conversation (#1490, app/api/conversation-commands) and an Agent's Team chat
// (#4476, app/api/team-chat-commands): each has a route of its own that lists what the person may run there, completes what
// follows a command and runs one, and both answer in one shape. `at` names the chat to its route.
export type SlashAt=Record<string,string>;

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
  try {
   const response=await fetch(`${route}?${new URLSearchParams(at)}`,{cache:'no-store'});
   if(!response.ok) return null;
   const read=await response.json() as {commands:SlashList['commands'],skills:SlashList['skills'],plugins:SlashList['commands']};
   return {commands:[...read.commands,...read.plugins],skills:read.skills};
  } catch { return null; }
 }};
}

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
const commandRefusals:Record<RefusedFor,string>={writer:'commandRefusedWriter',manager:'commandRefusedManager',administrator:'commandRefusedAdministrator',nobody:'commandRefusedNobody',hidden:'commandRefusedHidden',team:'commandRefusedTeam'};
