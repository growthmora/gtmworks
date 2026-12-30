import { chosenOf, onMap, type Action } from '../action';
import { takeAway } from '../take-away';
import { Icon } from '../line-icon';

export const remove: Action = {
 key: 'remove', keys: 'Delete', label: (view, say) => say(!onMap(view) ? 'removeThings' : chosenOf(view)?.kids ? 'removeBranch' : 'removeNode'), off: view => onMap(view) && !chosenOf(view)?.parent, run: takeAway,
 icon: () => <Icon><path d="M4.5 7h15" /><path d="M9.5 7V4.5h5V7" /><path d="M6.5 7l1 12.5h9l1-12.5" /></Icon>,
};
