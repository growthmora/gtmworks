import { takeUp, type Action } from '../action';
import { Icon } from '../line-icon';

export const frame: Action = {
 key: 'frame', keys: 'F', label: (_, say) => say('kind_frame'), pressed: view => view.tool?.is === 'put' && view.tool.kind === 'frame', run: (map, keyboard, at) => takeUp(map, keyboard, 'frame', at),
 icon: () => <Icon><path d="M7.5 3.5v17M16.5 3.5v17M3.5 7.5h17M3.5 16.5h17" /></Icon>,
};
