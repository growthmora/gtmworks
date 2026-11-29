import type { SupabaseClient } from '@supabase/supabase-js';
export function cleanUpProfiles(db:SupabaseClient,options?:{lanes?:number}):Promise<{sections:number,copies:number,lines:number,missing:number}>;
