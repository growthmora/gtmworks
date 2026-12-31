import { agentLogFilter } from '@/lib/agent-details.mjs';
import { automaticLineKey, describeEntry, logCursor, logPageSize, type LogLink, type LogRow, type LogValue, type Who as Filter } from '@/lib/activity-log.mjs';
import type { I18n } from '@/lib/i18n.mjs';
import type { supabase } from '@/lib/supabase';
import { formerMembers } from '@/lib/former-members';
import { membersToldApart } from '@/lib/same-name.mjs';
import { activityLogHref, learningSkillHref } from '@/lib/settings-sections.mjs';

// How the Company's Activity log is read, by the page (app/c/[slug]/log/page.tsx) and by the Outside assistant's tool
// (app/mcp/route.ts, #2139) alike: the same filters, the same cursor, fifty rows at a time, read as the signed-in person
// with their own database client, so the row-level security of `company_log` shows each reader only what the browser
// shows them. Neither reader keeps a copy of what it read.
type Db = Awaited<ReturnType<typeof supabase>>;
export const logColumns = 'id,created_at,actor_kind,actor_id,actor_name,subject,card_id,person_id,agent_id,action,details,body,source,source_id,via';
// face: the id a Company Agent's face is asked for by (components/agent-face); its look outlives the Agent, so a removed
// Agent's line keeps its face. A person, and an old row a legacy role agent wrote (spec #695), show their name's first
// letter.
export type Who = { kind: 'person' | 'agent' | 'system', id: string | null, name: string, face?: string };
export type LogPeople = Awaited<ReturnType<typeof logPeople>>;

// The names and faces a log line needs, read as the signed-in person: the Company's Members, removed ones too (the
// legacy role agents' memberships among them), and its Agents. A row the old board wrote names its Card by number only;
// the old board is switched off (#846) and its Cards are not read.
export async function logPeople(db: Db, company: string) {
 const [{ data: members }, former, { data: agents }] = await Promise.all([
  db.from('members').select('person_id,removed_at,people(name,username)').eq('company_id', company),
  // A removed membership's row is hidden from its readers; its name still reads (spec #695).
  formerMembers(db, company),
  db.from('hermes_agents').select('id,name,connection_id,is_default').eq('company_id', company),
 ]);
 const rows = [...membersToldApart((members || []) as unknown as { person_id: string, removed_at: string | null, people: { name: string } | null }[]),
  ...former.map(({ id, name }) => ({ person_id: id, removed_at: 'removed', people: { name } }))];
 return {
  members: rows,
  agents: (agents || []) as { id: string, name: string, connection_id: string, is_default: boolean }[],
 };
}

/** The text before and after each Company knowledge edit of these log rows, by the company_audit id it came from (#3996).
 * Read with the reader's own session: the table's row-level security gives it only to a Role that may read the knowledge
 * (an active Owner, Manager or Contributor). Null when the read failed, so an older edit is never claimed as having lost
 * its text because of a failed read. */
export async function readKnowledgeEdits(db: Db, company: string, rows: LogRow[]) {
 const ids = rows.filter(row => row.action === 'company_knowledge_changed' && row.source === 'company_audit' && typeof row.source_id === 'number').map(row => row.source_id as number);
 if (!ids.length) return new Map<number, { old: string, new: string }>();
 const { data, error } = await db.from('company_knowledge_edits').select('audit_id,old_text,new_text').eq('company_id', company).in('audit_id', ids);
 if (error) return null;
 return new Map(((data || []) as unknown as { audit_id: number, old_text: string, new_text: string }[]).map(row => [row.audit_id, { old: row.old_text, new: row.new_text }]));
}

export function whoOf(row: LogRow, people: LogPeople, t: I18n['t']): Who {
 if (row.actor_kind === 'system' || !row.actor_id) return { kind: 'system', id: null, name: t('logSystemName') };
 const member = people.members.find(member => member.person_id === row.actor_id);
 const agent = people.agents.find(agent => agent.id === row.actor_id);
 // An Agent's name the row left out because it matches what public.secret_like refuses (#2297) reads as withheld, not as the
 // name stored now.
 const name = row.details?.withheld_actor_name === true ? t('logWithheld') : member?.people?.name || agent?.name || row.actor_name || t('logSomeone');
 if (row.actor_kind === 'agent') return { kind: 'agent', id: row.actor_id, name, face: member ? undefined : agent?.id ?? row.actor_id };
 return { kind: 'person', id: row.actor_id, name };
}

