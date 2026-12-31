import { automaticLineKey, describeEntry, type LogLink, type LogRow, type LogValue } from '@/lib/activity-log.mjs';
import type { I18n } from '@/lib/i18n.mjs';
import { activityLogHref, learningSkillHref } from '@/lib/settings-sections.mjs';

// What one row of the Company's log says, from the row and the names read beside it (lib/activity-log-read.ts): no read here, so
// the server and the browser draw a line alike (#5784).

// face: the id a Company Agent's face is asked for by (components/agent-face); its look outlives the Agent, so a removed
// Agent's line keeps its face. A person, and an old row a legacy role agent wrote (spec #695), show their name's first
// letter.
export type Who = { kind: 'person' | 'agent' | 'system', id: string | null, name: string, face?: string };
// The Company's Members, removed ones too, and its Agents, as `logPeople` reads them.
export type LogPeople = { members: { person_id: string, removed_at: string | null, people: { name: string } | null }[], agents: { id: string, name: string, connection_id: string, is_default: boolean }[] };

export function whoOf(row: LogRow, people: LogPeople, t: I18n['t']): Who {
 if (row.actor_kind === 'system' || !row.actor_id) return { kind: 'system', id: null, name: t('logSystemName') };
 const member = people.members.find(member => member.person_id === row.actor_id);
 const agent = people.agents.find(agent => agent.id === row.actor_id);
 // An Agent's name the row left out because it matches what public.secret_like refuses (#2297) reads as withheld, not as the
 // name stored now.
 const name = row.details?.withheld_actor_name === true ? t('logWithheld') : member?.people?.name || agent?.name || row.actor_name || t('logSomeone');
 if (row.actor_kind === 'agent') return { kind: 'agent', id: row.actor_id, name, ...(member ? {} : { face: agent?.id ?? row.actor_id }) };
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

/** One row as it is drawn (app/c/[slug]/log/entries.tsx), as plain data a screen's read can answer (#5784): it holds what the
 * row's line says and no more of the row. `linked`: the words inside the act that open the thing it is about (#3370). */
export type LoggedEntry = { id: number, at: string, who: Who, you: boolean, act: string, linked: { text: string, href: string } | null, obj: { text: string, href: string | null } | null,
 from: string | null, to: string | null, auto: string | null, knowledge: Exclude<LogRow['knowledge'], undefined> | null, note: string | null, via: string | null };
export function entryOf(row: LogRow, people: LogPeople, t: I18n['t'], { me = null, slug, role, routines, tasks }: { me?: string | null, slug?: string, role?: string, routines?: LiveRoutines, tasks?: SeenTasks } = {}): LoggedEntry {
 const who = whoOf(row, people, t), line = entryLine(row, people, t, routines, tasks);
 // The page a row's quoted object opens (#2066): a learned or improved Skill's page, for a reader whose Role may read it.
 // What the row is about opens its page (#3370): an App, a Routine, an Agent's settings, a Member or a Task.
 const href = (line.skill && slug && role ? learningSkillHref(slug, role, line.skill) : undefined) ?? activityLogHref(slug ?? '', role ?? '', line.link);
 const inAct = line.link?.inAct;
 return { id: row.id, at: row.created_at, who, you: who.id !== null && who.id === me, act: line.act, linked: inAct && href ? { text: inAct, href } : null, obj: line.obj ? { text: line.obj, href: inAct ? null : href ?? null } : null,
  from: line.from ?? null, to: line.to ?? null, auto: line.auto ? t(line.auto) : null, knowledge: row.action === 'company_knowledge_changed' && row.knowledge ? row.knowledge : null,
  note: line.note ?? (row.actor_kind === 'person' && row.body ? row.body : null), via: row.via ?? null };
}
