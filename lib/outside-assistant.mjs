import { appUrl } from './app-origin.mjs';
import { roleOrder } from './member-roles.mjs';
import { supabaseSettings } from './supabase-settings.mjs';
import { isUuid } from './uuid.mjs';
import { compareNames } from './arabic-search.mjs';

// An Outside assistant (ADR 0051): a client that signs in to gtmworks and acts as the person. Its grant and its client
// stay in Supabase Auth's own schema; gtmworks keeps only when it last acted, and the screens that name it. This module
// is the one place that reads the OAuth server's address, the metadata a client finds it by, and the person's grants.

/** The install's public origin: APP_ORIGIN, the one place the app learns its own address (lib/app-origin.mjs).
 * @returns {string} */
export function publicOrigin() {
 return appUrl('/').origin;
}

/** Supabase Auth's public authorization server, which the protected resource metadata names: the install serves it on its
 * own address at /auth/v1, and the local stack on its own API address. It is the issuer every token Auth signs names
 * (GOTRUE_JWT_ISSUER, docker-compose.install.yml), which a page's sign-in check holds a token to (lib/session-token.mjs).
 * @returns {string} */
export function authorizationServerUrl() {
 const api = (process.env.SUPABASE_PUBLIC_URL || supabaseSettings().url || '').replace(/\/+$/, '');
 return `${api}/auth/v1`;
}

/** RFC 9728's protected resource metadata, at the well-known paths a client builds from the /mcp address (#2134).
 * @param {string} origin @returns {{resource:string,authorization_servers:string[],bearer_methods_supported:string[],scopes_supported:string[]}} */
export function protectedResourceMetadata(origin) {
 return {
  resource: `${origin}/mcp`,
  authorization_servers: [authorizationServerUrl()],
  bearer_methods_supported: ['header'],
  scopes_supported: ['email'],
 };
}

/** The OAuth client an access token was issued to, from its signed claims: personOf has already had Auth verify the token,
 * so this only names the assistant it acts for. @param {string} token @returns {string|null} */
export function clientIdOf(token) {
 try {
  const payload = JSON.parse(Buffer.from(String(token).split('.')[1] || '', 'base64url').toString('utf8'));
  return isUuid(payload?.client_id) ? payload.client_id : null;
 } catch { return null; }
}

/** The person's active Outside assistants, newest grant last; null when the auth server could not be asked.
 * @param {import('@supabase/supabase-js').SupabaseClient} db @returns {Promise<{client:{id:string,name:string},granted_at:string}[]|null>} */
export async function outsideAssistantGrants(db) {
 const { data, error } = await db.auth.oauth.listGrants();
 if (error) return null;
 return (data || []).map(grant => ({ client: { id: grant.client.id, name: grant.client.name }, granted_at: grant.granted_at }));
}

/** Ends the signed-in person's own grant for one Outside assistant, the one rule under the account page's Revoke and the Plan
 * board's Applications (#2134, #2584): Supabase Auth's own call deletes the assistant's sessions and refresh tokens, so its
 * very next /mcp call is refused, and gtmworks's last-use row goes with it, so a new grant starts fresh, and the questions it left for the
 * person close (#5561). The auth server
 * keeps the call to the person's own grants. @param {import('@supabase/supabase-js').SupabaseClient} db @param {string} clientId
 * @returns {Promise<boolean>} whether the grant was ended */
export async function revokeOwnOutsideAssistant(db, clientId) {
 if (!isUuid(clientId)) return false;
 const { data: { user } } = await db.auth.getUser();
 if (!user) return false;
 const { error } = await db.auth.oauth.revokeGrant({ clientId });
 if (error) return false;
 // Asked once more when it fails: the grant is ended by now, so a second press on Revoke would never come here.
 const forget = () => db.rpc('forget_outside_assistant', { client: clientId });
 let { error: forgetError } = await forget(); if (forgetError) ({ error: forgetError } = await forget());
 if (forgetError) console.error('Outside assistant: its last use was not forgotten and its questions not closed:', forgetError.message || 'unknown error');
 return true;
}

/** What a tool answers when gtmworks could not read what it must check first: never "not found" or a Role, which would be
 * untrue. Thrown, since the MCP server answers a thrown error's words as the tool's own refusal. */
export const assistantReadFailed = 'gtmworks could not check that just now, so nothing was done. Try again in a moment.';

/** The name of the assistant a token was issued to, read with the token itself from Supabase Auth's own grants: /mcp holds
 * no cookie session for auth-js to read them by, and the name is the OAuth client's. Null when the grant was revoked; an
 * auth server that could not be asked throws the refusal a tool answers (assistantReadFailed).
 * @param {string} token @param {string} clientId @returns {Promise<string|null>} */
export async function outsideAssistantName(token, clientId) {
 const response = await fetch(`${authorizationServerUrl()}/user/oauth/grants`, {
  headers: { apikey: supabaseSettings().anonKey, authorization: `Bearer ${token}` },
  cache: 'no-store',
 }).catch(() => null);
 if (!response || response.status >= 500 || response.status === 429) throw new Error(assistantReadFailed);
 if (!response.ok) return null;
 try {
  const grants = await response.json();
  const grant = Array.isArray(grants) ? grants.find(grant => grant?.client?.id === clientId) : null;
  return typeof grant?.client?.name === 'string' ? grant.client.name : null;
 } catch { return null; }
}

// The mark a Turn sent from an Outside assistant carries (#2135) is read by the OAuth server's screens and by the browser's
// thread and titles alike, so its one rule lives in a pure module this one hands on. Only what the OAuth server needs is
// re-exported from here: the thread and the titles import the pure module directly.
export { assistantMarkName, assistantMarkRefusal, assistantMarkWords } from './outside-assistant-mark.mjs';

/** When each of the person's assistants last acted, by client id; null when unread.
 * @param {import('@supabase/supabase-js').SupabaseClient} db @param {string} person @returns {Promise<Map<string,string>|null>} */
export async function outsideAssistantUses(db, person) {
 const { data, error } = await db.from('outside_assistant_uses').select('client_id,last_used_at').eq('person_id', person);
 if (error) return null;
 return new Map((data || []).map(row => [row.client_id, row.last_used_at]));
}

/** Every active Member's Outside assistants in one Company, as company_outside_assistants reads them for its
 * Administrator (that function refuses anyone else); null when unread.
 * @param {import('@supabase/supabase-js').SupabaseClient} db @param {string} company
 * @returns {Promise<{person_id:string,person_name:string,client_id:string,assistant_name:string,granted_at:string,last_used_at:string|null}[]|null>} */
export async function companyOutsideAssistants(db, company) {
 const { data, error } = await db.rpc('company_outside_assistants', { c: company });
 if (error) return null;
 return data || [];
}

/** The person's Companies and their Role in each, for the consent screen; null when unread.
 * @param {import('@supabase/supabase-js').SupabaseClient} db @param {string} person @returns {Promise<{role:string,company:string}[]|null>} */
export async function outsideAssistantRoles(db, person) {
 const { data, error } = await db.from('members').select('role,companies(name)').eq('person_id', person).is('removed_at', null);
 if (error) return null;
 return (data || [])
  .map(row => ({ role: String(row.role), company: row.companies?.name || '' }))
  .sort((a, b) => roleOrder.indexOf(b.role) - roleOrder.indexOf(a.role) || compareNames(a.company,b.company));
}
