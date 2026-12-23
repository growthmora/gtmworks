import 'server-only';
import type { SessionWords } from './engine.mjs';
import { companyEngine, openTurn, turnActivity } from './engine/handle.mjs';
import { askWords, noWords, wordsHeld, type WordsKept } from './session-word-reads';

// What each Conversation ended with (#4434): whether its Agent asked the person something, and its last words, from
// gtmworks's plugin beside Hermes's own code. Kept in the server's memory only, by Company and profile, on globalThis so the
// pages and the route handlers share it, as the Agents' lists are (lib/conversation-list.ts). When to ask is
// lib/session-word-reads.ts.
const memory=((globalThis as {[key:symbol]:unknown})[Symbol.for('gtmworks.sessionWords')]??=new Map<string,WordsKept>()) as Map<string,WordsKept>;
// A list waits this long for an answer that may say something it does not know yet, then is drawn with what it has.
const wait=500;

type Conversation={id:string,session:string|null,profile:string|null,active:string};
const keyOf=(company:string,profile:string)=>`${company}:${profile}`;
const asked=(chat:Conversation)=>({session:chat.session!,active:chat.active,heardAt:turnActivity(chat.id)});

/** What a Conversation ended with, as last answered; asks the Engine nothing. */
export const heldWords=(company:string,chat:Conversation):SessionWords|null=>chat.session&&chat.profile?wordsHeld(memory.get(keyOf(company,chat.profile)),asked(chat)):null;

/** Asks what these Conversations ended with where that is due, and waits a moment for what is not known of one yet. One with
 * a Turn open is left out: the Turn's own state says how it stands. `listBegan`: when an Agent's session list was last
 * read. An Engine that does not answer changes nothing. */
export async function refreshWords(company:string,chats:Conversation[],listBegan:(company:string,profile:string)=>number):Promise<void> {
 const byProfile=new Map<string,Conversation[]>();
 for(const chat of chats) if(chat.session&&chat.profile&&!openTurn(chat.id)) byProfile.set(chat.profile,[...byProfile.get(chat.profile)??[],chat]);
 if(!byProfile.size) return;
 const engine=await companyEngine(company).catch(()=>null);
 const waits=[...byProfile].flatMap(([profile,listed])=>{
  const key=keyOf(company,profile); const kept=memory.get(key)??noWords(); memory.set(key,kept);
  const on=engine?.on(profile);
  return askWords(kept,listed.map(asked),listBegan(company,profile),on?sessions=>on.sessions.words(sessions):null)&&kept.reading?[kept.reading]:[];
 });
 if(waits.length) await Promise.race([Promise.all(waits),new Promise(done=>setTimeout(done,wait))]);
}
