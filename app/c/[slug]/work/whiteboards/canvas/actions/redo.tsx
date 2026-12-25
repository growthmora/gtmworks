import type { Action } from '../action';
import { Icon } from '../line-icon';

export const redo: Action = {
 key: 'redo', keys: 'Ctrl Shift Z', label: (_, say) => say('redo'), off: view => !view.redo, run: map => map.redo(),
 icon: () => <Icon><path d="M15.5 5L20 9.5 15.5 14" /><path d="M20 9.5H10a5.5 5.5 0 0 0 0 11h3" /></Icon>,
};
