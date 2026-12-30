import { joinRead } from '@/lib/whiteboards/joins.mjs';
import { directionOf } from '@/lib/bidi';
import { say } from '../words';
import { Icon } from './line-icon';
import type { Work } from './store-loose';
import { useMap } from './use-map';

/** How it is going: one the Engine gave up on failed, and is not only blocked (#5243). */
export const statusOf = (work: Extract<Work, { state: 'found' }>) => work.failed ? say('workFailed') : work.status;
/** What a joined piece of work says in words (#5053): its kind, how it is going, and who has it. */
export function workSaid(join: string, work: Work | undefined): string {
 const kind = say(joinRead(join)?.kind === 'card' ? 'planCard' : 'task'); if (!work) return say('workReading', kind);
 if (work.state !== 'found') return say(work.state === 'closed' ? work.done ? 'workClosedDone' : 'workClosed' : work.state === 'gone' ? work.archived ? 'workArchived' : 'workGone' : work.state === 'off' ? 'workOff' : 'workUnread', kind);
 return [say('workIs', kind, work.done ? say('workDone', work.status) : statusOf(work)), ...work.who.map(one => one.name)].join(', ');
}
/** The mark on a node joined to a Task or a Plan card: its status told by a mark and by words, and a press that opens it. */
export function WorkMark({ join }: { join: string }) {
 const work = useMap(view => view.works.get(join)); const card = joinRead(join)?.kind === 'card'; const found = work?.state === 'found' ? work : null; const words = workSaid(join, work);
 const inside = <><Icon>{card ? <><rect x="4.5" y="4.5" width="15" height="15" rx="2" /><path d="M9 8v8M15 8v4" /></> : <><circle cx="12" cy="12" r="8" />{found?.done ? <path d="M8.5 12.2l2.4 2.4 4.6-5" /> : <path d="M12 8v4l2.5 1.5" />}</>}</Icon>
  <span className="wb-work__status">{found ? <>{found.done && card && <b aria-hidden="true">✓ </b>}<bdi dir={directionOf(statusOf(found), 'ltr')}>{statusOf(found)}</bdi></> : words}</span>
  {found && found.who.length > 0 && <span className="wb-work__who"><bdi>{found.who[0].name}</bdi>{found.who.length > 1 && ` +${found.who.length - 1}`}</span>}</>;
 return found ? <a className="wb-work nodrag nopan" data-state="found" data-done={found.done || undefined} href={found.href} target="_blank" rel="noreferrer" tabIndex={-1} aria-hidden="true" title={`${found.title} · ${words}`} onClick={event => event.stopPropagation()}>{inside}</a>
  : <span className="wb-work" data-state={work?.state ?? 'reading'} aria-hidden="true" title={words}>{inside}</span>;
}
