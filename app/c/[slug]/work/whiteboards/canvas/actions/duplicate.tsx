import { onMap, type Action } from '../action';
import { Icon } from '../line-icon';

export const duplicate: Action = {
 key: 'duplicate', keys: 'Ctrl D', label: (_, say) => say('duplicate'), roomy: onMap, off: view => !view.picked.size || view.chosen === view.state.board.root, run: map => map.duplicate(),
 icon: () => <Icon><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" /></Icon>,
};
