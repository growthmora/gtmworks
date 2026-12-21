import 'server-only';
import type { supabase } from './supabase';
import { i18n } from './i18n.mjs';
import { personConversations } from './conversation-list';
import { sidebarChats } from './sidebar.mjs';
import { armableRetry, openTurn, tasksDone } from './engine/handle.mjs';

type Db=Awaited<ReturnType<typeof supabase>>;
// One of the sidebar's recent chats: its address, its newest activity, when it was started (#3426), its title and the Agent it is with; whether its
// person pinned it and whether it is unread for them (#1479); and the Turn it has open on the Engine's socket (#1473),
// which a page of it already open follows; and, for an unread one, that its Agent finished its whole to-do list there
// (#1508, B12: "Tasks completed", as the socket holder heard the list, with no Engine call), which stays until it is read;
// and, with no Turn open, the reset of a limit a day or more away its last Turn ended on, held for a press (#2520), so a
// page of it left idle in another tab offers Retry with no reload (#2669).
export type SidebarChat={id:string,at:string,created?:string,title:string,agent?:string,pinned?:boolean,unread?:boolean,turn?:string,tasksDone?:boolean,limited?:number};

// The sidebar's recent chats (#881): the twenty current Conversations of the reader with the newest activity, and every
// pinned or unread one besides (#1479, lib/sidebar.mjs sidebarChats), from their
// rows joined with their Agents' sessions in the Engine (lib/conversation-list.ts), each by its session's title or, with
// none yet, its first words. All conversations holds the rest, and the archived. Null when the read failed (#776): the
// sidebar keeps the list it shows. The Shell draws them (app/shell.tsx), and its poll reads them again (app/api/sidebar),
// since the Shell is drawn once by the Company's layout and a page move draws it no more (#789).
export async function recentChats(db:Db,company:string,person?:string):Promise<SidebarChat[]|null> {
 if(!person) return null;
 const {t}=i18n();
 const all=await personConversations(db,company,t,{person}).catch(()=>null);
 return all&&sidebarChats(all).map(chat=>{ const turn=openTurn(chat.id); const limited=turn?null:armableRetry(chat.id); return {id:chat.id,at:chat.at,created:chat.created,title:chat.title,agent:chat.agent,...(chat.pinned?{pinned:true}:{}),...(chat.unread?{unread:true}:{}),...(turn?{turn}:{}),...(chat.unread&&!turn&&tasksDone(chat.id)?{tasksDone:true}:{}),...(limited!==null?{limited}:{})}; });
}
