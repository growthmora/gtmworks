import type { SupabaseClient } from '@supabase/supabase-js';
export function cleanUpProfiles(db:SupabaseClient):Promise<{sections:number,copies:number,lines:number,missing:number}>;
