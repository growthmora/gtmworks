import 'server-only';
import { cache } from 'react';
import type { supabase } from './supabase';
import type { SessionListed } from './engine.mjs';
import { companyPageReads } from './company-page-reads';
import { companyEngine, listedBotChat, openTurn, seenAgents as seenAgentsRead, turnActivity, turnWaits } from './engine/handle.mjs';
import { conversationTitle } from './conversation-title.mjs';
import { conversationAt, settleSnooze } from './sidebar.mjs';
import { referenceWords } from './reference-text.mjs';
import { askList, youngFor } from './session-list-reads';
import { refreshWords } from './session-words';
import type { ConversationStatus } from './conversation-filter.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;
// The Agents the reader sees, with their profiles, read once per server render (#3672): the sidebar's recent chats and its
// Team chat marks both ask it (personConversations, teamChatTimes), and they shared nothing before. A route handler reads it each call.
// The Agents the reader is shown, and their Conversations' rows below, come with the Company's page reads when a page
// asked them (lib/company-page-reads, #3672), and are read on their own otherwise.
const seenAgents=cache(async(db:Database,company:string)=>(await companyPageReads(db,company))?.seen??seenAgentsRead(db,company));
type Translate=(key:string,...values:unknown[])=>string;
type Row={id:string,agent_id:string|null,agent_name:string,hermes_session_id:string|null,person_id:string,created_at:string,last_message_at:string|null,pinned_at:string|null,read_at:string|null,snoozed_until:string|null,snoozed_at:string|null};

// One of the person's Conversations as the sidebar and All conversations list it (#881): its row joined with its
// session in the Engine's list. The title is the session's title, else its preview (the opening words of its first
// message), else the Agent's name for a Conversation whose session the Engine has not made yet; `line` is the preview
// under a title. `at` is the session's last activity, or the time a snooze brought it back; `moved` changes whenever
// something is written in it, its last activity with its count of messages, so a clock set back hides nothing; `archived` its own archived mark. `pinned` and `unread` are the
// person's own, from their row (#1479): an archived Conversation is neither. `session` and `profile` stay on the server:
// they name where a rename or an archive is written.
// `created` is when the Conversation was started, its row's; `tokens` what its session has used, as the Engine counts it
// on its own list (#1495; null when it has not been read or counts none). gtmworks stores neither figure. `status` is
// whether its Agent works on it now (a Turn open on the Engine's socket, #1485), waits on its person (that Turn asks a
// question or a Permission request), or neither.
export type PersonConversation={id:string,owner:string,agent:string,agentName:string,title:string,line:string,at:string,moved:string,created:string,tokens:number|null,
 status:ConversationStatus,settling:boolean,archived:boolean,pinned:boolean,unread:boolean,session:string|null,profile:string|null,snoozedUntil?:string};

