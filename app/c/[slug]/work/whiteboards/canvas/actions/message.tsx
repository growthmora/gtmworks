import { boxBeside } from '@/app/beside-board';
import { type Action } from '../action';
import { carriedOf } from '../carried-nodes';
import { Icon } from '../line-icon';

/** What is chosen put into the message of the chat beside the board (#5173), as a drop onto its box does. For whoever has that box, one
 * who only reads the board included. */
export const message: Action = {
 key: 'message', label: (_, say) => say('addToMessage'), shown: view => Boolean(carriedOf(view).length && boxBeside()),
 run: map => { const things = carriedOf(map.get()); map.finish(); void map.flush(); boxBeside()?.box.add(things); },
 icon: () => <Icon><path d="M20 11.5V7a2.5 2.5 0 0 0-2.5-2.5h-11A2.5 2.5 0 0 0 4 7v7a2.5 2.5 0 0 0 2.5 2.5H8V20l4-3.5h1" /><path d="M18 14.5v6M15 17.5h6" /></Icon>,
};
