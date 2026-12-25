import { chosenOf, onMap, type Action } from '../action';
import { Icon } from '../line-icon';

/** Opens a node beside the map (#5207, ../node-panel.tsx), for whoever may read the board. */
export const open: Action = {
 key: 'open', keys: 'Shift Enter', label: (_, words) => words('openNode'), shown: onMap, off: view => !chosenOf(view), run: map => map.open(),
 icon: () => <Icon><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><path d="M13.5 5v14M16 9h2M16 12h2" /></Icon>,
};
