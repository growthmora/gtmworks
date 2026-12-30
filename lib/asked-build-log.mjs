import { createClient } from '@supabase/supabase-js';
import { supabaseSettings } from './supabase-settings.mjs';
import { buildOf } from './asked-build.mjs';

// Who allowed or refused a build an Agent asked for (#5027, ADR 0089), kept in the Activity log once the Engine took the press,
// from a private Conversation (lib/conversation-steer.ts) and from a Team chat (lib/team-chat.ts) alike. Only the server writes
// it: the person was checked there, and no signed-in caller can put a press beside a name. The press stands whether the row is
// kept or not, so the write is tried again a few times, and one that still fails is logged by its Agent, never by the issue.

/** A press whose reply was lost and whose end nobody could read: the Engine may have taken it, so the Activity log, which says only
 * what happened, has no line, and the server's own log says so. @param {{company:string,agent:string|null,allowed:boolean}} press */
export const buildPressUnread=press=>console.error(JSON.stringify({event:'agent_build_press_unread',...press}));

/** @param {{company:string,agent:string,person:string,allowed:boolean,asked:{description?:unknown,command?:unknown},teller:string|null}} press */
export async function logBuildPress({company,agent,person,allowed,asked,teller}) {
 const build=buildOf(asked);
 if(!build) return;
 const server=createClient(supabaseSettings().url,String(process.env.SUPABASE_SERVICE_ROLE_KEY),{auth:{persistSession:false,autoRefreshToken:false}});
 const change=crypto.randomUUID();
 /** @type {string|null} */
 let code=null;
 for(let tried=0;tried<3;tried++) {
  if(tried) await new Promise(resolve=>setTimeout(resolve,200*tried));
  const {error}=await Promise.resolve(server.rpc('log_agent_build',{c:company,agent,person,allowed,repository:build.repository,number:build.number,title:build.title,teller,change})).catch(()=>({error:{code:'unreachable'}}));
  if(!error) return;
  code=error.code||null;
 }
 console.error(JSON.stringify({event:'agent_build_not_logged',company,agent,allowed,code}));
}
