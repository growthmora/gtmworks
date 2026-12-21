import type { SupabaseClient } from '@supabase/supabase-js';
export function readCompanyEffort(db:SupabaseClient,company:string):Promise<string|null>;
