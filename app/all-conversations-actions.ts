'use server';
import { withActionLog } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { i18n } from '@/lib/i18n.mjs';
import { actionAllowed, standingIn } from '@/lib/route-permissions.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { personConversations, type PersonConversation } from '@/lib/conversation-list';
import { conversationPage, type ConversationAsked, type ConversationCursor, type ConversationPage, type ConversationTab } from '@/lib/all-conversations';
import { conversationChoices, cursorTokens } from '@/lib/conversation-filter.mjs';
import { ownMessageHits, withArchivedHits } from '@/lib/conversation-search.mjs';
import { perGroup } from '@/lib/command-search.mjs';
import { startsWords } from '@/lib/arabic-search.mjs';
import { named as namedBy } from '@/addons/plan-board/public/meant.mjs';
import { drawnNumber } from '@/lib/conversation-messages';
import { teamChatHits, type TeamChatHit } from '@/lib/team-chat-search';
import { companyEngine, seenAgents } from '@/lib/engine/handle.mjs';
import type { searchSessions } from '@/lib/engine/sessions.mjs';
import { inLanes } from '@/lib/upkeep-schedule.mjs';

// A page of All conversations (#673): the next one after `after`, or the first of a search, a filter or an order (#1495).
// Any Member reads their own; an Administrator may ask for Everyone or chosen people (#3902), and the database's read
// policy keeps a non-Administrator to their own rows. A failed read is null.
export const conversationListPage=withActionLog('conversationListPage',async function conversationListPage(company:string,tab:ConversationTab,asked:ConversationAsked,after:ConversationCursor|null):Promise<ConversationPage|null> {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user||!await actionAllowed(db,'conversationListPage',company,undefined,user.id)) return null;
 const {t}=i18n();
 const given=asked&&typeof asked==='object'?asked:{};
 const {show,...choices}=conversationChoices({...given,show:tab});
 const cursor=after&&typeof after.at==='string'&&typeof after.id==='string'&&typeof after.created==='string'
  ?{id:after.id,at:after.at,created:after.created,tokens:cursorTokens(after.tokens),archived:after.archived===true}:null;
 // The rows a list read again goes to; a longer one is read on from there, page after page.
 const reach=Number.isSafeInteger(given.reach)?Math.min(Math.max(given.reach!,0),2000):0;
 const role=await standingIn(db,company,user.id);
 return conversationPage(db,company,{...choices,tab:show,after:cursor,reach},t,{person:user.id,admin:roleAtLeast(role,'owner')});
});


// The one search box (#1476): the names of the reader's own current Conversations, newest first, with each one's Agent,
// for the box to narrow by title in the browser as the person types. Names only, never a message (A148). Any Member
// reads their own; conversation_list keeps it to them in the database. A failed read is null.
type BoxConversation={id:string,title:string,agent:string,agentName:string,at:string};
/** The Conversations as the box holds them, newest first. */
const boxed=(chats:PersonConversation[]):BoxConversation[]=>chats.sort((a,b)=>b.at.localeCompare(a.at)).map(({id,title,agent,agentName,at})=>({id,title,agent,agentName,at}));
export const searchBoxConversations=withActionLog('searchBoxConversations',async function searchBoxConversations(company:string):Promise<BoxConversation[]|null> {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user||!await actionAllowed(db,'searchBoxConversations',company,undefined,user.id)) return null;
 const {t}=i18n();
 const conversations=await personConversations(db,company,t,{person:user.id}).catch(()=>null);
 if(!conversations) return null;
 return boxed(conversations.filter(chat=>!chat.archived));
});

