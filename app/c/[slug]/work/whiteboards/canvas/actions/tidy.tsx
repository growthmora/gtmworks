import { tidy as tidied } from '@/lib/whiteboards/acts.mjs';
import type { Action } from '../action';
import { Icon } from '../line-icon';

export const tidy: Action = {
 key: 'tidy', label: (_, say) => say('tidy'), off: view => ![...view.nodes.values()].some(node => node.pinned && node.parent), run: map => { const { state, nodes } = map.get(); map.act(tidied(state, nodes), { hold: state.board.root }); },
 icon: () => <Icon><path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6z" /><path d="M18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8zM5 15v4M3 17h4" /></Icon>,
};
