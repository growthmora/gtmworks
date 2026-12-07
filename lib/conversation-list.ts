import 'server-only';
import type { supabase } from './supabase';
import type { SessionListed } from './engine.mjs';
import { companyEngine, listedBotChat, openTurn, seenAgents, turnWaits } from './engine/handle.mjs';
import { conversationTitle } from './conversation-title.mjs';
import { conversationUnread } from './sidebar.mjs';
import { referenceWords } from './reference-text.mjs';
import type { ConversationStatus } from './conversation-filter.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;
type Translate=(key:string,...values:unknown[])=>string;
type Row={id:string,agent_id:string|null,agent_name:string,hermes_session_id:string|null,created_at:string,last_message_at:string|null,pinned_at:string|null,read_at:string|null,open_runs:string[]|null};

// One of the person's Conversations as the sidebar and All conversations list it (#881): its row joined with its
// session in the Engine's list. The title is the session's title, else its preview (the opening words of its first
// message), else the Agent's name for a Conversation whose session the Engine has not made yet; `line` is the preview
// under a title. `at` is the session's last activity, `archived` its own archived mark. `pinned` and `unread` are the
// person's own, from their row (#1479): an archived Conversation is neither. `session` and `profile` stay on the server:
// they name where a rename or an archive is written.
// `created` is when the Conversation was started, its row's; `tokens` what its session has used, as the Engine counts it
// on its own list (#1495; null when it has not been read or counts none). gtmworks stores neither figure. `status` is
// whether its Agent works on it now (the Run its row holds, as the Agent's face reads it), waits on its person (that Run
// stopped on a question or a Permission request, as the Engine's record of it says), or neither.
export type PersonConversation={id:string,agent:string,agentName:string,title:string,line:string,at:string,created:string,tokens:number|null,
 status:ConversationStatus,settling:boolean,archived:boolean,pinned:boolean,unread:boolean,session:string|null,profile:string|null};

// The last good read of each Agent's sessions, by Company and profile, in the server's memory only: moving between pages
// draws the lists from it and never waits on the Engine (ADR 0030). A read is fresh for 15 seconds; after that the next
// list is drawn from it while it is read again, and an Engine that does not answer leaves it as it was. Only the
// sessions some person's own rows name are kept, never the rest of the profile's list, and a person is given only the
// sessions their own rows name (the database reads them as that person). Kept on globalThis so the pages and the route
// handlers, which Next bundles apart, share one memory.
// `gone`: the Engine no longer knows the profile (its Agent deleted there). `noted`: what was written here since a read
// began, laid over that read when it lands so it never brings back an older title or mark.
// `wanted`: each session asked for, by when it was first asked; `began`: when the read held now began, so a session it
// was never asked for is not taken for gone.
// `missing`: sessions the Engine answered not found for on their own read; the paged list's absence alone proves nothing,
// since a session that moved between pages while it was read is missing from it.
// `chat`: the profile's team chat, its Bot Chat (#1028), as the pages read held it: the sidebar marks it from its last
// activity. Null when the pages read did not hold it.
type Kept={chat:SessionListed|null,at:number,began:number,tried:number,sessions:Map<string,SessionListed>,complete:boolean,gone:boolean,missing:Set<string>,confirmed:Set<string>,wanted:Map<string,number>,reading:Promise<void>|null,noted:Map<string,{at:number,change:Partial<SessionListed>}>};
const memory=((globalThis as {[key:symbol]:unknown})[Symbol.for('gtmworks.sessionLists')]??=new Map<string,Kept>()) as Map<string,Kept>;
const freshFor=15000;
// A list waits for a first read of an Agent this long, and for a read that may hold a Conversation just started (one
// its last read does not hold) this long, then draws what it has: the read goes on and the next list has it.
const firstWait=1500, newWait=500;
// shortcut: an Agent's list is read 100 sessions a page, ten pages at most, and stops once every session asked for is
// found; a session older than its 1,000 newest is drawn from its row, by its Agent's name. Upgrade if a profile keeps
// more sessions than that.
const listPages=10, listPage=100;
// shortcut: a read confirms at most 50 unseen sessions on their own; the rest are drawn from their rows until a later read.
const confirmAtMost=50;
// A session the Engine's list does not hold is a Conversation not started yet while its row is this young, and gone
// after (its Agent deleted on the Engine): the slow drift check then forgets its row (lib/conversation-drift.mjs).
const youngFor=10*60*1000;

const keyOf=(company:string,profile:string)=>`${company}:${profile}`;
type Profile=NonNullable<Awaited<ReturnType<typeof companyEngine>>> extends {on:(profile:string)=>infer P}?NonNullable<P>:never;