// The last good read of each Agent's sessions, by Company and profile, in the server's memory only: moving between pages
// draws the lists from it and never waits on the Engine (ADR 0030). A read is fresh for 15 seconds; after that the next
// list is drawn from it while it is read again, and an Engine that does not answer leaves it as it was. Only the
// sessions some person's own rows name are kept, never the rest of the profile's list (but for `early`), and a person is given only the
// sessions their own rows name (the database reads them as that person). Kept on globalThis so the pages and the route
// handlers, which Next bundles apart, share one memory.
// `gone`: the Engine no longer knows the profile (its Agent deleted there). `noted`: what was written here since a read
// began, laid over that read when it lands so it never brings back an older title or mark.
// `wanted`: each session asked for, by its place in the list's count (`count`) when it was first asked; `beganOrder`: the
// place of the read held now, so a session it was never asked for is not taken for gone; `triedOrder`: the place of the
// last read tried. Asks and reads are ordered by that count, never by times taken in two places (#3453). `began`: when
// the read held now began, against which what was `noted` here is laid over it.
// `missing`: sessions the Engine answered not found for on their own read; the paged list's absence alone proves nothing,
// since a session that moved between pages while it was read is missing from it.
// `chat`: the profile's team chat, its Bot Chat (#1028), as the pages read held it: the sidebar marks it from its last
// activity. Null when the pages read did not hold it.
// `early`: the first good read's whole list, held until a later read finds something written: the process makes that read
// as it starts (readCompanyLists), before any person's rows have named a session.
// `mark`: the Agent's store as the last read found it, which the next read names; `deep`: one asked for was older than the
// newest 100.
type Kept={early:Map<string,SessionListed>|null,mark:string,deep:boolean,chat:SessionListed|null,at:number,began:number,tried:number,count:number,beganOrder:number,triedOrder:number,sessions:Map<string,SessionListed>,complete:boolean,gone:boolean,missing:Set<string>,confirmed:Set<string>,wanted:Map<string,number>,reading:Promise<void>|null,noted:Map<string,{at:number,change:Partial<SessionListed>}>};
const memory=((globalThis as {[key:symbol]:unknown})[Symbol.for('gtmworks.sessionLists')]??=new Map<string,Kept>()) as Map<string,Kept>;
// A list waits for a first read of an Agent this long, and for a read that may hold a Conversation just started (one
// its last read does not hold) this long, then draws what it has: the read goes on and the next list has it.
const firstWait=1500, newWait=500;
// An Agent's list is read its 100 newest sessions first, and its 1,000 newest when one asked for is older than those; from
// then on the 1,000 at once (`deep`). shortcut: a session older than its 1,000 newest is drawn from its row, by its Agent's
// name. Upgrade if a profile keeps more sessions than that.
const firstSessions=100, mostSessions=1000;
// shortcut: a read confirms at most 50 unseen sessions on their own; the rest are drawn from their rows until a later read.
const confirmAtMost=50;

const keyOf=(company:string,profile:string)=>`${company}:${profile}`;
type Profile=NonNullable<Awaited<ReturnType<typeof companyEngine>>> extends {on:(profile:string)=>infer P}?NonNullable<P>:never;

async function readList(kept:Kept,on:Profile,order:number) {
 const began=Date.now();
 // Nothing written to the Agent's store since the last read, and nothing asked for that it did not settle: it stands as it
 // is. One still to be confirmed on its own, or a change noted here, is read again whatever the store says.
 const settled=!kept.noted.size&&[...kept.wanted].every(([id,asked])=>asked<=kept.beganOrder&&(kept.sessions.has(id)||kept.missing.has(id)||!kept.complete));
 let read=await on.sessions.newest({limit:kept.deep?mostSessions:firstSessions,...(settled&&kept.mark?{mark:kept.mark}:{})});
 if(read.state==='unchanged') { Object.assign(kept,{at:Date.now(),began,beganOrder:order}); return; }
 let deep=kept.deep;
 if(read.state==='found'&&!deep&&read.sessions.length<read.total) {
  const held=new Set(read.sessions.map((session:SessionListed)=>session.id));
  if([...kept.wanted.keys()].some(id=>!held.has(id))) { deep=true; read=await on.sessions.newest({limit:mostSessions}); }
 }
 // A profile the Engine does not know holds no session: its Agent was deleted there.
 const gone=read.state==='missing';
 if(!gone&&read.state!=='found') return;
 const listed:SessionListed[]=read.state==='found'?read.sessions:[];
 const sessions=new Map(listed.filter(session=>kept.wanted.has(session.id)).map(session=>[session.id,session]));
 const complete=gone||read.state==='found'&&(listed.length>=read.total||listed.length<(deep?mostSessions:firstSessions));
 const chat=listedBotChat(listed); const mark=read.state==='found'?read.mark:'';
 // Each session asked for that a whole read did not show is asked for on its own, a few at a time; only a session the
 // Engine answers not found for is missing. One it still holds is drawn from its row until a read shows it.
 // A session confirmed missing stays missing (the Engine does not bring one back), and one confirmed held is not asked
 // again this round, so each read asks the next batch; once every unseen session has been asked, a new round begins.
 const missing=new Set<string>(); let confirmed=kept.confirmed;
 if(complete&&!gone) {
  const unseen=[...kept.wanted.keys()].filter(id=>!sessions.has(id));
  for(const id of unseen) if(kept.missing.has(id)) missing.add(id);
  let next=unseen.filter(id=>!missing.has(id)&&!confirmed.has(id));
  if(!next.length) { confirmed=new Set(); next=unseen.filter(id=>!missing.has(id)); }
  const answers=await Promise.all(next.slice(0,confirmAtMost).map(async id=>[id,await on.sessions.held(id).catch(()=>'unreachable')] as const));
  for(const [id,answer] of answers) if(answer==='missing') missing.add(id); else if(answer==='found') confirmed.add(id);
 }
 for(const [id,{at,change}] of kept.noted) { if(at<began) kept.noted.delete(id); else { const held=sessions.get(id); if(held) Object.assign(held,change); } }
 const early=kept.at?null:new Map(listed.map(session=>[session.id,session]));
 Object.assign(kept,{at:Date.now(),began,beganOrder:order,early,sessions,complete,gone,missing,confirmed,chat,mark,deep});
}