// The one search box's "In messages" (#1551): the Engine's own full-text search of each profile the reader's
// Conversations are on, a few at a time, kept to those Conversations' sessions (lib/conversation-search.mjs). Each
// profile is asked for those sessions alone, however many others' hold the words (`searchSessions`, lib/engine/sessions.mjs).
// The Team chat of each Agent the reader is shown is asked for in the same calls (#5082): which Agents those are is read as the
// reader, now, so one they no longer see is not asked at all (lib/team-chat-search.ts).
// gtmworks keeps none of it (ADR 0033): the words go to the Engine as typed, and only a Conversation's id, the number of the
// message, which its chat opens at, and the Engine's snippet come back to the box, which draws the title and the Agent from its own read. A profile whose Engine
// does not answer leaves `failed` true and the other profiles' hits as they are. A query of fewer than two characters
// searches nothing. Any Member searches their own; the rows are read as them. A failed read of the rows finds nothing of
// theirs, and says so.
// The Conversations they put away (#5304), which the box holds none of as it opens, come with this answer (`away`): the newest
// with the words in their name, and those with a hit. Their sessions are searched only when the others leave room.
// How many profiles are asked at a time: the Engine's one process answers 20 Agents a third sooner three at a time than all at once.
// One that does not answer holds the next back for `heldFor` ms alone, and is still waited for.
const searchedAtOnce=3, heldFor=400;
type BoxMessageSearch={items:{id:string,snippet:string,message?:number}[],team:TeamChatHit[],failed:boolean,older?:boolean,away:BoxConversation[]};
export const searchBoxMessages=withActionLog('searchBoxMessages',async function searchBoxMessages(company:string,q:string):Promise<BoxMessageSearch|null> {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user||!await actionAllowed(db,'searchBoxMessages',company,undefined,user.id)) return null;
 const text=typeof q==='string'?q.trim().slice(0,200):'';
 if([...text].length<2) return {items:[],team:[],failed:false,away:[]};
 const {t}=i18n();
 const [conversations,shown,engine]=await Promise.all([personConversations(db,company,t,{person:user.id}).catch(()=>null),seenAgents(db,company).catch(()=>null),companyEngine(company).catch(()=>null)]);
 const own=(conversations??[]).filter(chat=>!chat.archived&&chat.session&&chat.profile), put=(conversations??[]).filter(chat=>chat.archived);
 const chats=new Set((shown??[]).flatMap(agent=>agent.profile?[agent.profile]:[]));
 const searchIn=async(held:PersonConversation[],chats:ReadonlySet<string>)=>{
  const profiles=[...new Set([...held.flatMap(chat=>chat.profile?[chat.profile]:[]),...chats])];
  const asked:[string,ReturnType<typeof searchSessions>][]=[];
  await inLanes(profiles,searchedAtOnce,async profile=>{
   const sessions=held.flatMap(chat=>chat.profile===profile&&chat.session?[chat.session]:[]);
   const search=engine?.on(profile)?.sessions.search(text,sessions,{chat:chats.has(profile)})??Promise.resolve({state:'unreachable' as const,hits:null});
   asked.push([profile,search]);
   let timer:ReturnType<typeof setTimeout>|undefined; await Promise.race([search,new Promise(done=>{ timer=setTimeout(done,heldFor); })]); clearTimeout(timer);
  });
  return new Map(await Promise.all(asked.map(async([profile,search])=>[profile,await search] as const)));
 };
 const reads=await searchIn(own,chats);
 const [mine,team]=await Promise.all([
  withArchivedHits(ownMessageHits([...reads.values()],own,drawnNumber),put.filter(chat=>chat.session&&chat.profile),async archived=>[...(await searchIn(archived,new Set())).values()],drawnNumber),
  teamChatHits(db,{company,shown:shown??[],reads}),
 ]);
 const said=new Set(mine.items.map(hit=>hit.id)), named=boxed(namedBy(put,text,(chat,words)=>startsWords(chat.title,words))).slice(0,perGroup);
 return {items:mine.items,team:team.items,away:[...named,...boxed(put.filter(chat=>said.has(chat.id)&&!named.some(one=>one.id===chat.id)))],
  failed:mine.failed||team.failed||!conversations||!shown,...(team.older?{older:true}:{})};
});
