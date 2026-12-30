import type { supabase } from './supabase';
import { isUuid } from './uuid.mjs';

type Database = Awaited<ReturnType<typeof supabase>>;
/** The most Conversations one mark takes. */
export const marksAtMost = 500;

// A person's read mark on their own Conversations (#1479), written the one way for the action a person presses
// (app/conversation-archive-actions.ts) and for the mark the page makes by itself (app/api/conversation-read). The caller
// has asked the person's Role; read_conversations keeps it to the signed-in person's own rows again.
// A read is timed by this server's clock as well as the database's (#2904): the Conversation's activity is often a time
// this server heard, so a read now must not fall behind it when this server's clock runs ahead of the database's. It is
// `Date.now()`, the clock that activity is timed by (the browser suite moves only it, lib/test-hooks.mjs).
// It also takes the activity time the person was shown for each (`shown`, the sidebar's `at`, #3028): that time is the
// Engine session's, timed by the Engine's clock, which may run ahead of both, and a read is never older than what it read.
/** Marks these Conversations read, or unread, and answers the ones that changed. */
export async function markRead(db: Database, company: string, chats: string[], on: boolean, shown: unknown): Promise<{ done: string[] } | { error: unknown }> {
 const times = shown && typeof shown === 'object' ? shown as Record<string, unknown> : {};
 const at = (id: string) => { const time = times[id]; return typeof time === 'string' && Number.isFinite(Date.parse(time)) ? new Date(time).toISOString() : null; };
 const { data, error } = await db.rpc('read_conversations', { c: company, chats, seen: on, server_now: new Date(Date.now()).toISOString(), shown: chats.map(at) });
 return error ? { error } : { done: ((data || []) as unknown[]).filter(isUuid) };
}
