import { toast } from '@/app/toast';
import { say } from '../words';
import type { BoardMap } from './store';

const joins = (map: BoardMap) => [...map.get().state.things.values()].filter(thing => thing.data.join).length;
/** What is chosen deleted. The Task or the Plan card a node was joined to is never touched (#5053), and the person is told so. */
export function takeAway(map: BoardMap) { const before = joins(map); map.remove(); const went = before - joins(map); if (went > 0) toast(say(went === 1 ? 'workStays' : 'worksStay')); }
