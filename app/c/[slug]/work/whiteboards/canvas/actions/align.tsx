import type { ReactNode } from 'react';
import type { Edge } from '@/lib/whiteboards/loose.mjs';
import { say, type Say } from '../../words';
import type { Action, PanelProps } from '../action';
import { Icon } from '../line-icon';

const edges: [Edge, ReactNode][] = [
 ['left', <path key="l" d="M4 4v16M8 7h11v3.5H8zM8 13.5h7V17H8z" />], ['center', <path key="c" d="M12 4v16M6.5 7h11v3.5h-11zM8.5 13.5h7V17h-7z" />], ['right', <path key="r" d="M20 4v16M5 7h11v3.5H5zM9 13.5h7V17H9z" />],
 ['top', <path key="t" d="M4 4h16M7 8v11h3.5V8zM13.5 8v7H17V8z" />], ['middle', <path key="m" d="M4 12h16M7 6.5v11h3.5v-11zM13.5 8.5v7H17v-7z" />], ['bottom', <path key="b" d="M4 20h16M7 5v11h3.5V5zM13.5 9v7H17V9z" />],
];
/** Several things put on one line, or as far from each other as the next. */
function Align({ map, close }: PanelProps) {
 return <div className="wb-choices"><div className="wb-edges" role="group" aria-label={say('align')}>{edges.map(([edge, icon]) => { const label = say(`align_${edge}` as Parameters<Say>[0]); return <button key={edge} type="button" className="wb-btn" aria-label={label} title={label} onClick={() => { map.align(edge); close(); }}><Icon>{icon}</Icon></button>; })}</div>
  <button type="button" className="wb-choice" disabled={map.get().picked.size < 3} onClick={() => { map.space('x'); close(); }}>{say('spaceAcross')}</button><button type="button" className="wb-choice" disabled={map.get().picked.size < 3} onClick={() => { map.space('y'); close(); }}>{say('spaceDown')}</button></div>;
}

export const align: Action = { key: 'align', label: (_, words) => words('align'), shown: view => view.state.board.edits && view.picked.size > 1, Panel: Align, icon: () => <Icon>{edges[0][1]}</Icon> };