// The sessions of one Agent's profile that `wanted` names, from the last good read, read again when it is stale or does
// not hold a session asked for; null when there has never been a good read (its rows are then drawn from themselves).
// `young`: the sessions of Conversations whose rows were made in the last `youngFor` (lib/session-list-reads.ts).
async function profileSessions(company:string,profile:string,on:Profile|null,wanted:string[],now:number,young:ReadonlySet<string>=new Set()):Promise<Kept|null> {
 const key=keyOf(company,profile);
 let kept=memory.get(key);
 if(!kept) { kept={early:null,chat:null,at:0,began:0,tried:0,count:0,beganOrder:0,triedOrder:0,sessions:new Map(),complete:false,gone:false,missing:new Set(),confirmed:new Set(),wanted:new Map(),reading:null,noted:new Map(),mark:'',deep:false}; memory.set(key,kept); }
 const good=kept.at>0;
 // One the first read listed before anyone asked for it is held already, and is no reason to read again.
 for(const id of kept.early?wanted:[]) if(!kept.wanted.has(id)&&kept.early!.has(id)) { kept.wanted.set(id,kept.beganOrder); kept.sessions.set(id,kept.early!.get(id)!); }
 // Read again when it is stale, asked for a session for the first time, or holds a session started lately without its
 // first words (lib/session-list-reads.ts, #2731).
 const {begin,wait}=askList(kept,wanted,young,now,!!on);
 if(begin!==null&&on) {
  const reading=readList(kept,on,begin).catch(()=>{}).finally(()=>{ kept.reading=null; });
  kept.reading=reading;
 }
 if(kept.reading&&wait) await Promise.race([kept.reading,new Promise(done=>setTimeout(done,good?newWait:firstWait))]);
 return kept.at>0?kept:null;
}

// The lists' memory is this process's own, so the first page after an update or a restart was drawn only once every Agent's
// sessions and the last words of its Conversations had been read, two calls an Agent (#4510). The process reads them itself
// as it starts (lib/lists-at-start.ts), from what the Engine lists: whose Conversation a session is stays with the
// person's own rows, which this never reads. A few Agents at a time, as nobody waits for it; a page asked meanwhile shares
// the reads that are out.
const startLanes=4;
/** @returns false when the Engine or the database did not answer for some of it. */
export async function readCompanyLists(db:Database,company:string):Promise<boolean> {
 const [{data,error},engine]=await Promise.all([db.from('hermes_agents').select('profile').eq('company_id',company),companyEngine(company)]);
 if(error||!engine) return false;
 const profiles=(data as {profile:string|null}[]).flatMap(row=>row.profile??[]);
 let whole=true;
 await Promise.all(Array.from({length:startLanes},async()=>{
  for(let profile=profiles.shift();profile;profile=profiles.shift()) {
   // One a page has read by now is held already.
   if(memory.get(keyOf(company,profile))?.at) continue;
   await profileSessions(company,profile,engine.on(profile),[],Date.now());
   const kept=memory.get(keyOf(company,profile))!;
   await kept.reading;
   if(!kept.at) { whole=false; continue; }
   const listed=[...kept.early?.values()??[]].flatMap(({id,at,archived,messages})=>archived||!at?[]:[{id:'',session:id,profile:profile!,moved:`${new Date(at).toISOString()} ${messages}`}]);
   await refreshWords(company,listed,listBegan);
  }
 }));
 return whole;
}

