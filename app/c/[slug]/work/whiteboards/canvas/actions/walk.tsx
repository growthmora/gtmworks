import { walks } from '@/lib/whiteboards/walk.mjs';
import type { Action } from '../action';
import { Icon } from '../line-icon';

/** The board from the top down, a page at a time (#5244, ../walk.tsx), for whoever may read it, while it has a Goal or a Strategy. */
export const walk: Action = {
 key: 'walk', words: true, label: (_, say) => say('walk'), shown: view => walks(view.state.things), run: map => map.walk(true),
 icon: () => <Icon><rect x="3.5" y="4.5" width="17" height="12" rx="2" /><path d="M10.5 8l4 2.5-4 2.5zM9 20h6" /></Icon>,
};
