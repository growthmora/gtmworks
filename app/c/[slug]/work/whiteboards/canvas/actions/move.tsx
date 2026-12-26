import { inTree } from '@/lib/whiteboards/kinds.mjs';
import { hang, inward, outward, step } from '@/lib/whiteboards/acts.mjs';
import { makesTasks } from '@/lib/whiteboards/branch-tasks.mjs';
import type { Act } from '@/lib/whiteboards/doc.mjs';
import { say } from '../../words';
import { chosenOf, mapOnly, type Action, type PanelProps } from '../action';
import { Icon } from '../line-icon';
import { useMap } from '../use-map';

/** Everything a drag does, without one: among the nodes beside it, in and out of a branch, and under any other node. */
function Moves({ map, close }: PanelProps) {
 const view = useMap(now => now); const node = chosenOf(view); if (!node) return null;
 const go = (acts: Act[]) => map.act(acts, { hold: node.parent ?? undefined });
 const ways = [['moveUp', '↑', step(view.state, node.id, -1)], ['moveDown', '↓', step(view.state, node.id, 1)], ['moveIn', node.side === 'right' ? '→' : '←', inward(view.state, node.id)], ['moveOut', node.side === 'right' ? '←' : '→', outward(view.state, node.id)]] as const;
 // Its own branch and what it hangs under now are no place to move it to.
 const own = new Set<string>([node.id]); const names: { id: string, title: string, depth: number }[] = [];
 for (const other of view.nodes.values()) { if (other.parent && own.has(other.parent)) own.add(other.id); else if (inTree(other.thing) && !own.has(other.id) && other.id !== node.parent) names.push({ id: other.id, title: other.thing.data.title ?? '', depth: other.depth }); }
 return <div className="wb-form">
  <div className="wb-ways">{ways.map(([key, arrow, acts]) => <button key={key} type="button" className="btn btn--secondary" disabled={!acts.length} onClick={() => go(acts)}>{say(key)}<kbd>{say('altKey', arrow)}</kbd></button>)}</div>
  <label className="wb-field"><span>{say('moveUnder')}</span><select value="" onChange={event => { map.act(hang(view.state, node.id, event.target.value), { hold: event.target.value }); close(); }}>
   <option value="" disabled>{say('pickNode')}</option>{names.map(({ id, title, depth }) => <option key={id} value={id}>{'\u00a0\u00a0'.repeat(depth)}{title || say(depth ? 'untitledNode' : 'centralTopic')}</option>)}
  </select></label>
  <p className="wb-hint">{say('nudgeHint')}</p>
 </div>;
}

/** On a phone a branch, which has Turn into Tasks as well, is moved with a finger alone. */
export const move: Action = {
 key: 'move', label: (_, words) => words('move'), shown: mapOnly, roomy: view => view.may.task && makesTasks(view, view.picked), off: view => !chosenOf(view)?.parent, Panel: Moves,
 icon: () => <Icon><path d="M12 3.5v17M3.5 12h17" /><path d="M9.5 6L12 3.5 14.5 6M9.5 18l2.5 2.5 2.5-2.5M6 9.5L3.5 12 6 14.5M18 9.5l2.5 2.5-2.5 2.5" /></Icon>,
};
