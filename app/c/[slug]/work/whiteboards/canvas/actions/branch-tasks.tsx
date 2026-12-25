import { makesTasks } from '@/lib/whiteboards/branch-tasks.mjs';
import type { Action } from '../action';
import { Icon } from '../line-icon';

/** A branch, or several chosen nodes, made into Tasks that wait for each other (#5149), in the window of ../tasks-window.tsx. */
export const branchTasks: Action = {
 key: 'branchTasks', label: (_, words) => words('branchTasks'), shown: view => view.state.board.edits && view.may.task && makesTasks(view, view.picked), run: map => map.branch([...map.get().picked]),
 icon: () => <Icon><rect x="3.5" y="4" width="8" height="5" rx="1.5" /><rect x="12.5" y="15" width="8" height="5" rx="1.5" /><path d="M7.5 9v5a3.5 3.5 0 0 0 3.5 3.5h1.5M9 13l-1.5 1.5" /></Icon>,
};
