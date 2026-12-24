import { createClient } from '@supabase/supabase-js';
import { companyEngine } from './engine/handle.mjs';
import { supabaseSettings } from './supabase-settings.mjs';

// When this process of gtmworks starts again (an update, a crash; #1486, ADR 0046 item 2), the Turns that ran on the
// Engine's socket go on there: the holder of the process before is gone, and this one holds nothing of them. For each
// Company (every Company's private Conversations run on the socket since #1511), its Engine is asked which stored sessions run a Turn now
// (session.active_list), and each Conversation on one of them (conversations_of_sessions, #4650) is resumed and played back from its
// start (lib/engine/turns.mjs recoverTurns), so its page and the sidebar show it working and its reader sees it whole.
// gtmworks keeps nothing of which Turn ran: the Engine says it. A Company whose Engine is not known or does not answer
// is asked again a little later, and a Conversation's page resumes its own Turn when it reads it (app/api/conversation-live).
const companyPage=500;
/** @param {any} db the server's own database client @returns {Promise<{resumed:number,unread:number}>} */
export async function resumeConversationTurns(db) {
 const done={resumed:0,unread:0};
 // Every Company, a page at a time in id order: one read answers at most the server's row limit.
 const companies=[];
 for(let from=0;;from+=companyPage) {
  const {data:page,error}=await db.from('companies').select('id').order('id').range(from,from+companyPage-1);
  if(error) throw new Error(error.message);
  companies.push(...(page??[]));
  if((page??[]).length<companyPage) break;
 }
 for(const {id:company} of companies) {
  const engine=await companyEngine(company);
  const root=engine?.on('default');
  // An Engine not yet known (an install's may come up after gtmworks does) is asked again on the next try.
  if(!root) { done.unread++; continue; }
  const running=await root.turns.running();
  if(!running) { done.unread++; continue; }
  if(!running.size) continue;
  // The table refuses the server's own client, so the database answers for the sessions named. A refusal is said in the log,
  // with its code: nobody else sees that these Turns are not followed.
  const {data:rows,error:unread}=await db.rpc('conversations_of_sessions',{c:company,sessions:[...running]});
  if(unread) { console.error('Conversation Turns not resumed: their Conversations were not read:',unread.code||'no code',unread.message); done.unread++; continue; }
  for(const row of rows??[]) {
   const on=engine.on(row.profile);
   if(!on) continue;
   // One not followed now (the Engine did not answer its resume) is asked again on the next try.
   if(await on.turns.recover({conversation:row.conversation,session:row.session,of:{company,agent:row.agent}})) done.resumed++;
   else done.unread++;
  }
 }
 return done;
}

// The sweep this process runs as it starts (instrumentation.ts), with its own service-role client: again a little later
// while an Engine or the database did not answer, as an install's Engine may start after gtmworks does.
const tries=[0,15000,60000];
export function resumeTurnsAtStart() {
 const url=supabaseSettings().url, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key) return;
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const attempt=(/** @type {number} */ at)=>{
  if(at>=tries.length) return;
  const timer=setTimeout(()=>{
   resumeConversationTurns(db).then(done=>{ if(done.unread) attempt(at+1); },error=>{ console.error('Conversation Turns not resumed:',error instanceof Error?error.message:error); attempt(at+1); });
  },tries[at]);
  timer.unref?.();
 };
 attempt(0);
}
