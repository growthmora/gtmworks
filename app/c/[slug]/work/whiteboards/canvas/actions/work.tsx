import { makesTasks } from '@/lib/whiteboards/branch-tasks.mjs';
import { joinRead } from '@/lib/whiteboards/joins.mjs';
import { directionOf } from '@/lib/bidi';
import { handOver } from '@/lib/hand-over-ask';
import { toast } from '@/app/toast';
import { say } from '../../words';
import { chosenOf, onMap, type Action, type PanelProps } from '../action';
import { Icon } from '../line-icon';
import { useMap } from '../use-map';
import { workSaid } from '../work-mark';

/** What a node becomes (#5053): a Task or a Plan card, by the form each is made with; or what it is joined to already. */
function Work({ map, close }: PanelProps) {
 const node = useMap(chosenOf); const works = useMap(view => view.works); const may = useMap(view => view.may); const edits = useMap(view => view.state.board.edits); if (!node) return null;
 const join = node.thing.data.join as string | undefined; const work = join ? works.get(join) : undefined;
 if (join) {
  const kind = say(joinRead(join)?.kind === 'card' ? 'planCard' : 'task');
  return <div className="wb-choices"><div className="wb-worked">{work?.state === 'found' && <b dir={directionOf(work.title, 'ltr')}>{work.title}</b>}<small>{workSaid(join, work)}</small></div>
   {work?.state === 'found' && <a className="wb-choice" href={work.href} target="_blank" rel="noreferrer">{say('openWork', kind)}</a>}
   {work?.state === 'unread' && <button type="button" className="wb-choice" onClick={() => { map.askWorks(); close(); }}>{say('tryAgain')}</button>}
   {edits && <button type="button" className="wb-choice" onClick={() => { map.joinWork(node.id, null); toast(say('nowUnjoined', kind)); close(); }}>{say('unjoin')}</button>}</div>;
 }
 const make = (kind: 'task' | 'card') => { close(); map.make({ kind, node: node.id }); };
 return <div className="wb-choices">{may.task && <button type="button" className="wb-choice" onClick={() => make('task')}>{say('makeTask')}</button>}{may.card && <button type="button" className="wb-choice" onClick={() => make('card')}>{say('makeCard')}</button>}
  <p className="wb-hint wb-worked">{(may.task || may.card) && <span>{say('makesNothing')}</span>}<span>{say('joinHint')}</span></p></div>;
}

/** A phone's bar holds eight buttons (#5239). This one leaves it where it would be the ninth, beside Turn into Tasks or Hand
 * to an Agent, the node's panel holding it (Level too where both are there, ./level.tsx); and on the central node, where it
 * cannot be pressed. */
export const work: Action = {
 key: 'work', label: (_, words) => words('work'), roomy: view => !chosenOf(view)?.parent || Boolean(handOver()) || view.may.task && makesTasks(view, view.picked), shown: view => onMap(view) && (view.state.board.edits || Boolean(chosenOf(view)?.thing.data.join)), off: view => !chosenOf(view)?.parent, Panel: Work,
 icon: () => <Icon><rect x="4" y="4.5" width="16" height="15" rx="2.5" /><path d="M8 12.2l2.6 2.6L16 9.3" /></Icon>,
};
