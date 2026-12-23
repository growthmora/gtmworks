export type AgentPageTab = 'activity' | 'tasks' | 'files' | 'memory' | 'routines' | 'tools' | 'learning' | 'log' | 'settings';
export declare const agentPageTabs: AgentPageTab[];
export declare function pickAgentPageTab(value: unknown): AgentPageTab;
export declare function agentPageHref(slug: string, agent?: string | null, tab?: AgentPageTab): string;
export declare function agentPageAddress(parts: string[] | undefined): { agent: string | null, tab: AgentPageTab } | null;
export declare function legacyAgentHref(slug: string, query?: { section?: string, agent?: string, tab?: string }): string | null;
export declare const legacyAgentAnchors: Readonly<Record<string, AgentPageTab>>;
export declare const agentPageTabLabels: Record<AgentPageTab, string>;
