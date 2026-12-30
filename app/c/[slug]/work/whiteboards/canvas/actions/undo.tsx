import type { Action } from '../action';
import { Icon } from '../line-icon';

export const undo: Action = {
 key: 'undo', keys: 'Ctrl Z', label: (_, say) => say('undo'), off: view => !view.undo, run: map => map.undo(),
 icon: () => <Icon><path d="M8.5 5L4 9.5 8.5 14" /><path d="M4 9.5h10a5.5 5.5 0 0 1 0 11h-3" /></Icon>,
};
