import 'server-only';
import type { supabase } from './supabase';
import { i18n } from './i18n.mjs';
import { personConversations } from './conversation-list';
import { sidebarChats, sidebarView, type SidebarView } from './sidebar.mjs';
import { armableRetry, openTurn, tasksDone } from './engine/handle.mjs';
import { companyMembersRead, companyPageReads } from './company-page-reads';
import { roleAtLeast } from './member-roles.mjs';
import { photoHref } from './person-profile.mjs';

type Db=Awaited<ReturnType<typeof supabase>>;
// One of the sidebar's recent chats: its address, its newest activity, when it was started (#3426), its title and the Agent it is with; whose it is
// (`owner`, with the other person's name and photo for an Administrator's People choice, #3904); whether its person pinned
// it and whether it is unread for them (#1479), the reader's own marks only; whether its Agent works on it or waits on
// the person (#1485, #3905); and the Turn it has open on the Engine's
// socket (#1473), which a page of it already open follows; and, for an unread one, that its Agent finished its whole
// to-do list there (#1508, B12: "Tasks completed", as the socket holder heard the list, with no Engine call), which stays
// until it is read; and, with no Turn open, the reset of a limit a day or more away its last Turn ended on, held for a
// press (#2520), so a page of it left idle in another tab offers Retry with no reload (#2669).
export type SidebarChat={id:string,at:string,created?:string,title:string,agent?:string,owner?:string,ownerName?:string,ownerPhoto?:string|null,pinned?:boolean,unread?:boolean,status?:'running'|'waiting'|'idle',turn?:string,tasksDone?:boolean,limited?:number};

// The reader's stored sidebar view, with whether they are an Administrator of the Company: only an Administrator's
// People choice and Group by Person count, and a stored one read for anyone else is dropped (#3904). `read` is the view
// as the Shell keeps it for the browser (known false when it could not be read).
export type SidebarReader={admin:boolean,view:SidebarView,read:{known:boolean,view:unknown,revision:number}};
const unknownView={known:false,view:null,revision:0};
const readers=new WeakMap<object,Map<string,Promise<SidebarReader>>>();
async function readView(db:Db,company:string,person:string):Promise<SidebarReader> {
 const reads=await companyPageReads(db,company);
 if(reads&&reads.person===person) {
  const admin=roleAtLeast(reads.members.find(member=>member.person_id===person)?.role,'owner');
  const kept=reads.sidebar_view;
  return {admin,view:sidebarView(kept?.view??null,{admin}),read:kept?{known:true,view:kept.view,revision:kept.revision}:unknownView};
 }
 const [membersRead,kept]=await Promise.all([companyMembersRead(db,company),db.rpc('sidebar_view_kept',{c:company})]);
 const role=(membersRead.data??[]).find(member=>member.person_id===person)?.role;
 const admin=roleAtLeast(role,'owner');
 const data=kept.error?null:(kept.data as {view?:unknown,revision?:number}|null);
 return {admin,view:sidebarView(data?.view??null,{admin}),read:data?{known:true,view:data.view,revision:typeof data.revision==='number'?data.revision:0}:unknownView};
}
/** The reader's Role in the view and their stored sidebar view, read once per request's own client (#3672, #3904): the
 * Shell's read and the Conversations beside it share the one `sidebar_view_kept`. */
export function sidebarReader(db:Db,company:string,person:string):Promise<SidebarReader> {
 let byDb=readers.get(db); if(!byDb) readers.set(db,byDb=new Map());
 const key=`${company}:${person}`;
 let read=byDb.get(key); if(!read) { read=readView(db,company,person); byDb.set(key,read); }
 return read;
}

// The sidebar's recent chats (#881): the twenty current Conversations of the reader with the newest activity, and every
// pinned or unread one besides (#1479, lib/sidebar.mjs sidebarChats), from their
// rows joined with their Agents' sessions in the Engine (lib/conversation-list.ts), each by its session's title or, with
// none yet, its first words. An Administrator whose stored view filters Conversations by Everyone or chosen people reads
// those people's Conversations too (#3904), each with its owner's name and photo; the marks stay the reader's own. All
// conversations holds the rest, and the archived. Null when the read failed (#776): the sidebar keeps the list it shows.
// The Shell draws them (app/shell.tsx), and its poll reads them again (app/api/sidebar), since the Shell is drawn once by
// the Company's layout and a page move draws it no more (#789).
export async function recentChats(db:Db,company:string,person?:string,reader?:Promise<SidebarReader>):Promise<SidebarChat[]|null> {
 if(!person) return null;
 const {t}=i18n();
 const viewRead=reader??sidebarReader(db,company,person);
 const reads=await companyPageReads(db,company);
 const page=reads&&reads.person===person?reads:null;
 let resolved:SidebarReader, conversations:Awaited<ReturnType<typeof personConversations>>;
 if(page) {
  resolved=await viewRead;
  const {everyone,people}=resolved.view.conversations;
  const all=resolved.admin&&(everyone||people.length>0);
  conversations=await personConversations(db,company,t,{person,all}).catch(()=>null);
 } else {
  // The page reads failed: read the reader's own Conversations beside the Role and view, in one round; the database's
  // read policy keeps a non-Administrator to their own, and an Administrator's Everyone or chosen people reads all.
  const [who,own]=await Promise.all([viewRead,personConversations(db,company,t,{person}).catch(()=>null)]);
  resolved=who;
  const {everyone,people}=resolved.view.conversations;
  const all=resolved.admin&&(everyone||people.length>0);
  conversations=all?await personConversations(db,company,t,{person,all:true}).catch(()=>null):own;
 }
 if(!conversations) return null;
 const {admin,view}=resolved;
 const {everyone,people}=view.conversations;
 const kept=conversations.filter(chat=>!admin?chat.owner===person:people.length?people.includes(chat.owner):everyone||chat.owner===person);
 const others=[...new Set(kept.filter(chat=>chat.owner!==person).map(chat=>chat.owner))];
 const faces=new Map<string,{name:string,photo:string|null}>();
 if(others.length) {
  const {data,error}=await db.from('people').select('id,name,photo').in('id',others);
  if(error) return null;
  for(const row of (data??[]) as {id:string,name:string,photo:string|null}[]) faces.set(row.id,{name:row.name,photo:photoHref(row.id,row.photo)});
 }
 // Another person's pin or unread mark is not the reader's: it never keeps an older row in the sidebar's list.
 const unmarked=kept.map(chat=>chat.owner===person?chat:{...chat,pinned:false,unread:false});
 return sidebarChats(unmarked).map(chat=>{ const own=chat.owner===person; const turn=openTurn(chat.id); const limited=turn?null:armableRetry(chat.id); const face=faces.get(chat.owner); return {id:chat.id,at:chat.at,created:chat.created,title:chat.title,agent:chat.agent,owner:chat.owner,status:chat.status,
  ...(!own?{ownerName:face?.name??'',ownerPhoto:face?.photo??null}:{}),
  ...(own&&chat.pinned?{pinned:true}:{}),...(own&&chat.unread?{unread:true}:{}),...(turn?{turn}:{}),...(own&&chat.unread&&!turn&&tasksDone(chat.id)?{tasksDone:true}:{}),...(limited!==null?{limited}:{})}; });
}
