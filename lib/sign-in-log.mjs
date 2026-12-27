import { createClient } from '@supabase/supabase-js';
import { supabaseSettings } from './supabase-settings.mjs';

// Who saved a sign-in for the Company's Agents, from which Agent's box and for which site (#5402, ADR 0098), and who added, changed or
// removed one in Settings (#5403), kept in the Activity log once the Engine did it. Only the server writes it: the Administrator was
// checked there (lib/sign-in-box.ts, lib/saved-sign-ins.mjs). Neither what was typed nor its name comes here. The act stands whether the
// row is kept or not, so the write is tried again a few times, and one that still fails is logged without the site.

/** @param {string} write the database function @param {{c:string,person:string,site:string}&Record<string,string>} row @param {Record<string,string>} said what the log line may name */
async function writeRow(write,row,said) {
 const server=createClient(supabaseSettings().url,String(process.env.SUPABASE_SERVICE_ROLE_KEY),{auth:{persistSession:false,autoRefreshToken:false}});
 const change=crypto.randomUUID();
 /** @type {string|null} */
 let code=null;
 for(let tried=0;tried<3;tried++) {
  if(tried) await new Promise(resolve=>setTimeout(resolve,200*tried));
  const {error}=await Promise.resolve(server.rpc(write,{...row,change})).catch(()=>({error:{code:'unreachable'}}));
  if(!error) return;
  code=error.code||null;
 }
 console.error(JSON.stringify({...said,code}));
}
/** @param {{company:string,agent:string,person:string,site:string}} saved */
export const logSignInSaved=({company,agent,person,site})=>writeRow('log_sign_in_saved',{c:company,agent,person,site},{event:'sign_in_saved_not_logged',company,agent});
/** @param {{company:string,person:string,act:'added'|'changed'|'removed',site:string}} done */
export const logSignInChange=({company,person,act,site})=>writeRow('log_sign_in_change',{c:company,person,act,site},{event:'sign_in_change_not_logged',company,act});
