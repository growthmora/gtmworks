import type { Action } from '../action';
import { Icon } from '../line-icon';

/** All of the board in sight; its button is in the zoom bar (../zoom.tsx). */
export const fit: Action = {
 key: 'fit', label: (_, say) => say('fit'), shown: () => true, run: map => map.fit(),
 icon: () => <Icon><path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" /></Icon>,
};
