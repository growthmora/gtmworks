import type { SupabaseClient } from '@supabase/supabase-js';
export type SettingRead={state:string,value?:unknown,[key:string]:unknown};
export type CompanySetting={log:string|((read:SettingRead,value:unknown)=>[string,unknown,unknown][]),parse:(value:unknown)=>unknown,allowed:(db:SupabaseClient,target:{company:string,engine:unknown,access?:unknown},value:unknown)=>Promise<'yes'|'no'|'unknown'|{state:string,problem?:string}>,read:(on:unknown)=>Promise<SettingRead>,write:(on:unknown,value:unknown,read:SettingRead)=>Promise<{state:string}>};
export type ApplyOutcome='written'|'unchanged'|'refused'|'missing'|'unreachable'|'changed';
export type ApplyAnswer={state:'applied',value:string|number|boolean|null,agents:{agent:string,name:string,outcome:ApplyOutcome}[]}
 |{state:'unknown'|'invalid'|'notAllowed'|'notEnabled'|'noEngine'|'failed'|'held',problem?:string};
export function applyCompanySetting(db:SupabaseClient,request:{company:string,setting:unknown,key?:unknown,value:unknown,access?:unknown,undo?:unknown}):Promise<ApplyAnswer>;
export const applyBodyLimit:number;
