import { agreementOf } from '@/lib/whiteboards/agreement.mjs';
import { inOrder } from '@/lib/whiteboards/doc.mjs';
import type { Action } from '../action';
import { Icon } from '../line-icon';
import type { View } from '../store';

let last: { state: View['state'], today: string, due: string[] } | null = null;
/** The nodes whose day to look again has come (#5241), in the order the map is read, one in a folded branch among them. */
export function dueOf({ state, kids, today }: View): string[] {
 if (last?.state !== state || last.today !== today) last = { state, today, due: inOrder(kids, state.board.root).filter(id => { const thing = state.things.get(id); return thing && agreementOf(thing, today)?.state === 'look'; }) };
 return last.due;
}
/** How many nodes need a look, there only while one does; each press opens the next of them, whose panel holds the three answers. */
export const look: Action = {
 key: 'look', label: (view, say) => say('needsLook', dueOf(view).length), words: true, shown: view => dueOf(view).length > 0,
 icon: view => <><Icon><path d="M3.5 12S6.6 6.5 12 6.5 20.5 12 20.5 12 17.4 17.5 12 17.5 3.5 12 3.5 12z" /><circle cx="12" cy="12" r="2.4" /></Icon><b className="wb-btn__n">{dueOf(view).length}</b></>,
 run: map => { const view = map.get(); const due = dueOf(view); const at = due.indexOf(view.opened ?? view.chosen ?? ''); const order = inOrder(view.kids, view.state.board.root); const from = order.indexOf(view.opened ?? view.chosen ?? '');
  map.open(at >= 0 ? due[(at + 1) % due.length] : due.find(id => order.indexOf(id) > from) ?? due[0]); },
};
