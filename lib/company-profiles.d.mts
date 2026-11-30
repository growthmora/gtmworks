import type { SupabaseClient } from '@supabase/supabase-js';
export const leadSoul:string;
export const baselineSoul:string;
export function keepCompanyProfiles(db:SupabaseClient):Promise<{spaces:number,provided:number,attached:number}>;
export function keepLeadSouls(db:SupabaseClient):Promise<{upgraded:number,checked:number,pending:number}>;
export function releaseKeyWaits(db:SupabaseClient,options?:{waiting?:Map<string,number>,now?:()=>number}):Promise<{released:number}>;
