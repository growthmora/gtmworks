import type { SupabaseClient } from '@supabase/supabase-js';
export type LearnedSkill={name:string,description:string};
export type LearningAgent={id:string,name:string,learned:LearnedSkill[]|null};
export type CompanyLearning={state:'found'|'failed',agents:LearningAgent[]|null};
export function readCompanyLearning(db:SupabaseClient,request:{company:string}):Promise<CompanyLearning>;
export function readStoredLearning(db:SupabaseClient,request:{company:string}):Promise<CompanyLearning>;
