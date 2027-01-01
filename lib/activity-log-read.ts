import { agentLogFilter } from '@/lib/agent-details.mjs';
import { automaticLineKey, describeEntry, logCursor, logPageSize, type LogLink, type LogRow, type Who as Filter } from '@/lib/activity-log.mjs';
import { entryWords, type LogEntryData, type Who } from '@/lib/log-entry';
import type { I18n } from '@/lib/i18n.mjs';
import type { supabase } from '@/lib/supabase';
import { formerMembers } from '@/lib/former-members';
import { mustRead } from '@/lib/read-failed';
import { membersToldApart } from '@/lib/same-name.mjs';

// How the Company's Activity log is read, by the page (app/c/[slug]/log/page.tsx) and by the Outside assistant's tool
// (app/mcp/route.ts, #2139) alike: the same filters, the same cursor, fifty rows at a time, read as the signed-in person
// with their own database client, so the row-level security of `company_log` shows each reader only what the browser
// shows them. Neither reader keeps a copy of what it read.
type Db = Awaited<ReturnType<typeof supabase>>;
export const logColumns = 'id,created_at,actor_kind,actor_id,actor_name,subject,card_id,person_id,agent_id,action,details,body,source,source_id,via';
export type LogPeople = Awaited<ReturnType<typeof logPeople>>;

// The names and faces a log line needs, read as the signed-in person: the Company's Members, removed ones too (the
// legacy role agents' memberships among them), and its Agents. A row the old board wrote names its Card by number only;
// the old board is switched off (#846) and its Cards are not read. `former` is who left, when a caller reads them its own way.
export async function logPeople(db: Db, company: string, former = formerMembers(db, company)) {
 const [members, left, agents] = await Promise.all([
  db.from('members').select('person_id,removed_at,people(name,username)').eq('company_id', company),
  // A removed membership's row is hidden from its readers; its name still reads (spec #695).
  former,
  db.from('hermes_agents').select('id,name,connection_id,is_default').eq('company_id', company),
 ]);
 const rows = [...membersToldApart((mustRead(members, 'the Members of the Activity log') || []) as unknown as { person_id: string, removed_at: string | null, people: { name: string } | null }[]),
  ...left.map(({ id, name }) => ({ person_id: id, removed_at: 'removed', people: { name } }))];
 return {
  members: rows,
  agents: (mustRead(agents, 'the Agents of the Activity log') || []) as { id: string, name: string, connection_id: string, is_default: boolean }[],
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
export function livingLink(link: LogLink | undefined, people: LogPeople, routines?: LiveRoutines, tasks?: SeenTasks): LogLink | undefined {
 if (!link) return undefined;
 // A chat was found among the reader's own read of them (lib/outward-acts.ts).
 if (link.kind === 'app' || link.kind === 'chat') return link;
 if (link.kind === 'team') return people.agents.some(each => each.id === link.agent) ? link : undefined;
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
// the reader would open still exists for them.
function lineOf(row: LogRow, people: LogPeople, t: I18n['t'], routines?: LiveRoutines, tasks?: SeenTasks) {
 const nameOf = (id: string) => people.members.find(member => member.person_id === id)?.people?.name;
 const agentName = (id: string) => people.agents.find(agent => agent.id === id)?.name;
 const line = describeEntry(row, { name: nameOf, agentName, withheld: t('logWithheld') });
 return { ...line, link: livingLink(line.link, people, routines, tasks), auto: row.actor_kind === 'system' ? automaticLineKey(row.action) : undefined };
}

/** The line in words, as the Outside assistant's tool gives it. */
export function entryLine(row: LogRow, people: LogPeople, t: I18n['t'], routines?: LiveRoutines, tasks?: SeenTasks) {
 const line = lineOf(row, people, t, routines, tasks);
 return { ...line, ...entryWords(line, t) };
}

/** The row as a screen draws it (lib/log-entry.ts, #5790): plain data, with nothing `undefined` in it. */
export function entryOf(row: LogRow, people: LogPeople, t: I18n['t'], routines?: LiveRoutines, tasks?: SeenTasks): LogEntryData {
 const line = lineOf(row, people, t, routines, tasks);
 return JSON.parse(JSON.stringify({ ...line, id: row.id, at: row.created_at, who: whoOf(row, people, t), via: row.via || undefined,
  note: line.note ?? (row.actor_kind === 'person' && row.body ? row.body : undefined),
  knowledge: row.action === 'company_knowledge_changed' ? row.knowledge : undefined }));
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
