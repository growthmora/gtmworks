import type { SupabaseClient } from '@supabase/supabase-js';
export function readAgentPresence(db:SupabaseClient,request:{company:string}):Promise<{state:'found',missing:string[]}|{state:'unread',missing:[]}>;
