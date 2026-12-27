import { createClient } from '@supabase/supabase-js';
import { supabaseSettings } from './supabase-settings.mjs';

// Who saved a sign-in for the Company's Agents, from which Agent's box and for which site (#5402, ADR 0098), kept in the Activity log
// once the Engine took it. Only the server writes it: the Administrator was checked there (lib/sign-in-box.ts). Neither what was
// typed nor its name comes here. The sign-in stands whether the row is kept or not, so the write is tried again a few times, and
// one that still fails is logged by its Agent alone.

/** @param {{company:string,agent:string,person:string,site:string}} saved */
export async function logSignInSaved({company,agent,person,site}) {
 const server=createClient(supabaseSettings().url,String(process.env.SUPABASE_SERVICE_ROLE_KEY),{auth:{persistSession:false,autoRefreshToken:false}});
 const change=crypto.randomUUID();
 /** @type {string|null} */
 let code=null;
 for(let tried=0;tried<3;tried++) {
  if(tried) await new Promise(resolve=>setTimeout(resolve,200*tried));
  const {error}=await Promise.resolve(server.rpc('log_sign_in_saved',{c:company,agent,person,site,change})).catch(()=>({error:{code:'unreachable'}}));
  if(!error) return;
  code=error.code||null;
 }
 console.error(JSON.stringify({event:'sign_in_saved_not_logged',company,agent,code}));
}
