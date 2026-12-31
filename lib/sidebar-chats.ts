import 'server-only';
import type { supabase } from './supabase';
import { i18n } from './i18n.mjs';
import { listBegan, personConversations } from './conversation-list';
import { heldWords, refreshWords } from './session-words';
import { sidebarChats, sidebarView, type SidebarView } from './sidebar.mjs';
import { armableRetry, openTurn, tasksDone } from './engine/handle.mjs';
import { companyMembers, sidebarViewKept } from './company-page-reads';
import { roleAtLeast } from './member-roles.mjs';
import { standingIn } from './route-permissions.mjs';
import { photoHref } from './person-profile.mjs';
import { formerMembers } from './former-members';
import { toldApart } from './same-name.mjs';

type Db=Awaited<ReturnType<typeof supabase>>;
// One of the sidebar's recent chats: its address, its newest activity, when it was started (#3426), its title and the
// preview under it (#3906, the Engine's session list preview the Conversations list already gives), the Agent it is with; whose it is
// (`owner`, with the other person's name and photo for an Administrator's People choice, #3904); whether its person pinned
// it and whether it is unread for them (#1479), the reader's own marks only; whether its Agent works on it or waits on
// the person (#1485, #3905); and the Turn it has open on the Engine's
// socket (#1473), which a page of it already open follows; and, for an unread one, that its Agent finished its whole
// to-do list there (#1508, B12: "Tasks completed", as the socket holder heard the list, with no Engine call), which stays
// until it is read; and, with no Turn open, the reset of a limit a day or more away its last Turn ended on, held for a
// press (#2520), so a page of it left idle in another tab offers Retry with no reload (#2669); and what it ended with
// (#4434): `asks` when its Agent's last message asks its person something nobody answered, and `last`, that message's words;
// and, for an unread one, `unanswered` when its last Turn failed and left their message with no reply (#5385).
export type SidebarChat={id:string,at:string,created?:string,title:string,line?:string,agent?:string,owner?:string,ownerName?:string,ownerPhoto?:string|null,pinned?:boolean,unread?:boolean,snoozedUntil?:string,status?:'running'|'waiting'|'idle',turn?:string,tasksDone?:boolean,limited?:number,asks?:boolean,unanswered?:boolean,last?:string};

// The reader's stored sidebar view, with whether they are an Administrator of the Company: only an Administrator's
// People choice and Group by Person count, and a stored one read for anyone else is dropped (#3904). Both come with the
// Company's page reads, or else from the request's one read of each, which the Company's layout and the Shell share
// (lib/company-page-reads, #3945). `sure`: their Role was read; unread, they are taken for no Administrator.
async function readerView(db:Db,company:string,person:string):Promise<{admin:boolean,sure:boolean,view:SidebarView}> {
 const [members,kept]=await Promise.all([companyMembers(db,company),sidebarViewKept(db,company)]);
 // A Member always has their own row: one the shared read lacks (a Company past the API's 1,000 rows a read) is asked
 // for on its own, so their Role is never taken from a list that left them out.
 const own=members.data?.find(member=>member.person_id===person)?.role;
 const role=own??(members.error?undefined:await standingIn(db,company,person)); const admin=roleAtLeast(role,'owner');
 return {admin,sure:role!==undefined,view:sidebarView(kept.error?null:kept.data?.view??null,{admin})};
}

// The sidebar's recent chats (#881): the twenty current Conversations of the reader with the newest activity, and every
// pinned or unread one besides (#1479, lib/sidebar.mjs sidebarChats), from their
// rows joined with their Agents' sessions in the Engine (lib/conversation-list.ts), each by its session's title or, with
// none yet, its first words. An Administrator whose stored view filters Conversations by Everyone or chosen people reads
// those people's Conversations too (#3904), each with its owner's name and photo; the marks stay the reader's own. All
// conversations holds the rest, and the archived. Null when the read failed (#776): the sidebar keeps the list it shows.
// The Shell draws them (app/shell.tsx, from app/c/[slug]/frame-read.ts), and its poll reads them again (app/api/sidebar), since the Shell is drawn once by
// the Company's layout and a page move draws it no more (#789).
export const recentChats=async(db:Db,company:string,person?:string)=>(await chatsAndTabs(db,company,person))?.chats??null;

/** The recent chats, and beside them each Conversation the reader has open as a tab (`tabs`, #5035) by its id: null for one that is archived,
 * deleted or not theirs to open, and nothing for one that could not be told. An Administrator's tab may be another person's. */
