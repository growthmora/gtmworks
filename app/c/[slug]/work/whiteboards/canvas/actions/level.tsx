import { handOver } from '@/lib/hand-over-ask';
import { makesTasks } from '@/lib/whiteboards/branch-tasks.mjs';
import { levels, type Level } from '@/lib/whiteboards/levels.mjs';
import { say } from '../../words';
import { mapOnly, type Action, type PanelProps } from '../action';
import { Icon } from '../line-icon';
import { LevelIcon } from '../level-mark';
import type { View } from '../store';
import { useMap } from '../use-map';

/** The chosen nodes of the map: what is placed anywhere has no level. */
const nodesOf = (view: View) => [...view.picked].filter(id => view.state.things.get(id)?.kind === 'topic');
/** The level they all have: null when they have none, undefined when they differ. */
const shared = (view: View, ids = nodesOf(view)): Level | null | undefined => { const all = new Set(ids.map(id => (view.state.things.get(id)?.data.level ?? null) as Level | null)); return all.size === 1 ? [...all][0] : undefined; };

/** What a node is for (#5239), or several together: a Goal, a Strategy, a Decision, Work, or none of them. */
function Levels({ map, close }: PanelProps) {
 const own = useMap(view => shared(view)); const pick = (level: Level | null) => { map.level(level); close(); };
 return <div className="wb-choices" role="group" aria-label={say('level')}>
  {levels.map(level => <button key={level} type="button" className="wb-choice" aria-pressed={own === level} onClick={() => pick(level)}><LevelIcon level={level} /><span>{say(`level_${level}`)}<small>{say(`levelFor_${level}`)}</small></span></button>)}
  <button type="button" className="wb-choice" aria-pressed={own === null} onClick={() => pick(null)}><Icon><circle cx="12" cy="12" r="8" strokeDasharray="3 3.3" /></Icon>{say('levelNone')}</button>
 </div>;
}

/** On a phone a branch with Turn into Tasks and Hand to an Agent has this in its node's panel alone, where eight buttons fit. */
export const level: Action = {
 key: 'level', label: (_, words) => words('level'), shown: view => mapOnly(view) || view.state.board.edits && nodesOf(view).length > 0, off: view => !nodesOf(view).length, Panel: Levels,
 roomy: view => Boolean(handOver()) && view.picked.size < 2 && view.may.task && makesTasks(view, view.picked),
 icon: view => { const own = nodesOf(view).length ? shared(view) : null; return own ? <LevelIcon level={own} /> : <Icon><path d="M4 18.5h5v-5h5v-5h6" /><path d="M17 5.5l3 3-3 3" /></Icon>; },
};
