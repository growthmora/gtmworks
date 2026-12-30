import type { Action } from '../action';
import { Icon } from '../line-icon';

export const arrow: Action = {
 key: 'arrow', barOnly: true, keys: 'A', label: (_, say) => say('kind_arrow'), pressed: view => view.tool?.is === 'join', run: map => map.startJoin(),
 icon: () => <Icon><path d="M5 19L18.5 5.5M10.5 5h8.5v8.5" /></Icon>,
};
