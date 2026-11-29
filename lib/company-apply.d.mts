import type { SupabaseClient } from '@supabase/supabase-js';
export type SettingRead={state:string,value?:string|null,[key:string]:unknown};
export type CompanySetting={log:string|((read:SettingRead,value:string|null)=>[string,unknown,unknown][]),parse:(value:unknown)=>string|null|undefined,allowed:(db:SupabaseClient,target:{company:string,engine:unknown,access?:unknown},value:string|null)=>Promise<'yes'|'no'|'unknown'>,read:(on:unknown)=>Promise<SettingRead>,write:(on:unknown,value:string|null,read:SettingRead)=>Promise<{state:string}>};
export type ApplyOutcome='written'|'unchanged'|'refused'|'unreachable';
export type ApplyAnswer={state:'applied',value:string|null,agents:{agent:string,name:string,outcome:ApplyOutcome}[]}|{state:'unknown'|'invalid'|'notAllowed'|'notEnabled'|'noEngine'|'failed'};
export function applyCompanySetting(db:SupabaseClient,request:{company:string,setting:unknown,value:unknown,access?:unknown}):Promise<ApplyAnswer>;
