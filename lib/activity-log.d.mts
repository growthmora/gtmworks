export type LogValue = { text: string } | { key: string, values?: (string | LogValue)[], proper?: true };
export type LogRow = { id: number, created_at: string, actor_kind: 'person' | 'agent' | 'system', actor_id: string | null, actor_name?: string | null, subject: 'card' | 'member' | 'agent' | 'company', card_id?: number | null, person_id?: string | null, agent_id?: string | null, action: string, details?: Record<string, unknown> | null, body?: string | null, source?: string, source_id?: number, via?: string | null, knowledge?: { old: string, new: string } | 'older' };
// The thing a line is about that a page of Settings opens (#3370): an App, a Routine, an Agent or a Member, or a Task on its
// Kanban board (#5283). A line whose
// thing is gone says so in its own words and carries no link.
export type LogLink = { inAct?: string } & (
 | { kind: 'app', key: string }
 | { kind: 'routine', agent: string, id: string }
 | { kind: 'agent', id: string, tab?: 'advanced' }
 | { kind: 'member', id: string }
 | { kind: 'task', id: string, board: string }
 // Where an Agent changed something outside (#5939): a private Conversation the reader may open, or an Agent's Team chat.
 | { kind: 'chat', id: string }
 | { kind: 'team', agent: string });
export type LogLine = { act: [string, ...LogValue[]], obj?: string, from?: LogValue, to?: LogValue, note?: string, skill?: { agent: string, name: string }, link?: LogLink };
export function describeEntry(row: Pick<LogRow, 'action' | 'subject' | 'details' | 'body' | 'person_id' | 'agent_id'>, names?: { name?: (id: string) => string | undefined, agentName?: (id: string) => string | undefined, withheld?: string }): LogLine;
export const logKinds: string[];
export const outsideKind: 'outside';
export const logKindLabels: Record<string, string>;
export function actionsOfKind(kind: string): string[] | undefined;
export function parseKind(value: unknown): string;
export function automaticLineKey(action: string): string | undefined;
export type Who = { kind: 'all' } | { kind: 'system' } | { kind: 'person' | 'agent' | 'about', id: string };
export function parseWho(value: unknown): Who;
export function whoValue(who: Who): string;
export const logPageSize: number;
export function logCursor(row: { created_at: string, id: number }): string;
export function parseBefore(value: unknown): { at: string, id: string } | null;
export type LogPeriod = { key: 'all' } | { key: 'today' | '7' | '30' | 'range', zone: string, fromDay: string, toDay: string, from: string, to: string };
export function parseLogPeriod(value?: { period?: unknown, from?: unknown, to?: unknown, tz?: unknown }, now?: Date): LogPeriod;
export function matchesFilters(row: Pick<LogRow, 'actor_kind' | 'actor_id' | 'agent_id' | 'card_id'>, who: Who, card: number | null): boolean;
export function dayEnd(day: string, zone?: string): string;
export function daysBack(day: string, today: string): number;
export function groupByDay<T extends { id: number, created_at: string }>(rows: T[], timeZone?: string): { day: string, items: T[] }[];
export function logEmptyNote(rows: { companyRows: number | null }): 'noMatch' | 'empty';
