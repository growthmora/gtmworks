import { mapOnly, type Action } from '../action';
import { Icon } from '../line-icon';

export const addChild: Action = {
 key: 'child', keys: 'Tab', words: true, label: (_, say) => say('addChild'), shown: mapOnly, off: view => !view.chosen, run: map => map.addChild(),
 icon: () => <Icon><rect x="3" y="8.5" width="8" height="7" rx="2" /><path d="M11 12h3.5" /><path d="M18.5 8.5v7M15 12h7" /></Icon>,
};
