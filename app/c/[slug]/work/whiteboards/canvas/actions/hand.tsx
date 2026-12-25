import { handOver } from '@/lib/hand-over-ask';
import { chosenOf, type Action } from '../action';
import type { View } from '../store';
import { Icon } from '../line-icon';

/** The words of the one thing chosen, or none: its own and its note's. */
const wordsOf = (view: View) => { const { title, note } = chosenOf(view)?.thing.data ?? {}; return [title, note].map(part => String(part ?? '').trim()).filter(Boolean).join('\n\n'); };

/** What a thing says, handed to an Agent (#5150) in the app's one window (app/hand-over.tsx). For whoever has that window, one who
 * only reads the board included. */
export const hand: Action = {
 key: 'hand', label: (_, say) => say('hand'), shown: view => Boolean(handOver() && chosenOf(view)), off: view => !wordsOf(view),
 run: map => { const view = map.get(); const chosen = chosenOf(view); const words = wordsOf(view); if (chosen && words) handOver()?.({ kind: 'node', words, name: view.state.board.title ?? undefined, href: location.pathname }); },
 icon: () => <Icon><path d="M8 11.5V6a1.5 1.5 0 0 1 3 0v5M11 10.5v-6a1.5 1.5 0 0 1 3 0v6M14 10.5V6a1.5 1.5 0 0 1 3 0v5.5" /><path d="M17 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.6a6 6 0 0 1-4.7-2.3l-3.3-4.2a1.6 1.6 0 0 1 2.4-2.1L8 13.8" /></Icon>,
};
