import { activityLogHref } from '@/lib/settings-sections.mjs';
import type { LogLink, LogPeriod, Who as Filter } from '@/lib/activity-log.mjs';
import { livingLink, type LiveRoutines, type LogPeople, type SeenTasks } from '@/lib/activity-log-read';
import { readCompanyRoutines } from '@/lib/agent-routines.mjs';
import { companyProfile, isAgentProfile } from '@/lib/agent-toolsets.mjs';
import { appByKey } from '@/lib/app-catalogue.mjs';
import { boardSlugOf } from '@/lib/board-slug.mjs';
import { readTasksSeen } from '@/lib/company-board.mjs';
import { linkedChatsOf } from '@/lib/conversation-links.mjs';
import { companyEngine, seenAgents } from '@/lib/engine/handle.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import type { OutwardEntry } from '@/lib/log-outside-entry';
import type { supabase } from '@/lib/supabase';

// What the Company's Agents changed outside through Apps, and what was refused (#5939, ADR 0113 item 10), as the Activity log's own
// filter reads it: live from the Engine, where gtmworks's plugin keeps it (lib/engine/gtmworks-plugin/outward.py), a page at a
// time. gtmworks keeps no copy. The acts of an Agent the reader does not see are not asked for; where an act was done is a link
// only when the reader may open it, and is nothing else of that chat.
type Db = Awaited<ReturnType<typeof supabase>>;
/** `unread`: the Engine did not answer. */
export type OutwardPage = { state: 'read' | 'unread', entries: OutwardEntry[], count: number, total: number, next: string | null };
const unread: OutwardPage = { state: 'unread', entries: [], count: 0, total: 0, next: null };
/** The place an address of this filter starts below. */
export const outwardBefore = (value: unknown) => typeof value === 'string' && /^\d{1,15}$/.test(value) ? Number(value) : null;
/** How long the lines wait for what says whether their Task or Routine is still there. */
const linkWait = 2000;

const waited = <T,>(read: Promise<T>): Promise<T | undefined> => {
 let timer: ReturnType<typeof setTimeout>;
 return Promise.race([read.catch(() => undefined), new Promise<undefined>(done => { timer = setTimeout(() => done(undefined), linkWait); })]).finally(() => clearTimeout(timer));
};

export async function readOutward(db: Db, { company, me, slug, role, who, before, span, people }: { company: string, me: string, slug: string, role: string, who: Filter, before: number | null, span: LogPeriod, people: LogPeople }): Promise<OutwardPage> {
 const seen = await seenAgents(db, company);
 if (!seen) return unread;
 const byProfile = new Map(seen.map(one => [one.profile, one]));
 // Only an Agent acts here: a person's lines, and gtmworks's own, are none of these.
 const asked = who.kind === 'agent' || who.kind === 'about' ? seen.filter(one => one.agent === who.id).map(one => one.profile)
  : who.kind === 'all' ? roleAtLeast(role, 'owner') ? undefined : [...byProfile.keys()] : [];
 const engine = await companyEngine(company);
 const read = await engine?.on(companyProfile(company))?.plugin.outwardActs({ agents: asked, before, ...(span.key === 'all' ? {} : { since: span.from, until: span.to }) });
 // An Engine from before this release has kept none yet.
 if (read?.state === 'older' || read?.state === 'missing') return { ...unread, state: 'read' };
 if (read?.state !== 'found') return unread;
 const acts = read.acts;
 const named = (place: string) => acts.filter(act => act.place === place);
 const boards = [...new Set(named('task').map(act => boardSlugOf(act.board)).filter(board => board !== null))];
 const [chats, routinesRead, tasks] = await Promise.all([
  linkedChatsOf(db, company, named('chat').flatMap(act => act.sessions)).catch(() => new Map<string, string>()),
  named('routine').length ? waited(readCompanyRoutines(db, { company })) : undefined,
  boards.length ? readTasksSeen(db, { company, me, boards, wait: linkWait }).catch(() => undefined) as Promise<SeenTasks | undefined> : undefined,
 ]);
 const routines: LiveRoutines | undefined = routinesRead?.state === 'found' && routinesRead.agents
  ? new Map(routinesRead.agents.filter(one => one.routines).map(one => [one.agent, new Set((one.routines ?? []).map(routine => routine.id))])) : undefined;
 const entries = acts.map((act): OutwardEntry => {
  const agent = byProfile.get(act.agent)?.agent;
  const chat = act.sessions.map(session => chats.get(session)).find(id => id !== undefined);
  const board = boardSlugOf(act.board);
  const link: LogLink | undefined = act.place === 'chat' ? chat ? { kind: 'chat', id: chat } : undefined
   : act.place === 'team' ? agent ? { kind: 'team', agent } : undefined
   : act.place === 'routine' ? agent ? { kind: 'routine', agent, id: act.placeId } : undefined
   : act.place === 'task' && board ? { kind: 'task', id: act.placeId, board } : undefined;
  // An Agent that is gone keeps the name and the face its rows had (GLOSSARY "Agent").
  const gone = isAgentProfile(act.agent) ? act.agent.slice(3).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') : undefined;
  const name = people.agents.find(one => one.id === agent)?.name ?? act.name;
  return JSON.parse(JSON.stringify({
   id: act.seq, at: new Date(act.at * 1000).toISOString(), who: { kind: 'agent', id: agent ?? null, name, face: agent ?? gone },
   state: act.state, app: appByKey(act.app)?.name ?? act.app, tool: act.tool, marked: act.marked, message: act.message, target: act.target, fields: act.fields,
   amount: act.amount ?? undefined, link: act.link, why: act.why, yes: act.yes, place: act.place, open: activityLogHref(slug, role, livingLink(link, people, routines, tasks)),
  }));
 });
 return { state: 'read', entries, count: read.count, total: read.total, next: read.next === null ? null : String(read.next) };
}
