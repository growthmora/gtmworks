import { chosenOf, mapOnly, type Action } from '../action';
import { Icon } from '../line-icon';

export const addBeside: Action = {
 key: 'beside', keys: 'Enter', words: true, label: (_, say) => say('addBeside'), shown: mapOnly, off: view => !chosenOf(view)?.parent, run: map => map.addBeside(),
 icon: () => <Icon><rect x="5" y="3.5" width="14" height="7" rx="2" /><path d="M12 14v7M8.5 17.5h7" /></Icon>,
};