export async function chatsAndTabs(db:Db,company:string,person?:string,tabs:string[]=[]):Promise<{chats:SidebarChat[],tabs?:Record<string,SidebarChat|null>}|null> {
 if(!person) return null;
 const {t}=i18n();
 // The reader's own Conversations are read beside their view and Role, never after them (#3945): only an Administrator
 // whose view filters by people reads the Company's instead, once both have said so.
 const own=personConversations(db,company,t,{person}).catch(()=>null);
 const {admin,sure,view}=await readerView(db,company,person);
 const {everyone,people}=view.conversations;
 const all=admin&&(everyone||people.length>0);
 const listedOnes=await (all?personConversations(db,company,t,{person,all}).catch(()=>null):own);
 if(!listedOnes) return null;
 // Another person's chat open as a tab is not in the reader's own list: those alone are read; unread, nothing is said of the tabs.
 const missing=admin&&!all?tabs.filter(id=>!listedOnes.some(chat=>chat.id===id)):[];
 const beyond=missing.length?await personConversations(db,company,t,{person,all:true,among:missing}).catch(()=>null):[];
 const conversations=[...listedOnes,...beyond??[]];
 const inView=(owner:string)=>!admin?owner===person:people.length?people.includes(owner):everyone||owner===person;
 // The reader's own are read with the people they chose too: what waits on them is counted whatever the list is filtered to.
 const kept=conversations.filter(chat=>inView(chat.owner)||chat.owner===person||tabs.includes(chat.id));
 const others=[...new Set(kept.filter(chat=>chat.owner!==person).map(chat=>chat.owner))];
 const faces=new Map<string,{name:string,photo:string|null}>();
 if(others.length) {
  const {data,error}=await db.from('people').select('id,name,photo,username').in('id',others);
  // Names read for the tabs alone never hold the list back.
  if(error&&kept.some(chat=>chat.owner!==person&&inView(chat.owner))) return null;
  for(const row of toldApart((data??[]) as {id:string,name:string,photo:string|null,username:string|null}[])) faces.set(row.id,{name:row.name,photo:photoHref(row.id,row.photo)});
  if(others.some(id=>!faces.has(id))) {
   const former=await formerMembers(db,company).catch(()=>null);
   if(!former&&kept.some(chat=>chat.owner!==person&&inView(chat.owner)&&!faces.has(chat.owner))) return null;
   for(const {id,name} of former??[]) if(!faces.has(id)) faces.set(id,{name,photo:null});
  }
 }
 // Another person's pin, unread mark or snooze is not the reader's: it never keeps an older row in the sidebar's list
 // or hides their Conversation from an Administrator who lists it.
 const unmarked=kept.map(chat=>chat.owner===person?chat:{...chat,pinned:false,unread:false,snoozedUntil:undefined});
 // What each ended with (#4434): asked of every current Conversation of the reader's own, before the list is cut to its
 // newest, so an old question is listed however many are newer; of another person's only when it is listed anyway (none of
 // theirs is unread to the reader), as their question, like their pin, brings no older row into the reader's list.
 const {agents,labels,unread}=view.conversations;
 // The reader's own labels are asked for only by a view filtered to some; not read, that filter brings nothing older.
 const marks=labels.length?((await db.rpc('conversation_labels_read',{c:company})).data as {marks?:Record<string,string[]>}|null)?.marks??{}:{};
 const fits=agents.length||labels.length?(chat:{id:string,agent:string})=>(!agents.length||agents.includes(chat.agent))&&(!labels.length||(marks[chat.id]??[]).some(label=>labels.includes(label))):null;
 const theirs=unread?[]:sidebarChats(unmarked.filter(chat=>inView(chat.owner)),20,fits).filter(chat=>chat.owner!==person&&(!agents.length||agents.includes(chat.agent)));
 await refreshWords(company,[...unmarked.filter(chat=>chat.owner===person&&!chat.archived),...theirs],listBegan);
 const words=new Map(unmarked.map(chat=>[chat.id,heldWords(company,chat)]));
 const asking=unmarked.map(chat=>({...chat,asks:chat.owner===person&&!!words.get(chat.id)?.asks}));
 const listed=[...sidebarChats(asking.filter(chat=>inView(chat.owner)),20,fits),...sidebarChats(asking.filter(chat=>!inView(chat.owner)&&chat.owner===person),0)];
 const drawn=(chat:typeof asking[number]):SidebarChat=>{ const said=words.get(chat.id); const own=chat.owner===person; const turn=openTurn(chat.id); const limited=turn?null:armableRetry(chat.id); const face=faces.get(chat.owner); return {id:chat.id,at:chat.at,created:chat.created,title:chat.title,line:chat.line,agent:chat.agent,owner:chat.owner,status:chat.status,
  ...(!own?{ownerName:face?.name??'',ownerPhoto:face?.photo??null}:{}),
  ...(own&&chat.pinned?{pinned:true}:{}),...(own&&chat.unread?{unread:true}:{}),...(own&&chat.snoozedUntil?{snoozedUntil:chat.snoozedUntil}:{}),...(turn?{turn}:{}),...(own&&chat.unread&&!turn&&tasksDone(chat.id)?{tasksDone:true}:{}),...(limited!==null?{limited}:{}),...(said?.asks?{asks:true}:{}),...(own&&chat.unread&&!turn&&said?.unanswered?{unanswered:true}:{}),...(said?.words?{last:said.words}:{})}; };
 return {chats:listed.map(drawn),...(!beyond?{}:{tabs:Object.fromEntries(tabs.flatMap(id=>{ const chat=asking.find(one=>one.id===id); return !chat&&!sure?[]:[[id,chat&&!chat.archived?drawn(chat):null]]; }))})};
}
