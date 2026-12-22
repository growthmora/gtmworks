import 'server-only';
import type { supabase } from './supabase';
import { companyEngine } from './engine/handle.mjs';
import { spaceOfCompany } from './engine-read-plans.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;
// Each provider whose every account is at the Engine's usage limit, with its reset time, or null when the Engine gave
// none (#3997). Null when the Engine could not be read.
export type ProviderLimits=Record<string,string|null>;

/** @param {Database} db @param {{company:string}} read */
export async function readCompanyProviderLimits(db:Database,{company}:{company:string}):Promise<ProviderLimits|null> {
 const target=await companyEngine(company,{reader:db}).catch(()=>null);
 if(!target) return null;
 // The Company's own profile holds its key and sees the root's sign-ins; the shared space and the root are the fallback
 // when it has no profile of its own or cannot be read.
 const profiles=[...new Set([target.profile??'default',spaceOfCompany(company),'default'])];
 for(const profile of profiles) {
  try {
   const read=await (target.on(profile)?.models.accountLimits()??Promise.resolve(null));
   if(read!==null) return read;
  } catch { /* try the next profile */ }
 }
 return null;
}
