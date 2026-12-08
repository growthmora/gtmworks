import 'server-only';
import type { supabase } from './supabase';
import { personConversations, type PersonConversation } from './conversation-list';
import { conversationViewPage, type ConversationChoices, type ConversationShow, type ConversationStatus, type ConversationView, type ConversationViewCursor } from './conversation-filter.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;
type Translate=(key:string,...values:unknown[])=>string;

// All conversations (#673): the reader's own Conversations. Channels were switched off (#923, spec #921): their rows stay
// in the database, unread. `tab` is which list: `current`, `archived` (#674), or `both` (#1495).
// Filtered by Status and Agent, searched by title, and ordered by last activity, start or tokens used (#1495,
// lib/conversation-filter.mjs), fifty at a time.
export type ConversationTab=ConversationShow;
export type ListedChat={id:string,title:string,line:string,at:string,created:string,tokens:number|null,status:ConversationStatus,archived:boolean,face:{id:string,name:string}};
export type ConversationCursor=ConversationViewCursor;
export type ConversationAsked=Partial<Omit<ConversationChoices,'show'>>;
// `settling`: a Run a Conversation of this list holds, or its own session, has not been read yet; read the page again
// shortly (#1601, #1636). `counts` is read with the list, never beside it: the toolbar's Archived count and its rows come
// from the one read (#1636).
export type ConversationPage=Omit<ConversationView<ListedChat>,'items'>&{items:ListedChat[],next:ConversationCursor|null,counts:ConversationCounts,settling?:boolean};
type ConversationCounts={current:number,archived:number};
const conversationPageSize=50;

const oneLine=(text:string|null|undefined)=>(text||'').replace(/\s+/g,' ').trim();
const listedOf=(chat:PersonConversation)=>({id:chat.id,title:chat.title,line:oneLine(chat.line),at:chat.at,created:chat.created,tokens:chat.tokens,
 status:chat.status,archived:chat.archived,agent:chat.agent,agentName:chat.agentName});

// One page of fifty of the list the choices show, the next after `after`, with the counts its panel gives. A failed read
// is null. Whether a held Run waits on its person is read behind it (lib/conversation-list.ts), never waited for.
export async function conversationPage(db:Database,company:string,{tab='current',after=null,...asked}:ConversationAsked&{tab?:ConversationTab,after?:ConversationCursor|null},t:Translate,language:string):Promise<ConversationPage|null> {
 // The archived ones hold no work: Archived reads no Run (#1601).
 const conversations=await personConversations(db,company,t,language,{waits:tab!=='archived'}).catch(()=>null);
 if(!conversations) return null;
 const shelved=conversations.filter(chat=>chat.archived).length;
 const {items,...view}=conversationViewPage(conversations.map(listedOf),{...asked,show:tab},after,conversationPageSize);
 return {...view,counts:{current:conversations.length-shelved,archived:shelved},
  items:items.map(({agent,agentName,...chat})=>({...chat,face:{id:agent,name:agentName}})),settling:conversations.some(chat=>chat.settling)};
}