async function readList(kept:Kept,on:Profile) {
 const sessions=new Map<string,SessionListed>(); let complete=false, gone=false, chat:SessionListed|null=null; const began=Date.now();
 for(let page=0;page<listPages;page++) {
  const read=await on.sessions.list({offset:page*listPage,limit:listPage});
  // A profile the Engine does not know holds no session: its Agent was deleted there.
  if(read.state==='missing') { complete=true; gone=true; break; }
  if(read.state!=='found') return;
  for(const session of read.sessions) if(kept.wanted.has(session.id)) sessions.set(session.id,session);
  chat??=listedBotChat(read.sessions);
  if(read.sessions.length<listPage||(page+1)*listPage>=read.total) { complete=true; break; }
  if([...kept.wanted.keys()].every(id=>sessions.has(id))) break;
 }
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
 Object.assign(kept,{at:Date.now(),began,sessions,complete,gone,missing,confirmed,chat});
}

// Whether the read held now has not reached a session yet: it was asked for after that read began (or no read was ever
// held), and no read since showed it or found it missing (#1949). Its archived mark and title are then unknown, not
// "not archived".
const unreached=(kept:Kept,id:string)=>!kept.sessions.has(id)&&!kept.missing.has(id)&&(kept.wanted.get(id)??0)>=kept.began;

// The sessions of one Agent's profile that `wanted` names, from the last good read, read again when it is stale or does
// not hold a session asked for; null when there has never been a good read (its rows are then drawn from themselves).
// A session first asked while an older read was on its way is read for once that read ends, not 15 seconds later.
async function profileSessions(company:string,profile:string,on:Profile|null,wanted:string[],now:number):Promise<Kept|null> {
 const key=keyOf(company,profile);
 let kept=memory.get(key);
 if(!kept) { kept={chat:null,at:0,began:0,tried:0,sessions:new Map(),complete:false,gone:false,missing:new Set(),confirmed:new Set(),wanted:new Map(),reading:null,noted:new Map()}; memory.set(key,kept); }
 const unheld=wanted.filter(id=>!kept.wanted.has(id));
 for(const id of unheld) kept.wanted.set(id,now);
 const good=kept.at>0;
 const behind=wanted.filter(id=>unreached(kept,id));
 // One asked for since the last read was tried: a read that failed after it was asked waits the usual 15 seconds.
 const untried=behind.some(id=>(kept.wanted.get(id)??0)>kept.tried);
 const stale=now-kept.at>=freshFor||behind.length>0;
 if(stale&&on&&!kept.reading&&(unheld.length>0||untried||now-kept.tried>=freshFor)) {
  kept.tried=now;
  const reading=readList(kept,on).catch(()=>{}).finally(()=>{ kept.reading=null; });
  kept.reading=reading;
 }
 if(kept.reading&&(!good||behind.length)) await Promise.race([kept.reading,new Promise(done=>setTimeout(done,good?newWait:firstWait))]);
 return kept.at>0?kept:null;
}

// Whether each Run a Conversation's row holds waits on its person (#1495): its record on the Engine names a question or a
// Permission request. Read behind the list and kept in the server's memory only, by Company and Run, so the list never
// waits on the Engine (ADR 0030): a Run read for the first time, or by an Engine that does not answer, is drawn as
// running until a read says otherwise. A read is fresh for 5 seconds; a Run not asked about for 10 minutes is forgotten.
type RunKept={waiting:boolean,at:number,asked:number,reading:boolean};
const runMemory=((globalThis as {[key:symbol]:unknown})[Symbol.for('gtmworks.runWaits')]??=new Map<string,RunKept>()) as Map<string,RunKept>;
const runFreshFor=5000, runForgetAfter=10*60*1000;
// Forgets the Runs nobody has asked about for a while, once per list read.
function forgetOldRuns(now:number) { for(const [held,kept] of runMemory) if(now-kept.asked>runForgetAfter) runMemory.delete(held); }
// Whether the Run waits, as last read, and whether it has been read at all.
function runWaits(company:string,run:string,on:Profile|null,now:number):{waiting:boolean,known:boolean} {
 const key=`${company}:${run}`;
 let kept=runMemory.get(key);
 if(!kept) { kept={waiting:false,at:0,asked:now,reading:false}; runMemory.set(key,kept); }
 kept.asked=now;
 if(on&&!kept.reading&&now-kept.at>=runFreshFor) {
  const reading=kept; reading.reading=true;
  void on.runs.read(run).then(read=>{ if(read.state!=='unreachable') Object.assign(reading,{waiting:read.state==='running'&&!!(read.question||read.permission),at:Date.now()}); },()=>{})
   .finally(()=>{ reading.reading=false; });
 }
 return {waiting:kept.waiting,known:kept.at>0};
}

