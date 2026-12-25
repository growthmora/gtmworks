import type { Action } from '../action';
import { Icon } from '../line-icon';

export const archived: Action = {
 key: 'restore', barOnly: true, words: true, label: (_, say) => say('restore'), shown: view => view.state.board.restores, run: map => void map.whole('restore'),
 icon: () => <Icon><path d="M4 12a8 8 0 1 0 2.3-5.6" /><path d="M4 4.5V9h4.5" /></Icon>,
};
