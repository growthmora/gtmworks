import type { SupabaseClient } from '@supabase/supabase-js';
export const archiveKeys:Readonly<{on:'sessions.auto_archive',days:'sessions.auto_archive_days'}>;
export type ArchiveValues={on:boolean,days:number};
export type AgentArchive={state:'found',own:boolean,on:boolean,days:number}
 |{state:'refused'|'unreachable'|'failed'|'missing',own:boolean,on:null,days:null};
export type ArchiveRefusal='invalid'|'notOwn'|'notAllowed'|'noEngine'|'refused'|'unreachable'|'failed'|'mismatch';
export function validArchive(archive:unknown):archive is Partial<ArchiveValues>;
export function readAgentArchive(db:SupabaseClient,request:{company:string,agent:string}):Promise<AgentArchive|null>;
export function changeAgentArchive(db:SupabaseClient,request:{company:string,agent:unknown,archive:unknown}):Promise<{state:'written',archive:ArchiveValues}|{state:ArchiveRefusal,archive:null}>;
