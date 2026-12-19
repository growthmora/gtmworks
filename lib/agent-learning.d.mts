import type { SupabaseClient } from '@supabase/supabase-js';
import type { LearningStep } from './engine.mjs';
export type CuratorView={enabled:boolean,paused:boolean,intervalHours:number|null,lastRunAt:string|null,staleAfterDays:number|null,archiveAfterDays:number|null};
export type AgentLearning={state:'found',own:boolean,journey:LearningStep[]|null,curator:CuratorView|null}|{state:'invalid'|'missing'|'noEngine'};
export type CuratorAction='pause'|'resume'|'run';
export declare const curatorActions:readonly CuratorAction[];
export declare function readAgentLearning(db:SupabaseClient,request:{company:unknown,agent:unknown}):Promise<AgentLearning>;
export declare function changeAgentCurator(db:SupabaseClient,request:{company:unknown,agent:unknown,action:unknown}):Promise<{state:'paused'|'resumed'|'started'|'invalid'|'notOwn'|'notAllowed'|'noEngine'|'refused'|'unreachable'|'failed'}>;
