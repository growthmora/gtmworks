import { chosenOf, onMap, type Action } from '../action';
import { Icon } from '../line-icon';

export const fold: Action = {
 key: 'fold', keys: 'Space', label: (view, say) => say(chosenOf(view)?.hides ? 'unfold' : 'fold'), shown: onMap, roomy: () => true, off: view => { const node = chosenOf(view); return !node?.parent || !node.kids; }, run: map => map.fold(),
 icon: view => chosenOf(view)?.hides ? <Icon><circle cx="12" cy="12" r="8.5" /><path d="M12 8.5v7M8.5 12h7" /></Icon> : <Icon><circle cx="12" cy="12" r="8.5" /><path d="M8.5 12h7" /></Icon>,
};
