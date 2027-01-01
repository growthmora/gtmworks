import type { supabase } from './supabase';
import type { Paused } from './agent-paused.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;
/** What a Company page reads of its Company for the signed-in Member, in one call (public.company_page_reads, #3672):
 * each part is the rows the reader's own read of it gave, in the shape the database's API answers them. */
export type CompanyPageReads={
 company:string,
 person:string|null,
 members:{person_id:string,role:string,people:{id:string,name:string,photo:string|null}|null}[],
 install_owner:boolean,
 agents:{id:string,connection_id:string,name:string,is_default:boolean,requested_by:string|null,requester_opened_at:string|null}[],
 looks:Record<string,unknown>[],
 faces:Record<string,unknown>[],
 conversations:{id:string,agent_id:string|null,agent_name:string,hermes_session_id:string|null,created_at:string,last_message_at:string|null,pinned_at:string|null,read_at:string|null,snoozed_at:string|null,snoozed_until:string|null}[],
 seen:{agent:string,name:string,connection:string|null,profile:string|null,main:boolean,own:boolean}[],
 team_opened:{agent:string,opened_at:string}[],
 addons_on:string[]|null,
 pauses:Paused[],
 sidebar_view:{view:unknown,revision:number}|null,
 waiting:Record<string,unknown>[],
 done:Record<string,unknown>[],
 questions_done:Record<string,unknown>[],
};

// The reads started for each request's own client (lib/supabase's `supabase`, one per request), by the Company's address.
// Keyed by the client, so a read is found only by the request that asked it, with the reader's own token; nothing is kept
// past the request, and nothing is shared between people.
const started=new WeakMap<object,Map<string,Promise<CompanyPageReads|null>>>();

/** Starts the Company's page reads for this request (#3672), named by its address so they go out beside the sign-in
 * check and the reader's Companies, before either answers. Null when the read failed or the reader is no Member of a
 * Company at that address: each part is then read on its own, as before. */
export function startCompanyPageReads(db:Database,slug:string) {
 let reads=started.get(db);
 if(!reads) started.set(db,reads=new Map());
 let read=reads.get(slug);
 if(!read) {
  read=Promise.resolve(db.rpc('company_page_reads',{s:slug})).then(({data,error})=>!error&&data&&typeof data==='object'&&typeof (data as {company?:unknown}).company==='string'?data as CompanyPageReads:null,()=>null);
  reads.set(slug,read);
 }
 return read;
}

/** The Company's page reads this request started with this client, once its sign-in check has named a person (ADR 0069):
 * nothing of a Member's is handed on before. Null when none was started for that Company, or it failed: the caller reads
 * the part itself. */
export async function companyPageReads(db:Database,company:string|undefined):Promise<CompanyPageReads|null> {
 const reads=company?started.get(db):undefined;
 if(!reads) return null;
 // Loaded only once a page has started its reads: the modules that read through here are loaded without Next too.
 const {signedInUser}=await import('./supabase');
 const {data:{user}}=await signedInUser();
 if(!user) return null;
 for(const read of reads.values()) {
  const found=await read;
  // Read for the person the sign-in check named, and no one else (the client sends whichever token it holds).
  if(found&&found.company===company&&found.person===user.id) return found;
 }
 return null;
}

type Answer<T>={data:T|null,error:{code?:string}|null};
// A part of the Company's page reads read on its own (#3945), by the request's client and the part's name: when those
// reads failed, or none were started (a route handler), every caller of the part in the request shares its one read, as
// they would share the folded one. Nothing is kept past the request.
const parts=new WeakMap<object,Map<string,Promise<Answer<unknown>>>>();
async function partOf<T>(db:Database,company:string,part:keyof CompanyPageReads,read:()=>PromiseLike<Answer<T>>):Promise<Answer<T>> {
 const reads=await companyPageReads(db,company);
 if(reads) return {data:reads[part] as T,error:null};
 let held=parts.get(db);
 if(!held) parts.set(db,held=new Map());
 const key=`${company} ${part}`;
 let answer=held.get(key);
 if(!answer) {
  answer=Promise.resolve(read()).then(({data,error})=>({data,error}),()=>({data:null,error:{code:'unread'}}));
  held.set(key,answer);
 }
 return answer as Promise<Answer<T>>;
}

/** The Company's Members, each with their Role and their face (#3418): from the Company's page reads, else one read of
 * the request's own, which the Company's layout (lib/company-reader) and the sidebar's recent chats (lib/sidebar-chats)
 * share (#3945). */
export const companyMembers=(db:Database,company:string)=>partOf<CompanyPageReads['members']>(db,company,'members',
 ()=>db.from('members').select('person_id,role,people(id,name,photo)').eq('company_id',company).is('removed_at',null) as unknown as PromiseLike<Answer<CompanyPageReads['members']>>);

/** The reader's own kept sidebar view (#3426), with its revision: from the Company's page reads, else one read of the
 * request's own, which the Shell and the sidebar's recent chats share (#3945). */
export const sidebarViewKept=(db:Database,company:string)=>partOf<CompanyPageReads['sidebar_view']>(db,company,'sidebar_view',
 ()=>db.rpc('sidebar_view_kept',{c:company}) as unknown as PromiseLike<Answer<CompanyPageReads['sidebar_view']>>);

/** What is paused of the Company's Agents, for this reader (#5938): from the Company's page reads, else one read of the request's own. */
export const companyPauses=(db:Database,company:string)=>partOf<Paused[]>(db,company,'pauses',
 ()=>db.rpc('company_pauses',{c:company}) as unknown as PromiseLike<Answer<Paused[]>>);
