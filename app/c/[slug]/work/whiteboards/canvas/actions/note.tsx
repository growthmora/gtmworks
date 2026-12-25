import { takeUp, type Action } from '../action';
import { Icon } from '../line-icon';

export const note: Action = {
 key: 'note', keys: 'N', label: (_, say) => say('kind_note'), pressed: view => view.tool?.is === 'put' && view.tool.kind === 'note', run: (map, keyboard, at) => takeUp(map, keyboard, 'note', at),
 icon: () => <Icon><path d="M4.5 6a1.5 1.5 0 0 1 1.5-1.5h12A1.5 1.5 0 0 1 19.5 6v7.5l-6 6H6A1.5 1.5 0 0 1 4.5 18z" /><path d="M13.5 19.5v-4.5a1.5 1.5 0 0 1 1.5-1.5h4.5" /></Icon>,
};
