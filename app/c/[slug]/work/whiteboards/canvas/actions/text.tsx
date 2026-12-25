import { takeUp, type Action } from '../action';
import { Icon } from '../line-icon';

export const text: Action = {
 key: 'text', keys: 'T', label: (_, say) => say('kind_text'), pressed: view => view.tool?.is === 'put' && view.tool.kind === 'text', run: (map, keyboard, at) => takeUp(map, keyboard, 'text', at),
 icon: () => <Icon><path d="M5 7.5V5h14v2.5M12 5v14M9 19h6" /></Icon>,
};
