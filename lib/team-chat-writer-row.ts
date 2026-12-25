import { after } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabaseConfig } from './supabase-config';
import { recordTeamChatWriter } from './team-chat';

/** Who wrote a Team chat's message, kept once its Run is answered: a message typed (app/api/team-chat) and a Skill or a command
 * that wrote one (app/api/team-chat-commands, #4476). The row waits for the Engine's delivery id, which a Run queued behind
 * another turn answers only when its turn starts, so it is written after the route's answer and the send is not held for the
 * model. A row never written shows the message as a Member's, with no name. The write keeps the sender's own session: the
 * request's cookie client is not read after its answer, so the access token is taken now and given to a client of its own. */
export async function keepWriterAfter(db:SupabaseClient,engine:Parameters<typeof recordTeamChatWriter>[1],sent:{company:string,agent:string,run:string}) {
 const {data:{session}}=await db.auth.getSession();
 const token=session?.access_token;
 const writer=token?createClient(supabaseConfig.url,supabaseConfig.anonKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:`Bearer ${token}`}}}):db;
 after(()=>recordTeamChatWriter(writer,engine,sent).catch(()=>{}));
}
