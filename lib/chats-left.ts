import 'server-only';
import type { supabase } from './supabase';
import { listBegan, personConversations } from './conversation-list';
import { logActionFailure } from './diagnostics.mjs';
import { companyEngine } from './engine/handle.mjs';
import { i18n } from './i18n.mjs';

type Database = Awaited<ReturnType<typeof supabase>>;
/** A chat that ended on a question nobody answered: its Agent, the last sentence of the reply, that message's number, and when it was written. */
export type ChatLeft = { chat: string, agent: { id: string, name: string }, words: string, message: number, at: string };
const day = 86_400_000;
/** The most sessions one request names (gtmworks-plugin/session_reads.py MOST_ASKED). */
const mostAsked = 200;

/** The person's own chats that ended on a question nobody answered (#5560), newest first: each whose newest message is a reply its
 * Agent finished, whose last sentence asks, older than a day and younger than thirty, with no question the Agent left standing for it
 * and not marked as not needed. Only their own private Conversations are looked at, so a Routine's Run, a Task's and a sub-agent's are
 * none of them; an archived one is out of the lists, and one with a Turn open is being answered. The replies are read from the Engine at
 * each ask and nothing of them is kept. Null when any of it could not be read: fewer than there are is never told as all. */
export async function chatsLeft(db: Database, company: string, person: string): Promise<ChatLeft[] | null> {
 const [conversations, known, engine] = await Promise.all([personConversations(db, company, i18n().t, { person }), db.rpc('chats_left_known', { c: company }), companyEngine(company)]);
 if (!conversations || known.error) { if (known.error) logActionFailure('chats left', known.error); return null; }
 const marks = known.data as Record<string, { not_needed: number | null, kept: boolean }>;
 const now = Date.now(); const recent = now - 30 * day;
 const own = conversations.filter(one => one.owner === person && one.session && one.profile);
 // Which chats are archived, and when each last moved, is the Engine's list to say: until an Agent's was read, nobody can tell.
 if (own.some(one => !listBegan(company, one.profile!))) return null;
 const byProfile = new Map<string, typeof conversations>();
 for (const one of own) if (!one.archived && one.status === 'idle' && Date.parse(one.at) > recent && !marks[one.id]?.kept) byProfile.set(one.profile!, [...byProfile.get(one.profile!) ?? [], one]);
 const reads = await Promise.all([...byProfile].flatMap(([profile, chats]) => Array.from({ length: Math.ceil(chats.length / mostAsked) }, async (_, part): Promise<ChatLeft[] | null> => {
  const asked = chats.slice(part * mostAsked, (part + 1) * mostAsked); const read = await engine?.on(profile)?.sessions.words(asked.map(one => one.session!));
  if (read?.state !== 'found') return null;
  const left: ChatLeft[] = [];
  for (const one of asked) {
   const said = read.sessions.get(one.session!); if (!said?.asks) continue;
   // A plugin that does not say which reply asks, for the moment an update takes.
   if (said.question === undefined) return null;
   if (!said.question || said.question.message === marks[one.id]?.not_needed) continue;
   const { words, message, at } = said.question;
   if (now - at > day && at > recent) left.push({ chat: one.id, agent: { id: one.agent, name: one.agentName }, words, message, at: new Date(at).toISOString() });
  }
  return left;
 })));
 return reads.includes(null) ? null : reads.flatMap(read => read ?? []).sort((a, b) => b.at.localeCompare(a.at));
}
