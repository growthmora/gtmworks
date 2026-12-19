import type { SupabaseClient } from '@supabase/supabase-js';
import type { MemoryProviderFields, MemoryProviderState } from './engine.mjs';
export declare const memoryKeys:Readonly<{on:string,peopleOn:string,limit:string,peopleLimit:string,nudge:string}>;
// How an Agent's memory works, each null when the Engine could not answer it (#3707).
export type MemoryWorks={on:boolean|null,peopleOn:boolean|null,limit:number|null,peopleLimit:number|null,nudge:number|null};
export type MemoryProviders={active:string,providers:{name:string,description:string,status:MemoryProviderState}[]};
export type AgentMemorySettings={state:'found',own:boolean,settings:MemoryWorks|null,provider:MemoryProviders|null}|{state:'invalid'|'missing'|'noEngine'};
export type MemoryProviderChangeState='chosen'|'invalid'|'notOwn'|'notAllowed'|'noEngine'|'refused'|'unreachable'|'failed';
export declare function readAgentMemorySettings(db:SupabaseClient,request:{company:unknown,agent:unknown}):Promise<AgentMemorySettings>;
export declare function readAgentMemoryProvider(db:SupabaseClient,request:{company:unknown,agent:unknown,provider:unknown}):Promise<MemoryProviderFields|{state:'invalid'|'missing'|'noEngine'}>;
export declare function validProviderValues(values:unknown):boolean;
export declare function changeAgentMemoryProvider(db:SupabaseClient,request:{company:unknown,agent:unknown,provider:unknown,values?:unknown}):Promise<{state:'chosen',active:string}|{state:Exclude<MemoryProviderChangeState,'chosen'>}>;
