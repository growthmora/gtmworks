import type { SupabaseClient } from '@supabase/supabase-js';
export type AgentAbout={state:'found'|'missing'|'refused'|'unreachable'|'failed',own:boolean,displayName:string|null,description:string,descriptionAuto:boolean,botTitle:string|null};
type Refusal='invalid'|'notOwn'|'notAllowed'|'noEngine'|'refused'|'unreachable'|'failed';
export function readAgentAbout(db:SupabaseClient,request:{company:string,agent:string}):Promise<AgentAbout|null>;
export type AgentAbouts={state:'found'|'unread',abouts:Record<string,string>};
export function readAgentAbouts(db:SupabaseClient,request:{company:string}):Promise<AgentAbouts>;
export function changeAgentAbout(db:SupabaseClient,request:{company:string;agent:unknown,description:unknown,was?:string}):Promise<{state:'written'|'changed',description:string}|{state:Refusal,description:null}>;
