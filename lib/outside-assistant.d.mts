import type { SupabaseClient } from '@supabase/supabase-js';

export function publicOrigin(): string;
export function protectedResourceMetadata(origin: string): {
  resource: string;
  authorization_servers: string[];
  bearer_methods_supported: string[];
  scopes_supported: string[];
};
export function clientIdOf(token: string): string | null;
export function outsideAssistantGrants(db: SupabaseClient): Promise<{ client: { id: string; name: string }; granted_at: string }[] | null>;
export function revokeOwnOutsideAssistant(db: SupabaseClient, clientId: string): Promise<boolean>;
/** What a tool answers when gtmworks could not read what it must check first. */
export const assistantReadFailed: string;
export function outsideAssistantName(token: string, clientId: string): Promise<string | null>;
export function assistantMarkName(name: unknown): string;
export function assistantMarkWords(text: string): boolean;
export const assistantMarkRefusal: string;
export function outsideAssistantUses(db: SupabaseClient, person: string): Promise<Map<string, string> | null>;
export function companyOutsideAssistants(db: SupabaseClient, company: string): Promise<{ person_id: string; person_name: string; client_id: string; assistant_name: string; granted_at: string; last_used_at: string | null }[] | null>;
export function outsideAssistantRoles(db: SupabaseClient, person: string): Promise<{ role: string; company: string }[] | null>;
