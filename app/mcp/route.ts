import { NextRequest } from 'next/server';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { personOf } from '@/lib/cookie-session.mjs';
import { permitted, routePermission } from '@/lib/route-permissions.mjs';
import { clientIdOf, publicOrigin } from '@/lib/outside-assistant.mjs';

// The Outside assistant's door (ADR 0051, #2134): a Streamable HTTP MCP server in the web server process. A client reaches
// it with the bearer token Supabase Auth issued it; the token names the person, and every tool reads with that person's
// own database client, so membership, Role and row-level security apply as they do in the browser. A revoked grant has
// its session deleted by Supabase Auth, so the next call is refused with the OAuth error that makes a client sign in again.
const file = 'app/mcp/route.ts';

export const GET = handle;
export const POST = handle;
export const DELETE = handle;

/** @param {NextRequest} request */
async function handle(request: NextRequest) {
 const token = bearer(request);
 if (!token) return challenge(request);
 const signer = await personOf(token);
 if (!signer) return challenge(request, true);
 const clientId = clientIdOf(token);
 if (!clientId) return challenge(request, true);
 if (await routePermission(signer.db, file, request.method, undefined, signer.person) !== 'allowed') return challenge(request, true);
 // The connection lives 30 days from its OAuth session's start (ADR 0051): an older session signs in again, as a revoked
 // one does. Auth keeps the session and its start; gtmworks reads it as the person, with no OAuth data of its own.
 const started = await signer.db.rpc('outside_assistant_started');
 const began = Date.parse(String(started.data ?? ''));
 if (started.error || !Number.isFinite(began) || Date.now() - began > 30 * 24 * 60 * 60 * 1000) return challenge(request, true);
 // When this assistant last acted, for the person's account page. A failed write never refuses the call.
 const { error: useError } = await signer.db.from('outside_assistant_uses')
  .upsert({ person_id: signer.person, client_id: clientId, last_used_at: new Date().toISOString() }, { onConflict: 'person_id,client_id' });
 if (useError) console.error('MCP: the assistant\'s last use was not kept:', useError.message || 'unknown error');
 const server = new McpServer({ name: 'gtmworks', version: process.env.GTMWORKS_VERSION || 'source' });
 server.registerTool('list_companies', {
  description: 'List the Companies this person belongs to in gtmworks, each with the slug other tools name.',
  inputSchema: {},
 }, async () => {
  const { data, error } = await signer.db.from('companies').select('slug,name').order('name');
  if (error) return failure('The Companies could not be read. Try again.');
  return text({ companies: data || [] });
 });
 server.registerTool('list_agents', {
  description: 'List the Agents this person can see in one Company, each with its name and speciality.',
  inputSchema: { company: z.string().min(1).describe('The Company slug from list_companies.') },
 }, async ({ company }) => {
  const { data: found, error: findError } = await signer.db.from('companies').select('id').eq('slug', company).maybeSingle();
  if (findError) return failure('The Company could not be read. Try again.');
  if (!found) return failure('That Company was not found, or this person is not a Member of it.');
  if (!await permitted(signer.db, 'viewer', found.id, signer.person)) return failure('This person is not a Member of that Company.');
  const { data, error } = await signer.db.from('hermes_agents').select('name,speciality').eq('company_id', found.id).order('name');
  if (error) return failure('The Agents could not be read. Try again.');
  return text({ agents: data || [] });
 });
 const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
 await server.connect(transport);
 return transport.handleRequest(request);
}

/** @param {NextRequest} request @returns {string|null} */
function bearer(request: NextRequest) {
 const match = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') || '');
 return match?.[1]?.trim() || null;
}

/** The OAuth refusal a client reads to sign in again: RFC 9728's metadata names where the sign-in lives. */
function challenge(request: NextRequest, invalid = false) {
 const metadata = `${publicOrigin()}/.well-known/oauth-protected-resource`;
 const value = `Bearer ${invalid ? 'error="invalid_token", ' : ''}resource_metadata="${metadata}"`;
 return new Response(JSON.stringify({ error: invalid ? 'invalid_token' : 'unauthorized' }), {
  status: 401,
  headers: { 'WWW-Authenticate': value, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
 });
}

/** @param {unknown} body */
const text = (body: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(body) }] });
/** @param {string} message */
const failure = (message: string) => ({ content: [{ type: 'text' as const, text: message }], isError: true as const });
