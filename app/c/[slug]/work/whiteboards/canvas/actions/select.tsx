import type { Action } from '../action';
import { Icon } from '../line-icon';

/** Several things at once (#5052): a box drawn round them, or a press on each. With a keyboard, Shift does it for a moment. */
export const select: Action = {
 key: 'select', barOnly: true, keys: 'Shift', label: (_, say) => say('selectSeveral'), pressed: view => view.tool?.is === 'select', run: (map, keyboard) => { if (keyboard) map.all(); else map.tool(map.get().tool?.is === 'select' ? null : { is: 'select' }); },
 icon: () => <Icon><path d="M4.5 8V5.5a1 1 0 0 1 1-1H8M11 4.5h2M16 4.5h2.5a1 1 0 0 1 1 1V8M19.5 11v2M4.5 11v2M4.5 16v2.5a1 1 0 0 0 1 1H8M11 19.5h1.5" /><path d="M14 13.5l6 2.4-2.6 1.1-1.1 2.6z" /></Icon>,
};
