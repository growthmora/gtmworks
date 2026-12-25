import 'server-only';
import type { supabase } from './supabase';
import type { searchSessions } from './engine/sessions.mjs';
import { plainLine } from './plain-line.mjs';
import { perGroup } from './command-search.mjs';
import { citesOf } from './cites.mjs';
import { teamFiles } from './team-chat-files';
import { drawn, otherAgents, writerNames, type Shown } from './team-chat';
import { deliveryOf } from './team-chat-message.mjs';

// The words said in Team chats, for the one search box (#5082). The Engine finds them, each with the message it is in
// (`searchSessions`, lib/engine/sessions.mjs), and the message is drawn here as the chat's own page draws it (`drawn`): so a hit
// has the id the page gives it, says who wrote as the page does, and shows no word the page would not. gtmworks keeps none of it.

type Database=Awaited<ReturnType<typeof supabase>>;
type Read=Awaited<ReturnType<typeof searchSessions>>;
/** One message of the Team chat of `agent`: `message` is the number the chat's page draws it under, `who` the name over it, empty
 * for a Member whose name is not known. */
export type TeamChatHit={agent:string,message:number,who:string,at:string,snippet:string};

// How many messages of Team chats the box shows: two whole chats' worth, one from each chat in turn.
const most=perGroup*2;
// How much of a message stands before the word found, few enough that a phone's row still shows the word, and in all.
const before=16, whole=160;

/** The words of `body` round the ones the Engine matched, on one line, where the most of them stand together; null when it says
 * none of them. */
export function saidAround(body:string,matched:string[]):string|null {
 const line=body.replace(/\s+/g,' ').trim();
 const starting=(word:string)=>new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}`,'giu');
 const places=matched.flatMap(word=>[...line.matchAll(starting(word))].map(found=>({word,place:found.index}))).sort((a,b)=>a.place-b.place);
 if(!places.length) return null;
 // The first place with the most different words after it in what is shown: one pass, however often a long message says them.
 let place=places[0].place, most=0, last=0; const held=new Map<string,number>();
 for(const {word,place:from} of places) {
  for(;last<places.length&&places[last].place<from+whole-before;last++) held.set(places[last].word,(held.get(places[last].word)??0)+1);
  if(held.size>most) { most=held.size; place=from; }
  if(held.get(word)===1) held.delete(word); else held.set(word,held.get(word)!-1);
 }
 // Cut between two words where there is a space near enough to cut at.
 const opening=place<=before?0:line.indexOf(' ',place-before)+1; const from=place>before&&(!opening||opening>place)?place:opening;
 const closing=line.lastIndexOf(' ',from+whole); const end=from+whole>=line.length?line.length:closing>place?closing:from+whole;
 return `${from>0?'…':''}${line.slice(from,end)}${end<line.length?'…':''}`.toWellFormed();
}

/** The messages found in the Team chats of the Agents the reader is shown (`shown`, read as them), four of a chat at most, one of
 * each chat in turn. `failed`: a chat of theirs could not be searched; the others' are as they are. `older`: one could not
 * because its Engine runs the plugin of an earlier release, which is no failure (lib/engine/older-plugin.mjs).
 * @param {Database} db */
export async function teamChatHits(db:Database,{company,shown,reads}:{company:string,shown:Shown,reads:ReadonlyMap<string,Read>}):Promise<{items:TeamChatHit[],failed:boolean,older:boolean}> {
 let failed=false, older=false;
 const chats=shown.flatMap(agent=>{
  if(typeof agent.profile!=='string') return [];
  const read=reads.get(agent.profile);
  if(read?.state!=='found') { failed=true; return []; }
  if(!read.said) { older=true; return []; }
  if(read.said==='unread') { failed=true; return []; }
  const seen=new Set<number>();
  const hits=read.said.flatMap(({message,matched})=>{
   // Whose words they are is what the page draws: a line of the Engine's, a Task's news or a summary, is nobody's.
   const said=drawn({messages:[message],context:[message],from:0,newest:false,names:new Map(),agentName:agent.name,agents:otherAgents(shown,agent.agent),waits:new Map(),files:teamFiles(agent.profile!)})
    .find(one=>one.author!=='engine');
   if(!said||seen.has(said.id)) return [];
   const around=saidAround(said.author==='person'?citesOf(said.body).words:plainLine(said.body),matched);
   if(!around) return [];
   seen.add(said.id);
   return [{agent:agent.agent,message:said.id,who:said.author_name??'',at:said.created_at,snippet:around,delivery:said.author==='person'?deliveryOf(message):null}];
  });
  return [hits.slice(0,perGroup)];
 });
 const items=Array.from({length:perGroup},(_,at)=>chats.flatMap(hits=>hits[at]??[])).flat().slice(0,most);
 // The Member's name over each, through the rows gtmworks keeps, asked for the messages shown alone.
 const agents=[...new Set(items.flatMap(hit=>hit.delivery?[hit.agent]:[]))];
 const names=new Map(await Promise.all(agents.map(async agent=>[agent,await writerNames(db,{company,agent,deliveries:items.flatMap(hit=>hit.agent===agent&&hit.delivery?[hit.delivery]:[])})] as const)));
 return {items:items.map(({delivery,...hit})=>({...hit,who:(delivery&&names.get(hit.agent)?.get(delivery))||hit.who})),failed,older};
}