// The Engine's Routine ids for each Agent whose Routines it answered (#3384): a Routine line links only to one of them,
// so a Routine gone from the Engine keeps its words and no link, and a same-named one is never opened in its place. An
// Agent the Engine did not answer is left out, and its lines keep their links: no read cannot say a thing is gone.
export type LiveRoutines = ReadonlyMap<string, ReadonlySet<string>>;

// The Tasks the reader may see on each Kanban board that answered, archived ones too (lib/company-board.mjs readTasksSeen,
// #5283): a Task line links only to one of them, so one deleted since, or given to an Agent hidden from the reader, keeps
// its words and no link. A board that did not answer is left out, and its lines keep their links.
export type SeenTasks = ReadonlyMap<string, ReadonlySet<string>>;

// A thing the reader no longer sees is gone from their log's links too: a removed Member, an Agent that is gone, a
// Routine the Engine no longer holds, or a Task not on their board. A read of the Engine that failed keeps the link: it cannot say the thing is gone.
function livingLink(link: LogLink | undefined, people: LogPeople, routines?: LiveRoutines, tasks?: SeenTasks): LogLink | undefined {
 if (!link) return undefined;
 if (link.kind === 'app') return link;
 if (link.kind === 'routine') {
  // An Agent gone for good takes its Routines with it, whatever the Engine's read said.
  if (!people.agents.some(each => each.id === link.agent)) return undefined;
  const held = routines?.get(link.agent); return !held || held.has(link.id) ? link : undefined;
 }
 if (link.kind === 'task') { const seen = tasks?.get(link.board); return !seen || seen.has(link.id) ? link : undefined; }
 if (link.kind === 'member') return people.members.some(member => member.person_id === link.id && !member.removed_at) ? link : undefined;
 return people.agents.some(each => each.id === link.id) ? link : undefined;
}

// What one row says (design-reference: entryHTML): the act, the object it names, the change from → to, a note, and — for
// an automatic line — the plain words that say whether the reader must act (#3370). A link is kept only while the thing
// the reader would open still exists for them. The page draws these as a line; the Outside assistant's tool joins them.
export function entryLine(row: LogRow, people: LogPeople, t: I18n['t'], routines?: LiveRoutines, tasks?: SeenTasks) {
 const nameOf = (id: string) => people.members.find(member => member.person_id === id)?.people?.name;
 const agentName = (id: string) => people.agents.find(agent => agent.id === id)?.name;
 const line = describeEntry(row, { name: nameOf, agentName, withheld: t('logWithheld') });
 const value = (v: LogValue): string => 'text' in v ? v.text : t(v.key, ...(v.values || []).map(arg => typeof arg === 'string' ? arg : value(arg)));
 const [key, ...args] = line.act;
 const act = t(key, ...args.map(arg => { const text = value(arg); return 'key' in arg && !arg.proper ? text.toLowerCase() : text; }));
 return { ...line, link: livingLink(line.link, people, routines, tasks), act, from: line.from && value(line.from), to: line.to && value(line.to),
  auto: row.actor_kind === 'system' ? automaticLineKey(row.action) : undefined };
}

/** What one row says, as plain values (#5787): what a screen's read answers of it and its component draws
 * (app/c/[slug]/log/entry-drawn.tsx), so the browser gets the line and never the rows, nor the rules that read them. */
