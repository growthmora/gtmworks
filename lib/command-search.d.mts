export type BoxGroup = 'conversations' | 'messages' | 'views' | 'actions' | 'apps' | 'roles' | 'settings';
export type BoxEntry = { group: BoxGroup, id: string, name: string, href: string, line?: string, icon?: string, face?: string, at?: string, words?: string, app?: string };
export const perGroup: number;
export function findInBox<T extends { group: string, name: string }>(entries: T[], query: unknown): { words: string[], groups: { group: BoxGroup, items: T[] }[], items: T[] };
export function matchSpan(name: string, word: unknown): [number, number] | null;
export function boxEntries(who: { slug: string, role: string, writer: boolean, installOwner?: boolean, agents: { id: string, name: string, main: boolean }[], roles?: { id: string, name: string, words: string }[], added?: { key: string, name: string }[], t: (key: string, ...values: unknown[]) => string }): BoxEntry[];
export function keepRecent(kept: BoxEntry[], entry: BoxEntry): BoxEntry[];
export function recentEntries(kept: unknown, pool: BoxEntry[]): BoxEntry[];
