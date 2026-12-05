import type { SupabaseClient } from '@supabase/supabase-js';
export type CompanySkillPage = {
  state: 'found' | 'absent' | 'refused' | 'unreachable' | 'failed',
  agent: { id: string, name: string, own: boolean },
  skill: string,
  content: string | null,
};
export function readCompanySkillPage(db: SupabaseClient, request: {
  company: string,
  agent: string,
  name: string,
  person: string,
}): Promise<CompanySkillPage | null>;
