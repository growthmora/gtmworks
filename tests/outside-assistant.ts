import { createHash, randomBytes } from 'node:crypto';
import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { originOf } from './lane.mjs';
import { signIn } from './sign-in';

// The Outside assistant's sign-in (#2134, ADR 0051), shared by the two specs that prove it: the lane's own address for
// /mcp, the consent screen and Supabase Auth's discovery, registration and tokens, as an install's (#3814): the lane's
// gateway serves Auth's /auth/v1, and its Auth names that address as its issuer (scripts/local-db.sh).
export const outsideAssistantOrigin = originOf();
export const outsideAssistantAuth = `${outsideAssistantOrigin}/auth/v1`;
export const outsideAssistantRedirect = `${outsideAssistantOrigin}/oauth/callback`;

/** A PKCE verifier and the S256 challenge the authorize request carries. */
export function pkce() {
 const verifier = randomBytes(32).toString('base64url');
 return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

/** Register a public client through Supabase Auth's dynamic registration, as an MCP client does. */
export async function registerOutsideAssistant(request: APIRequestContext, name = 'Claude') {
 const response = await request.post(`${outsideAssistantAuth}/oauth/clients/register`, {
  data: { client_name: name, redirect_uris: [outsideAssistantRedirect], token_endpoint_auth_method: 'none' },
 });
 expect(response.status()).toBe(201);
 return (await response.json()).client_id as string;
}

/** The authorization request that sends the browser to gtmworks's consent screen. */
export function authorizeOutsideAssistant(clientId: string, challenge: string, state = 'outside-assistant') {
 const query = new URLSearchParams({
  response_type: 'code', client_id: clientId, redirect_uri: outsideAssistantRedirect,
  code_challenge: challenge, code_challenge_method: 'S256', state, scope: 'email',
 });
 return `${outsideAssistantAuth}/oauth/authorize?${query}`;
}

/** Sign in on the consent screen and press Approve; the code the client's redirect carried. */
async function approveOutsideAssistant(page: Page, email: string, url: string) {
 await signIn(page, email, url);
 await expect(page).toHaveURL(/\/oauth\/consent\?authorization_id=/);
 await page.getByRole('button', { name: 'Approve' }).click();
 await page.waitForURL(new RegExp(`^${outsideAssistantRedirect.replaceAll('.', '\\.')}\\?`));
 return new URL(page.url()).searchParams.get('code') || '';
}

/** Exchange the code for the assistant's access and refresh tokens. */
export async function exchangeOutsideAssistant(request: APIRequestContext, clientId: string, verifier: string, code: string) {
 const response = await request.post(`${outsideAssistantAuth}/oauth/token`, {
  form: { grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: outsideAssistantRedirect, code_verifier: verifier },
 });
 expect(response.status()).toBe(200);
 return await response.json() as { access_token: string; refresh_token: string; expires_in: number };
}

/** A real MCP client connected to the lane's /mcp with the assistant's token. */
export async function connectOutsideAssistant(token: string) {
 const transport = new StreamableHTTPClientTransport(new URL(`${outsideAssistantOrigin}/mcp`), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
 });
 const client = new Client({ name: 'gtmworks-test', version: '1.0.0' });
 await client.connect(transport);
 return client;
}

/** The whole sign-in for one person: register, PKCE, consent approve, and the tokens. The context stays open for the
 * account page or another request; the caller closes it. */
export async function outsideAssistantTokens(browser: Browser, email: string, name = 'Claude') {
 const context = await browser.newContext();
 const page = await context.newPage();
 const request = context.request;
 const clientId = await registerOutsideAssistant(request, name);
 const { verifier, challenge } = pkce();
 const code = await approveOutsideAssistant(page, email, authorizeOutsideAssistant(clientId, challenge));
 const tokens = await exchangeOutsideAssistant(request, clientId, verifier, code);
 return { clientId, verifier, tokens, context, page };
}
