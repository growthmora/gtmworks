import type { SupabaseClient } from '@supabase/supabase-js';
export function engineProfiles(db:SupabaseClient):Promise<{company:string,profile:string}[]>;
export function engineAgentNames(db:SupabaseClient):Promise<Map<string,string>>;