/** When the last good read of an Agent's list began (ms), 0 before any: what a Turn wrote before then is in the store
 * (lib/session-words.ts). */
export const listBegan=(company:string,profile:string)=>memory.get(keyOf(company,profile))?.began??0;

/** A session renamed or archived here is drawn so at once (#881), without waiting for the next read. */
export function noteSession(company:string,profile:string,session:string,change:Partial<Pick<SessionListed,'title'|'archived'|'at'>>) {
 const kept=memory.get(keyOf(company,profile)); if(!kept) return;
 const held=kept.sessions.get(session)??kept.early?.get(session);
 if(held) Object.assign(held,change);
 kept.noted.set(session,{at:Date.now(),change:{...kept.noted.get(session)?.change,...change}});
}

/** A session of the Company's as the last good read holds it, or null when it holds none: a Conversation's own page
 * draws its title and archived mark from it, never waiting on the Engine (ADR 0030). */
function heldSession(company:string,session:string):SessionListed|null {
 for(const [key,kept] of memory) if(key.startsWith(`${company}:`)&&kept.sessions.has(session)) return kept.sessions.get(session)!;
 return null;
}


/** One Conversation's session as its own page draws it (#881): from the lists' memory when it holds it, else from one
 * read of its Agent's list, which the lists then keep. That read waits at most as a list's first read does (1.5 s) and
 * happens once after a restart, so a Conversation opened by its address draws its own title and archived mark.
 * Null when the Engine cannot say. */
export async function sessionFor(db:Database,company:string,agent:string|null,session:string|null):Promise<SessionListed|null> {
 if(!agent||!session) return null;
 const held=heldSession(company,session);
 if(held) return held;
 const [seen,engine]=await Promise.all([seenAgents(db,company),companyEngine(company).catch(()=>null)]);
 const profile=seen?.find(row=>row.agent===agent)?.profile;
 if(!profile) return null;
 const kept=await profileSessions(company,profile,engine?.on(profile)??null,[session],Date.now());
 return kept?.sessions.get(session)??null;
}

/** Several sessions of one Agent as the lists' last good read holds them (#1491: which one each was branched from and
 * when it started), read again as a list is when it is stale or lacks one, waiting no longer than a list does. Null when
 * the Engine has never been read well for that Agent. */
export async function listedSessions(db:Database,company:string,agent:string,sessions:string[]):Promise<Map<string,SessionListed>|null> {
 const [seen,engine]=await Promise.all([seenAgents(db,company),companyEngine(company).catch(()=>null)]);
 const profile=seen?.find(row=>row.agent===agent)?.profile;
 if(!profile) return null;
 const kept=await profileSessions(company,profile,engine?.on(profile)??null,sessions,Date.now());
 return kept?new Map(sessions.flatMap(id=>{ const held=kept.sessions.get(id); return held?[[id,held] as const]:[]; })):null;
}

