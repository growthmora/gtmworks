import type { Agreement } from '@/lib/whiteboards/agreement.mjs';
import { agreementOf } from '@/lib/whiteboards/agreement.mjs';
import { cameBack, type Back as Of } from '@/lib/whiteboards/came-back.mjs';
import type { Thing } from '@/lib/whiteboards/doc.mjs';
import { counted } from '../words';
import type { View } from './store';
import type { Work } from './store-loose';

// Where a Goal, a Strategy or a Decision of the open board stands now (#5241, #5243): from its marks, its words, the reader's own day and what
// came back to it, which the page holds.
export type Back = Of<Work>;
/** @see agreementOf */
export const standingOf = ({ state, works, today }: Pick<View, 'state' | 'works' | 'today'>, thing: Thing): Agreement<Back> | null => agreementOf(thing, today, cameBack(state, works).get(thing.id));
/** Why it needs a look, when work came back to it. */
export const cameSaid = (back: readonly Back[]) => back.every(one => one.kind === 'task') ? counted('cameTaskOne', 'cameTaskMany', back.length) : counted('camePieceOne', 'camePieceMany', back.length);
