import type { Thing } from '@/lib/whiteboards/doc.mjs';
import { levelOf, type Level } from '@/lib/whiteboards/levels.mjs';
import { say } from '../words';
import { Icon } from './line-icon';

/** The mark of a node's level (#5239), always beside its word, in the bar, the menu and the panel: a target, a way, a fork, and what is handed in. */
export function LevelIcon({ level }: { level: Level }) {
 return <Icon>{level === 'goal' ? <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.2" /></>
  : level === 'strategy' ? <><circle cx="6.5" cy="18" r="2" /><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h8.5" /><path d="M15 3.5L17.5 6 15 8.5" /></>
  : level === 'decision' ? <><path d="M12 20v-6.5L6 7.5V4.5M12 13.5l6-6V4.5" /><path d="M3.8 6.5L6 4.3l2.2 2.2M15.8 6.5L18 4.3l2.2 2.2" /></>
  : <><path d="M12 4v10M8.5 10.5L12 14l3.5-3.5" /><path d="M4.5 14.5V18a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-3.5" /></>}</Icon>;
}
/** A node's title as it is read out, its level before it. */
export function nodeSaid({ data }: Thing, central: boolean): string {
 const title = String(data.title || say(central ? 'centralTopic' : 'untitledNode')); const level = levelOf(data.level); return level ? say('levelTitle', say(`level_${level}`), title) : title;
}
