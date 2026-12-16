export declare function latestActivity<T extends { id: number, created_at: string }>(rows: T[], since: string, n?: number): T[];
export declare function agentLogFilter(agent: string): string;
export type DetailsTab = 'activity' | 'tasks' | 'files' | 'memory' | 'log';
export declare function pickTab(value: unknown): DetailsTab;
export declare function fileSize(bytes: number): string;
export declare function worksWith(facts: { alone: boolean, me: string, members: { person_id: string, role: string }[], access: string[] }): 'you' | 'team';
export function agentTurns(turns: { conversation: string; agent: string; since: number | null; team: boolean }[], agent: string): {
 privateOpen: string[];
 run: (mine: boolean) => { startedAt?: string; mine: boolean } | undefined;
};
