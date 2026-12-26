import { chosenOf, onMap, type Action } from '../action';
import { Icon } from '../line-icon';

/** On a phone two taps on a node's title write it, so the bar has room for its level (#5239). */
export const edit: Action = {
 key: 'edit', keys: 'F2', label: (view, say) => say(!onMap(view) && chosenOf(view)?.thing.kind === 'image' ? 'describeImage' : 'editNode'), shown: view => view.state.board.edits && view.picked.size < 2, roomy: onMap, off: view => !view.chosen, run: map => map.edit(),
 icon: () => <Icon><path d="M15.5 5.5l3 3L8 19l-4 1 1-4z" /><path d="M13.5 7.5l3 3" /></Icon>,
};
