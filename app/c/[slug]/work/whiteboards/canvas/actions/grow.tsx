import { grow as growTo } from '@/lib/whiteboards/acts.mjs';
import { growsOf } from '@/lib/whiteboards/layout.mjs';
import { say } from '../../words';
import type { Action, PanelProps } from '../action';
import { Icon } from '../line-icon';
import { useMap } from '../use-map';

const ways = [['right', 'growsRight'], ['left', 'growsLeft'], ['both', 'growsBoth']] as const;
const drawn = { right: <Icon><rect x="3" y="9" width="7" height="6" rx="2" /><path d="M10 12h3M13 6v12M13 6h7M13 12h7M13 18h7" /></Icon>, left: <Icon><rect x="14" y="9" width="7" height="6" rx="2" /><path d="M14 12h-3M11 6v12M11 6H4M11 12H4M11 18H4" /></Icon>,
 both: <Icon><rect x="8.5" y="9" width="7" height="6" rx="2" /><path d="M8.5 12H7M7 7v10M7 7H3M7 17H3M15.5 12H17M17 7v10M17 7h4M17 17h4" /></Icon> };

function Ways({ map, close }: PanelProps) {
 const now = useMap(view => growsOf(view.state));
 return <div className="wb-choices" role="group" aria-label={say('grows')}>{ways.map(([way, words]) => <button key={way} type="button" className="wb-choice" aria-pressed={now === way}
  onClick={() => { const { state } = map.get(); map.act(growTo(state, way), { hold: state.board.root }); close(); }}>{drawn[way]}{say(words)}</button>)}</div>;
}

export const grow: Action = { key: 'grow', barOnly: true, label: (_, words) => words('grows'), Panel: Ways, icon: view => drawn[growsOf(view.state)] };
