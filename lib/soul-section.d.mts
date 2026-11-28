import type { SupabaseClient } from '@supabase/supabase-js';
export function engineProfiles(db:SupabaseClient):Promise<{company:string,profile:string}[]>;
export function keepSoulSections(db:SupabaseClient,options?:{memory?:{marks:Set<string>,drift:number},health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>,now?:()=>number}):Promise<{written:number}>;
