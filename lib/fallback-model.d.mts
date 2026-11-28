import type { SupabaseClient } from '@supabase/supabase-js';
type Choice={provider:string,model:string};
export function fallbackPair(value:unknown):Choice|null;
export function chainFor(choice:Choice|null):Choice[];
export function chainText(chain:Choice[]):string|null;
export function heldFallbackModel(on:unknown):Promise<{state:string,value?:string|null,legacy?:boolean}>;
export const fallbackModelSetting:import('./company-apply.mjs').CompanySetting;
export function logFallbackMove(db:SupabaseClient,closed:{company:string|null|undefined,run:string,result:import('./engine.mjs').RunState,engine:{models:()=>Promise<import('./engine.mjs').AgentModels>,fallbackChain:()=>Promise<{state:string,chain:Choice[]|null}>}}):Promise<boolean>;
