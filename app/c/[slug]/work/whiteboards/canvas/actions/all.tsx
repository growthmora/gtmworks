import type { Action } from '../action';
import { Icon } from '../line-icon';

export const all: Action = {
 key: 'all', keys: 'Ctrl A', label: (_, say) => say('selectAll'), off: view => view.nodes.size < 2, run: map => map.all(),
 icon: () => <Icon><rect x="4" y="4" width="16" height="16" rx="2" strokeDasharray="3 2.6" /><rect x="8.5" y="8.5" width="7" height="7" rx="1" /></Icon>,
};
