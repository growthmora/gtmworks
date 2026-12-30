import type { Action } from '../action';
import { lastCopied } from '../clipboard';
import { putClip } from '../images';
import { Icon } from '../line-icon';

/** What was last copied on a whiteboard, put here. The clipboard itself is read by Ctrl V alone: a page may not read it unasked. */
export const paste: Action = {
 key: 'paste', keys: 'Ctrl V', label: (_, say) => say('paste'), shown: view => view.state.board.edits && lastCopied() !== null, run: (map, _, at) => { const clip = lastCopied(); if (clip) void putClip(map, clip, at, true); },
 icon: () => <Icon><path d="M9 5H6.5A1.5 1.5 0 0 0 5 6.5v12A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-12A1.5 1.5 0 0 0 17.5 5H15" /><rect x="9" y="3.5" width="6" height="3.5" rx="1" /></Icon>,
};
