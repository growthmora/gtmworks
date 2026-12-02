import type { SupabaseClient } from '@supabase/supabase-js';
export type AdvancedSetting = { key: string; type: string; description: string; choices: string[] | null; value: unknown; shape: 'list' | 'group' | null; held: string | null; editable: boolean };
export type AdvancedCategory = { name: string; settings: AdvancedSetting[] };
export function advancedSettings(read: { schema: { fields?: Record<string, unknown>; category_order?: unknown }; config: Record<string, unknown> }): { categories: AdvancedCategory[]; leftOut: number };
export function readAdvancedSettings(db: SupabaseClient, request: { company: string; agent: unknown }): Promise<{ state: string; categories: AdvancedCategory[] | null; leftOut: number | null }>;
