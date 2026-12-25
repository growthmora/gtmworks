import type { ReactNode } from 'react';
import { shapes } from '@/lib/whiteboards/kinds/shape.mjs';
import { say, type Say } from '../../words';
import { firstLook } from '@/lib/whiteboards/kinds.mjs';
import { takeUp, type Action, type PanelProps } from '../action';
import { Icon } from '../line-icon';

const drawn: Record<string, ReactNode> = { rectangle: <rect x="4" y="6.5" width="16" height="11" />, rounded: <rect x="4" y="6.5" width="16" height="11" rx="4" />, circle: <circle cx="12" cy="12" r="7.5" />, diamond: <path d="M12 4l8 8-8 8-8-8z" /> };
/** One button for every shape: which one is asked for as it is pressed. */
function Shapes({ map, close, at }: PanelProps) {
 return <div className="wb-choices" role="group" aria-label={say('shapes')}>{shapes.map(shape => <button key={shape} type="button" className="wb-choice" onClick={event => { close(); takeUp(map, Boolean(at) || event.detail === 0, 'shape', at, { ...firstLook('shape'), shape }); }}><Icon>{drawn[shape]}</Icon><span>{say(`shape_${shape}` as Parameters<Say>[0])}</span></button>)}</div>;
}

export const shape: Action = {
 key: 'shape', keys: 'S', label: (_, words) => words('shapes'), pressed: view => view.tool?.is === 'put' && view.tool.kind === 'shape', Panel: Shapes,
 icon: () => <Icon><rect x="4" y="4" width="10" height="9" rx="1.5" /><circle cx="15" cy="15" r="5" /></Icon>,
};
