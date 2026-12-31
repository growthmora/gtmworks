import 'server-only';
import type { supabase } from './supabase';
import { personConversations, type PersonConversation } from './conversation-list';
import { conversationChoices, conversationViewPage, type ConversationChoices, type ConversationShow, type ConversationStatus, type ConversationView, type ConversationViewCursor } from './conversation-filter.mjs';
import { photoHref } from './person-profile.mjs';
import { formerMembers } from './former-members';
import { toldApart } from './same-name.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;
type Translate=(key:string,...values:unknown[])=>string;

// All conversations (#673): the reader's own Conversations, and for an Administrator every Conversation of the Company when
// they choose Everyone or people other than Me (#3902). Channels were switched off (#923, spec #921): their rows stay in
// the database, unread. `tab` is which list: `current`, `archived` (#674), or `both` (#1495). Filtered by Status, Agent
// and People, searched by title, and ordered by last activity, start or tokens used (#1495, lib/conversation-filter.mjs),
// fifty at a time.
export type ConversationTab=ConversationShow;
export type ListedChat={id:string,title:string,line:string,at:string,created:string,tokens:number|null,status:ConversationStatus,archived:boolean,owner:{id:string,name:string,photo:string|null},face:{id:string,name:string}};
export type ConversationCursor=ConversationViewCursor;
// `reach`: how many rows a list read again from its start goes to, as far as the person had it (Show more).
export type ConversationAsked=Partial<Omit<ConversationChoices,'show'|'me'>>&{reach?:number};
// `settling`: a Conversation's own session was not in the last read; the page is read again shortly (#1636). `counts` is
// read with the list, never beside it: the toolbar's Archived count and its rows come from the one read (#1636).
export type ConversationPage=Omit<ConversationView<ListedChat>,'items'>&{items:ListedChat[],next:ConversationCursor|null,counts:ConversationCounts,settling?:boolean};
type ConversationCounts={current:number,archived:number};
const conversationPageSize=50;

const oneLine=(text:string|null|undefined)=>(text||'').replace(/\s+/g,' ').trim();
const listedOf=(chat:PersonConversation,owner:{name:string,photo:string|null})=>({id:chat.id,title:chat.title,line:oneLine(chat.line),at:chat.at,created:chat.created,tokens:chat.tokens,
 status:chat.status,archived:chat.archived,ownerId:chat.owner,ownerName:owner.name,ownerPhoto:owner.photo,agent:chat.agent,agentName:chat.agentName});

// The owner's name and photo for the rows shown, read once for each person the list names. A row of someone else's
// Conversation shows its owner (#3902).
// One who left is named from the Company's former Members, as their own row is hidden.
async function ownerFaces(db:Database,company:string,people:string[]):Promise<Map<string,{name:string,photo:string|null}>> {
 const unique=[...new Set(people)]; if(!unique.length) return new Map();
 const {data}=await db.from('people').select('id,name,photo,username').in('id',unique);
 const faces=new Map(toldApart((data??[]) as {id:string,name:string,photo:string|null,username:string|null}[]).map(row=>[row.id,{name:row.name,photo:photoHref(row.id,row.photo)}]));
 if(unique.some(id=>!faces.has(id))) for(const {id,name} of await formerMembers(db,company)) if(!faces.has(id)) faces.set(id,{name,photo:null});
 return faces;
}

// One page of fifty of the list the choices show, the next after `after`, with the counts its panel gives. A failed read
// is null. `reader` is the signed-in person and whether they are an Administrator of the Company: only an Administrator
// reads every Conversation, and a non-Administrator's People choice is Me even when asked otherwise. Whether a Turn waits
// on its person is read from the socket's holder (lib/conversation-list.ts), never waited for.
export async function conversationPage(db:Database,company:string,{tab='current',after=null,reach=0,...asked}:ConversationAsked&{tab?:ConversationTab,after?:ConversationCursor|null},t:Translate,reader:{person:string,admin:boolean}):Promise<ConversationPage|null> {
 const choices=conversationChoices({...asked,show:tab,me:reader.person,...(reader.admin?{}:{everyone:false,owners:[]})});
 const all=reader.admin&&(choices.everyone||choices.owners.length>0);
 // The archived ones hold no work: Archived reads no Run (#1601).
 const conversations=await personConversations(db,company,t,{person:reader.person,all}).catch(()=>null);
 if(!conversations) return null;
 // An owner who left and could not be named is a list not read, never a row with no name (#5801).
 const faces=await ownerFaces(db,company,conversations.map(chat=>chat.owner)).catch(()=>null);
 if(!faces) return null;
 const shelved=conversations.filter(chat=>chat.archived).length;
 const {items,...view}=conversationViewPage(conversations.map(chat=>listedOf(chat,faces.get(chat.owner)??{name:'',photo:null})),{...choices,show:tab},after,after?conversationPageSize:Math.max(conversationPageSize,reach));
 return {...view,counts:{current:conversations.length-shelved,archived:shelved},
  items:items.map(({agent,agentName,ownerId,ownerName,ownerPhoto,...chat})=>({...chat,owner:{id:ownerId,name:ownerName,photo:ownerPhoto},face:{id:agent,name:agentName}})),settling:conversations.some(chat=>chat.settling)};
}
