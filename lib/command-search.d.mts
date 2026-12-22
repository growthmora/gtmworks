export type BoxGroup = 'conversations' | 'messages' | 'views' | 'posts' | 'make' | 'boards' | 'cards' | 'tasks' | 'people' | 'actions' | 'apps' | 'roles' | 'settings';
export type BoxEntry = { group: BoxGroup, id: string, name: string, href: string, line?: string, icon?: string, face?: string, at?: string, words?: string, app?: string, person?: string, make?: 'post' | 'idea' | 'agent' };
export const perGroup: number;
export function findInBox<T extends { group: string, name: string }>(entries: T[], query: unknown): { words: string[], groups: { group: BoxGroup, items: T[] }[], items: T[] };
export function matchSpan(name: string, word: unknown): [number, number] | null;
export function boxEntries(who: { slug: string, role: string, writer: boolean, installOwner?: boolean, plan?: boolean, agents: { id: string, name: string, main: boolean }[], roles?: { id: string, name: string, words: string }[], added?: { key: string, name: string }[], t: (key: string, ...values: unknown[]) => string }): BoxEntry[];
export function keepRecent(kept: BoxEntry[], entry: BoxEntry): BoxEntry[];
export function recentEntries(kept: unknown, pool: BoxEntry[]): BoxEntry[];
export function workEntries(found: { slug: string, t: (key: string, ...values: unknown[]) => string, posts?: { id: string, title: string, line: string }[], kanban?: { slug: string, name: string }[], tasks?: { id: string, title: string, board?: { slug: string, name: string } }[], planBoards?: { id: string, name: string }[], planCards?: { id: string, name: string, list?: { name: string }, board?: { name: string } }[], people?: { id: string, name: string, role: string }[] }): BoxEntry[];