// Every row of the person's in the Company, read as them a page of 1,000 at a time (the API's own cap per read), so a
// Conversation made long ago and used today is never left out before the lists sort by the Engine's activity. An
// Administrator's All conversations read (`all`) reads every row of the Company instead: the database's read policy lets
// them see each, and the row's own person names whom it belongs to. Null when a page could not be read.
const rowPage=1000;
async function rowsOf(db:Database,company:string,person:string,all=false):Promise<Row[]|null> {
 if(!all) {
  const given=await companyPageReads(db,company);
  if(given&&given.person===person) return given.conversations.map(row=>({...row,person_id:person}));
 }
 const rows:Row[]=[];
 for(let from=0;;from+=rowPage) {
  let query=db.from('conversations').select('id,agent_id,agent_name,hermes_session_id,person_id,created_at,last_message_at,pinned_at,read_at,snoozed_at,snoozed_until').eq('company_id',company).not('agent_id','is',null);
  if(!all) query=query.eq('person_id',person);
  const {data,error}=await query.order('created_at',{ascending:false}).order('id',{ascending:false}).range(from,from+rowPage-1);
  if(error) return null;
  rows.push(...(data||[]) as Row[]);
  if(!data||data.length<rowPage) return rows;
 }
}

// The person's own Conversations in a Company (#881, spec #864): their rows, read as them, joined with one list read
// per Agent from the Engine, newest activity first. A Conversation of an Agent they no longer see, or whose Agent is
// gone, is none of theirs to list; one whose session the Engine's list no longer holds is gone. An Agent whose sessions
// have never been read (its Engine down since the server started) has its Conversations drawn from their rows. Null when
// the rows could not be read: the lists then keep what they show.
export async function personConversations(db:Database,company:string,t:Translate,{now=Date.now(),person,all=false}:{now?:number,person:string,all?:boolean}):Promise<PersonConversation[]|null> {
 const [data,seen,engine]=await Promise.all([
  rowsOf(db,company,person,all),
  seenAgents(db,company),
  companyEngine(company).catch(()=>null),
 ]);
 if(!data||!seen) return null;
 // Which Agents are the reader's to see is the rows' own read (row-level security); the Agents' profiles only say where
 // each one's sessions are listed. An Agent with no profile the Engine serves has its Conversations drawn from their rows.
 const profiles=new Map(seen.map(row=>[row.agent,row.profile]));
 const rows=data.filter(row=>row.agent_id);
 const byProfile=new Map<string,string[]>();
 for(const row of rows) if(row.hermes_session_id&&profiles.has(row.agent_id!)) {
  const profile=profiles.get(row.agent_id!)!;
  byProfile.set(profile,[...byProfile.get(profile)??[],row.hermes_session_id]);
 }
 const young=new Set(rows.flatMap(row=>row.hermes_session_id&&now-Date.parse(row.created_at)<youngFor?[row.hermes_session_id]:[]));
 const reads=new Map(await Promise.all([...byProfile].map(async([profile,sessions])=>[profile,await profileSessions(company,profile,engine?.on(profile)??null,sessions,now,young)] as const)));
 const keptOf=(row:Row)=>row.hermes_session_id&&profiles.has(row.agent_id!)?reads.get(profiles.get(row.agent_id!)!)??null:null;
 const sessionOf=(row:Row)=>row.hermes_session_id?keptOf(row)?.sessions.get(row.hermes_session_id):undefined;
 // A session is gone only by a whole read that began after it was asked for: its profile unknown to the Engine, or the
 // session answered not found on its own read while its row is no longer young.
 // A session the Engine's list does not hold is a Conversation not started yet while its row is younger than `youngFor`
 // (lib/session-list-reads.ts), and gone after (its Agent deleted on the Engine): the slow drift check then forgets its
 // row (lib/conversation-drift.mjs).
 const goneOf=(row:Row)=>{
  const kept=keptOf(row); if(!kept||!row.hermes_session_id||sessionOf(row)) return false;
  return kept.complete&&(kept.wanted.get(row.hermes_session_id)??Infinity)<kept.beganOrder&&(kept.gone||kept.missing.has(row.hermes_session_id)&&now-Date.parse(row.created_at)>=youngFor);
 };
 const shown=rows.filter(row=>!goneOf(row));
 // A Conversation whose session the Engine has not made yet, or whose Agent's sessions could not be read, is drawn from
 // its row: its Agent's name and its last message's time. The archived mark is the session's alone (#1098): such a
 // Conversation is drawn as not archived until its Engine says otherwise.
 return shown.map((row):PersonConversation=>{
  const profile=profiles.get(row.agent_id!)??null;
  const session=sessionOf(row);
  const named=session?session.title||(session.preview&&referenceWords(session.preview)):'';
  const title=session?.title||named||conversationTitle({agent:row.agent_name});
  const last=row.last_message_at&&Number.isFinite(Date.parse(row.last_message_at))?row.last_message_at:row.created_at;
  const rawAt=conversationAt({session:session?.at??null,heardAt:turnActivity(row.id),last});
  const archived=session?.archived??false;
  // The owner's snooze (#3909) is read when the list is drawn: hidden while its time is ahead, back at that time (or
  // early after a Turn) as unread, with no worker loop.
  const snooze=settleSnooze({at:rawAt,readAt:row.read_at,snoozedAt:row.snoozed_at,snoozedUntil:row.snoozed_until,archived},new Date(now));
  const at=snooze.at;
  // A Turn on the Engine's socket (#1485) is read from the holder in this process: running while open, waiting while
  // the Engine asks its person a question or an approval.
  const turn=!archived&&openTurn(row.id);
  const status:ConversationStatus=turn?turnWaits(row.id)?'waiting':'running':'idle';
  // A Conversation whose own session the last read has not shown yet is drawn from its row: the list is read again
  // shortly, so its archived mark arrives with the read rather than after the list was drawn (#1636).
  const settling=!!row.hermes_session_id&&!session&&!!keptOf(row)?.reading;
  return {id:row.id,owner:row.person_id,agent:row.agent_id!,agentName:row.agent_name,title,line:session?.title?session.preview:'',at,moved:`${rawAt} ${session?.messages??''}`,
   created:new Date(row.created_at).toISOString(),tokens:session?.tokens??null,status,settling,archived,pinned:!archived&&!!row.pinned_at,
   unread:row.person_id===person&&snooze.unread,session:row.hermes_session_id,profile,...(snooze.snoozed?{snoozedUntil:snooze.snoozedUntil}:{})};
 }).sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id));
}

