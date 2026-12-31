import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { conversationPage, type ConversationPage, type ConversationTab } from '@/lib/all-conversations';
import { companyAgents } from '@/lib/sidebar.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { formerMembers } from '@/lib/former-members';
import type { ScreenRead } from '@/lib/screen-read';

export type ConversationsScreen={
 company:string,tab:ConversationTab,
 /** The list's first page with its counts; null when it could not be read, which the screen says in the list's place. */
 first:ConversationPage|null,
 /** Whom an Administrator may choose; null for any other Role. */
 people:{id:string,name:string,photo:string|null,former?:boolean}[]|null,
 /** The main Agent, for a writer's import; null when there is none to offer. */
 lead:{id:string,name:string}|null,
};

/** All that All conversations is drawn from, with the values of its address. */
export async function conversationsScreen({slug,tab:asked}:{slug:string,tab?:string}):Promise<ScreenRead<ConversationsScreen>> {
 const tab:ConversationTab=asked==='archived'||asked==='both'?asked:'current';
 const [db,reader]=await Promise.all([supabase(),companyReader(slug)]);
 if(!reader) return {kind:'go',to:`/sign-in?next=${encodeURIComponent(`/c/${slug}/conversations${tab==='current'?'':`?tab=${tab}`}`)}`};
 const {company,role,user}=reader;
 if(reader.removed) return {kind:'go',to:removedHref(reader.removed)};
 if(!company||!role) return {kind:'missing'};
 // The list and its counts are one read: a second read could land after the Engine's archived mark and disagree with it
 // (#1636).
 const admin=roleAtLeast(role,'owner');
 const [first,agents,former]=await Promise.all([conversationPage(db,company.id,{tab},i18n().t,{person:user.id,admin}),reader.canWrite?companyAgents(db,company.id):[],admin?formerMembers(db,company.id):[]]);
 // Those who left are offered after the Members: their Conversations stay.
 const here=new Set(reader.faces.map(face=>face.id));
 const people=admin?[...reader.people,...former.filter(one=>!here.has(one.id)).map(one=>({...one,photo:null,former:true}))]:null;
 const lead=(agents as {id:string,name:string,is_default?:boolean}[]).find(agent=>agent.is_default);
 return {kind:'screen',person:user.id,data:{company:company.id,tab,first,people,lead:lead?{id:lead.id,name:lead.name}:null}};
}
