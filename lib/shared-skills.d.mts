import type { SupabaseClient } from '@supabase/supabase-js';
export const sharedSkillNames:string[];
export function keepSharedSkills(db:SupabaseClient,options?:{memory?:{marks:Map<string,string>,drift:number},health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>,now?:()=>number}):Promise<{made:number,written:number,shared:number}>;
export function releaseTeamLessons(db:SupabaseClient,options?:{released?:Set<string>,health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>}):Promise<{released:number}>;