export type EntrySaid = {
 id: number, at: string, who: Omit<Who, 'face'> & { face: string | null }, act: string,
 // The page the row's object opens; `inAct`: the words inside the act that open it, when the object is named there.
 href: string | null, inAct: string | null,
 obj: string | null, from: string | null, to: string | null, note: string | null, via: string | null,
 // The key of an automatic line's plain words, and the text before and after an edit of the Company knowledge.
 auto: string | null, knowledge: NonNullable<LogRow['knowledge']> | null,
};
/** What a feed draws of a row: the sentence and when, and nothing else of it. */
export type FeedSaid = Pick<EntrySaid, 'id' | 'at' | 'act' | 'href' | 'inAct' | 'obj' | 'to'> & { by: string };
export const feedSaid = ({ id, at, act, href, inAct, obj, to, who }: EntrySaid): FeedSaid => ({ id, at, act, href, inAct, obj, to, by: who.name });
// What the row is about opens its page (#2066, #3370): a learned or improved Skill's, for a reader whose Role may read it, an App, a
// Routine, an Agent's settings, a Member or a Task.
export function entrySaid(row: LogRow, people: LogPeople, t: I18n['t'], { slug = '', role = '', routines, tasks }: { slug?: string, role?: string, routines?: LiveRoutines, tasks?: SeenTasks } = {}): EntrySaid {
 const who = whoOf(row, people, t), line = entryLine(row, people, t, routines, tasks);
 const href = (line.skill && slug && role ? learningSkillHref(slug, role, line.skill) : undefined) ?? activityLogHref(slug, role, line.link);
 return { id: row.id, at: row.created_at, who: { ...who, face: who.face ?? null }, act: line.act, href: href ?? null, inAct: line.link?.inAct || null,
  obj: line.obj || null, from: line.from ?? null, to: line.to ?? null, via: row.via || null, auto: line.auto ?? null,
  // A Member's note on an old Card (#22) is its text, as it was written: the old board is switched off (#846), so it is no longer edited here.
  note: line.note ?? (row.actor_kind === 'person' && row.body ? row.body : null),
  knowledge: row.action === 'company_knowledge_changed' && row.knowledge || null };
}

/** One page of the Company's log, newest first, below `before` when it names a cursor: the rows, how many rows match
 * this page and the older ones (`left`), how many match the filter whatever page (`count`, read apart only after the
 * first page), and the Company's whole log (`total`). Only the rows the reader may see are read or counted. The period
 * and kind filters (#3370) narrow both the rows and their counts: `from` and `to` are the period's first and next-first
 * moments, and `actions` the kind's acts. */
export async function readLogPage(db: Db, company: string, who: Filter, before: { at: string, id: string } | null,
 filter: { from?: string, to?: string, actions?: string[] } = {}) {
 const matching = (head: boolean) => {
  let rows = db.from('company_log').select(logColumns, { count: 'exact', head }).eq('company_id', company);
  if (filter.from) rows = rows.gte('created_at', filter.from);
  if (filter.to) rows = rows.lt('created_at', filter.to);
  if (filter.actions?.length) rows = rows.in('action', filter.actions);
  if (who.kind === 'system') rows = rows.eq('actor_kind', 'system');
  // "Who" is the doer, for an Agent as for a person (#3284): the rows it wrote. Everything about an Agent, what people
  // did to it too, is a choice of its own (`about`), the list its details panel shows (agentLogFilter).
  if (who.kind === 'person' || who.kind === 'agent') rows = rows.eq('actor_kind', who.kind).eq('actor_id', who.id);
  if (who.kind === 'about') rows = rows.or(agentLogFilter(who.id));
  return rows;
 };
 // A page after the first starts below the cursor: an earlier moment, or the same moment and a smaller id.
 const page = before ? matching(false).lte('created_at', before.at).or(`created_at.lt."${before.at}",id.lt.${before.id}`) : matching(false);
 const [{ data, count: left, error: pageError }, { count, error: countError }, { count: total, error: totalError }] = await Promise.all([
  page.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(logPageSize),
  before ? matching(true) : Promise.resolve({ count: null, error: null }),
  db.from('company_log').select('id', { count: 'exact', head: true }).eq('company_id', company),
 ]);
 const entries = (data || []) as unknown as LogRow[];
 const older = (left ?? 0) > entries.length && entries.length > 0;
 return {
  // A matching count that failed is an error, not a page-sized total: a reader told 50 of 120 rows would be wrong. So is
  // the whole log's own count, by which a filter that matches nothing is told from a log with nothing in it.
  error: pageError ?? countError ?? totalError,
  entries,
  // Every matching row is counted, whatever page is open; `left` counts this page and the rows older than it.
  count: (before ? count : left) ?? entries.length,
  total,
  older,
  next: older ? logCursor(entries[entries.length - 1]) : null,
 };
}