/** A session renamed or archived here is drawn so at once (#881), without waiting for the next read. */
export function noteSession(company:string,profile:string,session:string,change:Partial<Pick<SessionListed,'title'|'archived'|'at'>>) {
 const kept=memory.get(keyOf(company,profile)); if(!kept) return;
 const held=kept.sessions.get(session);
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
// Conversation made long ago and used today is never left out before the lists sort by the Engine's activity. Null when
// a page could not be read.
const rowPage=1000;
async function rowsOf(db:Database,company:string):Promise<Row[]|null> {
 const rows:Row[]=[];
 for(let from=0;;from+=rowPage) {
  const {data,error}=await db.from('conversations').select('id,agent_id,agent_name,hermes_session_id,created_at,last_message_at,pinned_at,read_at,open_runs').eq('company_id',company).not('agent_id','is',null)
   .order('created_at',{ascending:false}).order('id',{ascending:false}).range(from,from+rowPage-1);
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
export async function personConversations(db:Database,company:string,t:Translate,language:string,{now=Date.now(),waits=false}:{now?:number,waits?:boolean}={}):Promise<PersonConversation[]|null> {
 const [data,seen,engine]=await Promise.all([
  rowsOf(db,company),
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
 const reads=new Map(await Promise.all([...byProfile].map(async([profile,sessions])=>[profile,await profileSessions(company,profile,engine?.on(profile)??null,sessions,now)] as const)));
 const keptOf=(row:Row)=>row.hermes_session_id&&profiles.has(row.agent_id!)?reads.get(profiles.get(row.agent_id!)!)??null:null;
 const sessionOf=(row:Row)=>row.hermes_session_id?keptOf(row)?.sessions.get(row.hermes_session_id):undefined;
 // A session is gone only by a whole read that began after it was asked for: its profile unknown to the Engine, or the
 // session answered not found on its own read while its row is no longer young.
 // A session its profile's read has not reached yet is drawn from its row for now, and the list is read again shortly
 // (`settling`), so an archived mark or a title the Engine holds arrives without a reload (#1949).
 const unreadOf=(row:Row)=>{
  if(!row.hermes_session_id||!profiles.has(row.agent_id!)||!engine?.on(profiles.get(row.agent_id!)!)) return false;
  const kept=keptOf(row); return !kept||unreached(kept,row.hermes_session_id);
 };
 const goneOf=(row:Row)=>{
  const kept=keptOf(row); if(!kept||!row.hermes_session_id||sessionOf(row)) return false;
  return kept.complete&&(kept.wanted.get(row.hermes_session_id)??Infinity)<=kept.began&&(kept.gone||kept.missing.has(row.hermes_session_id)&&now-Date.parse(row.created_at)>=youngFor);
 };
 const shown=rows.filter(row=>!goneOf(row));
 if(waits) forgetOldRuns(now);
 // A Conversation whose session the Engine has not made yet, or whose Agent's sessions could not be read, is drawn from
 // its row: its Agent's name and its last message's time. The archived mark is the session's alone (#1098): such a
 // Conversation is drawn as not archived until its Engine says otherwise.
 return shown.map((row):PersonConversation=>{
  const profile=profiles.get(row.agent_id!)??null;
  const session=sessionOf(row);
  const named=session?session.title||(session.preview&&referenceWords(session.preview)):'';
  const title=session?.title||named||conversationTitle({agent:row.agent_name});
  const last=row.last_message_at&&Number.isFinite(Date.parse(row.last_message_at))?row.last_message_at:row.created_at;
  const at=new Date(session?.at??last).toISOString();
  const archived=session?.archived??false;
  const held=archived?[]:row.open_runs??[];
  const on=waits&&profile?engine?.on(profile)??null:null;
  const reads=held.map(run=>runWaits(company,run,on,now));
  // A Turn on the Engine's socket (#1485) is read from the holder in this process: running while open, waiting while
  // the Engine asks its person a question or an approval. Its row holds no Run.
  const turn=!archived&&!held.length&&openTurn(row.id);
  const status:ConversationStatus=turn?turnWaits(row.id)?'waiting':'running':!held.length?'idle':reads.some(read=>read.waiting)?'waiting':'running';
  // A held Run never read yet is drawn as running until its first read is in: the list is read again then (#1601).
  const settling=!!on&&reads.some(read=>!read.known)||unreadOf(row);
  return {id:row.id,agent:row.agent_id!,agentName:row.agent_name,title,line:session?.title?session.preview:'',at,
   created:new Date(row.created_at).toISOString(),tokens:session?.tokens??null,status,settling,archived,pinned:!archived&&!!row.pinned_at,unread:conversationUnread({at,readAt:row.read_at,archived}),session:row.hermes_session_id,profile};
 }).sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id));
}

// Each Agent's team chat the reader sees, as its profile's list last held it (#1028): the read the sidebar's Conversations
// already make, kept in the same memory, with no read of its own. Every Agent the reader is shown has its profile's list
// read, those they have no Conversation with too, since the team chat is everyone's. Null when the Agents could not be
// read or one profile's list has never been read well.
// shortcut: the Bot Chat is taken from the pages a read already reads (the first 100 sessions by newest activity, more
// only while a Conversation asked for is older); a Bot Chat older than those is not marked. Upgrade if a profile with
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
