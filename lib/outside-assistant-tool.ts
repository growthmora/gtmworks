import type { personOf } from '@/lib/cookie-session.mjs';

// What every tool of the Outside assistant's door shares (ADR 0051, #2134): the person's own database client, the answer
// shapes an MCP client reads, and the Company a slug names. Each tool group (app/mcp/route.ts, lib/outside-assistant-cards.ts)
// builds its own tools on these; none holds a rule of its own that the browser's modules do not.
export type PersonDb = NonNullable<Awaited<ReturnType<typeof personOf>>>['db'];

export const companyNotFound = 'That Company was not found, or this person is not a Member of it.';

/** @param {unknown} body */
export const text = (body: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(body) }] });
/** @param {string} message */
export const failure = (message: string) => ({ content: [{ type: 'text' as const, text: message }], isError: true as const });

/** The Company a slug names, read as the person the token names; null when they are not a Member of it. */
export async function companyOf(db: PersonDb, slug: string): Promise<{ id: string; name: string } | null> {
 const { data, error } = await db.from('companies').select('id,name').eq('slug', slug).maybeSingle();
 return error || !data ? null : data;
}
