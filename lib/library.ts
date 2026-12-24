import 'server-only';
import type { supabase } from './supabase';
import { personConversations, type PersonConversation } from './conversation-list';
import { filesOf, sessionFiles } from './conversation-messages';
import { agentEngine, companyEngine, seenAgents } from './engine/handle.mjs';
import type { Listings } from './reply-message-files';
import { readCompanyBoard } from './company-board.mjs';
import { readTaskLibrary } from './company-card.mjs';
import { orderAgents } from './sidebar.mjs';
import { fileKind, libraryAgents, newestFirst, type LibraryFile } from './library-files.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;
type Translate=(key:string,...values:unknown[])=>string;

// The Library (#2786; Hermes has it: Hermes Desktop's Library): every file an Agent made in the reader's own Conversations
// and in the Company's Tasks they may see, across every Agent, newest first. Each is read from where the Engine keeps it
// on every read (a Conversation's session, through its Files tab's read, #1331; a Card's files, as its window lists them,
// #843) and nothing of it is kept in gtmworks's database (ADR 0033). Only the reader's own Conversations are read: their
// rows are read with their session and named as theirs, so another Member's never come. A Task's file follows the board:
// a Card the reader's Role does not see is not read, and an archived Task's files stay, marked archived (#3189). A file is
// opened by the route its origin already serves it from
// (app/c/[slug]/files/conversation/..., app/c/[slug]/files/board/...), with that route's own check.
// The Engine says first, many in one answer, which Conversations and Tasks name a file at all, and only those are read (#4814);
// an Agent, its Engine and a folder are asked for once a read.
// `partial` says some Conversation, Card or board could not be read now, so the list may lack files that are there.
export type LibraryRead={state:'found',files:LibraryFile[],agents:{id:string,name:string}[],partial:boolean}|{state:'failed'};

// How many Conversations are read from the Engine at once.
const lanes=4;

export async function readLibrary(db:Database,{company,person}:{company:string,person:string},t:Translate):Promise<LibraryRead> {
 const [conversations,engine,seen]=await Promise.all([
  personConversations(db,company,t,{person}).catch(()=>null),
  companyEngine(company,{reader:db}).catch(()=>null),
  seenAgents(db,company).catch(()=>null),
 ]);
 if(!conversations&&!engine) return {state:'failed'};
 let partial=!conversations;
 const files:LibraryFile[]=[];
 const byAgent=new Map<string,(PersonConversation&{session:string})[]>();
 for(const chat of conversations??[]) if(chat.session) byAgent.set(chat.agent,[...byAgent.get(chat.agent)??[],{...chat,session:chat.session}]);
 const listings:Listings=new Map();
 const chats=(await Promise.all([...byAgent].map(async([agent,held])=>{
  const target=await agentEngine(db,{company,agent}).catch(()=>null);
  // An Agent the reader no longer sees, or whose profile is gone, holds no file of theirs.
  if(target?.state==='missing'||target?.state==='invalid'||target?.state==='profileMissing') return [];
  const named=target?.state==='found'?await target.engine.sessions.withFiles(held.map(chat=>chat.session)):null;
  // An Engine whose plugin cannot say it yet has each read by itself, as before.
  if(target?.state!=='found'||named?.state!=='found'&&named?.state!=='older') { partial=true; return []; }
  const from=filesOf(target.engine,listings);
  return held.filter(chat=>named.state==='older'||named.sessions.has(chat.session)).map(chat=>({chat,from}));
 }))).flat();
 for(let at=0;at<chats.length;at+=lanes) await Promise.all(chats.slice(at,at+lanes).map(async({chat,from})=>{
  const read=await sessionFiles(from,{company,agentName:chat.agentName,session:chat.session}).catch(()=>({state:'notNow'} as const));
  if(read.state!=='found') { partial=true; return; }
  // The Agent's files alone: a person's own images are theirs, not what an Agent made; one its folder no longer holds is gone.
  for(const file of read.files) if(file.author==='agent'&&file.state!=='gone')
   files.push({key:file.key,name:file.name,kind:fileKind(file.name),image:file.image,at:file.at,agent:{id:chat.agent,name:chat.agentName},
    origin:{type:'conversation',id:chat.id,name:chat.title},waiting:false,archived:false});
 }));
 if(engine) {
  const listed=await engine.boards.list().catch(()=>({state:'unreachable',boards:null}));
  const boards=listed.state==='found'&&listed.boards?listed.boards.filter((board:{archived:boolean})=>!board.archived).map((board:{slug:string})=>board.slug):['default'];
  if(listed.state!=='found') partial=true;
  const tasks=await readTaskLibrary(db,{company,me:person,boards,read:board=>readCompanyBoard(db,{company,me:person,board,includeArchived:true})}).catch(()=>({files:[],failed:true}));
  if(tasks.failed) partial=true;
  for(const file of tasks.files) {
   if(file.at==null) continue;
   files.push({key:file.key,name:file.name,kind:fileKind(file.name),image:file.image,at:new Date(file.at*1000).toISOString(),agent:file.agent,
    origin:{type:'task',id:file.card.id,name:file.card.title,...file.card.board==='default'?{}:{board:file.card.board}},waiting:file.waiting,archived:file.card.archived===true});
  }
 } else partial=true;
 const agents=orderAgents((seen??[]).map((row:{agent:string,name:string,main?:boolean})=>({id:row.agent,name:String(row.name??''),is_default:row.main===true})))
  .map(({id,name}:{id:string,name:string})=>({id,name}));
 const sorted=newestFirst(files);
 // An Agent the reader no longer sees in the list keeps its chip by the name its file carries.
 const known=new Set(agents.map(agent=>agent.id));
 const extra=[...new Map(sorted.filter(file=>!known.has(file.agent.id)).map(file=>[file.agent.id,file.agent])).values()];
 return {state:'found',files:sorted,agents:libraryAgents(sorted,[...agents,...extra]),partial};
}
