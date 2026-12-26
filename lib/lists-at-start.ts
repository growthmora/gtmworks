import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { readCompanyLists } from './conversation-list';
import { supabaseSettings } from './supabase-settings.mjs';

// As the web process that holds the install's state starts, it reads what every page's sidebar shows of each Company's
// Conversations (#4510), so the first person to open a page after an update waits for none of it (lib/conversation-list.ts
// readCompanyLists). A page process opens nothing at its start (lib/web-role.mjs), so it reads them as it takes over, before
// any visitor is sent to it (#5321). With its own service-role client, as the Turns are taken up again
// (lib/conversation-turns-resume.mjs), and again a little later while an Engine or the database does not answer: an install's
// Engine may start after gtmworks does.
const tries=[0,15000,60000];
const companyPage=500;
type Db=Parameters<typeof readCompanyLists>[0];

/** @returns the Companies some of whose lists were not read. */
export async function readLists(db:Db,companies?:string[]):Promise<string[]> {
 const all=companies??[];
 for(let from=0;!companies;from+=companyPage) {
  const {data,error}=await db.from('companies').select('id').order('id').range(from,from+companyPage-1);
  if(error) throw new Error(error.message);
  all.push(...data.map((row:{id:string})=>row.id));
  if(data.length<companyPage) break;
 }
 const unread:string[]=[];
 for(const company of all) if(!await readCompanyLists(db,company).catch(()=>false)) unread.push(company);
 return unread;
}

/** A page process leaves its reader where the takeover finds it: `lib/takeover.mjs` runs outside Next's build, this inside. */
export function leaveListsForTakeover() { (globalThis as {[key:symbol]:unknown})[Symbol.for('gtmworks.listsAtTakeover')]=readListsAtStart; }

export function readListsAtStart() {
 const url=supabaseSettings().url, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key) return;
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}) as unknown as Db;
 const attempt=(at:number,companies?:string[])=>{
  if(at>=tries.length) return;
  setTimeout(()=>{ readLists(db,companies).then(unread=>{ if(unread.length) attempt(at+1,unread); },()=>attempt(at+1,companies)); },tries[at]).unref?.();
 };
 attempt(0);
}