// Each Agent's team chat the reader sees, as its profile's list last held it (#1028): the read the sidebar's Conversations
// already make, kept in the same memory, with no read of its own. Every Agent the reader is shown has its profile's list
// read, those they have no Conversation with too, since the team chat is everyone's. Null when the Agents could not be
// read or one profile's list has never been read well.
// shortcut: the Bot Chat is taken from the sessions a read already holds (the 100 of newest activity, the 1,000 once a
// Conversation asked for is older); a Bot Chat older than those is not marked. Upgrade if a profile with
// that many newer sessions is seen to hide a team chat's new message.
export async function teamChatTimes(db:Database,company:string,{now=Date.now()}:{now?:number}={}):Promise<Map<string,{at:string|null,messages:number|null}>|null> {
 const [seen,engine]=await Promise.all([seenAgents(db,company),companyEngine(company).catch(()=>null)]);
 if(!seen) return null;
 const rows=seen.filter((row):row is typeof row&{profile:string}=>typeof row.profile==='string');
 const reads=await Promise.all(rows.map(async row=>[row.agent,await profileSessions(company,row.profile,engine?.on(row.profile)??null,[],now)] as const));
 // A profile never read well says nothing of its chat: the whole answer is unavailable, so the sidebar keeps its marks.
 if(reads.some(([,kept])=>!kept)) return null;
 return new Map(reads.flatMap(([agent,kept])=>kept?.chat?[[agent,{at:kept.chat.at,messages:kept.chat.messages}] as const]:[]));
}
