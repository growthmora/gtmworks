import type { SupabaseClient } from '@supabase/supabase-js';
export const archiveKeys:Readonly<{on:'sessions.auto_archive',days:'sessions.auto_archive_days'}>;
export const archiveIntervalKey:'sessions.min_interval_hours';
export const companyArchiveInterval:1;
export const companyArchiveOptions:Readonly<['off','0.5','1','3','7','30']>;
export type ArchiveValues={on:boolean,days:number};
export type AgentArchive={state:'found',own:boolean,on:boolean,days:number}
 |{state:'refused'|'unreachable'|'failed'|'missing',own:boolean,on:null,days:null};
export type ArchiveRefusal='invalid'|'notOwn'|'notAllowed'|'noEngine'|'refused'|'unreachable'|'failed'|'mismatch';
export type CompanyArchiveAgent={agent:string,name:string,value:string|null};
export type CompanyArchive={state:'found',agents:CompanyArchiveAgent[]}
 |{state:'invalid'|'noEngine'|'failed',agents:null};
export type CompanyArchiveOutcome={agent:string,name:string,outcome:'written'|'unchanged'|'refused'|'unreachable'|'failed'};
export function validArchive(archive:unknown):archive is Partial<ArchiveValues>;
export function readAgentArchive(db:SupabaseClient,request:{company:string,agent:string}):Promise<AgentArchive|null>;
export function changeAgentArchive(db:SupabaseClient,request:{company:string,agent:unknown,archive:unknown}):Promise<{state:'written',archive:ArchiveValues}|{state:ArchiveRefusal,archive:null}>;
export function readCompanyArchive(db:SupabaseClient,request:{company:string}):Promise<CompanyArchive>;
export function applyCompanyArchive(db:SupabaseClient,request:{company:string,value:unknown}):Promise<{state:'applied',value:string,agents:CompanyArchiveOutcome[]}|{state:'invalid'|'notAllowed'|'noEngine'|'failed'}>;
