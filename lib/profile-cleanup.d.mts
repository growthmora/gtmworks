import type { SupabaseClient } from '@supabase/supabase-js';
export function cleanUpProfiles(db:SupabaseClient,options?:{waitMs?:number,now?:()=>number,pause?:(ms:number)=>Promise<void>}):Promise<{sections:number,copies:number,lines:number,released:number,missing:number,pending:number}>;
