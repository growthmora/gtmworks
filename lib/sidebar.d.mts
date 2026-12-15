export function orderAgents<T extends { is_default: boolean }>(agents: T[]): T[];
export function recentDay(value: string, now?: Date): 'today' | 'yesterday' | 'earlier';
export function groupRecents<T extends { at: string, pinned?: boolean }>(conversations: T[], now?: Date): { day: 'pinned' | 'today' | 'yesterday' | 'earlier', items: T[] }[];
export function conversationUnread(conversation: { at: string, readAt: string | null, archived: boolean }): boolean;
export function conversationAt(input: { session: string | null, heardAt: number | null, last: string }): string;
export function sidebarChats<T extends { archived: boolean, pinned: boolean, unread: boolean }>(chats: T[], newest?: number): T[];
export type CompanyAgent = { id: string, connection_id: string, name: string, is_default: boolean, requested_by: string | null, requester_opened_at: string | null, template: string | null };
export function isNewFor(agent: { is_default: boolean, requested_by?: string | null, requester_opened_at?: string | null }, person: string): boolean;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function companyAgents(db: any, company: string): Promise<CompanyAgent[]>;
export function waitingLabel(count: number): [string, ...unknown[]];
export const themeChoices: readonly ['light', 'dark', 'device'];
export const moreSections: readonly (readonly [string, string, 'home' | 'folder' | 'bulb' | 'review' | 'cpu' | 'team' | 'gear' | 'shield'])[];

// The person's own view of the sidebar (#3426).
export type SidebarSection = 'agents' | 'projects' | 'conversations' | 'addons' | 'more';
export type SidebarView = {
 conversations: { sort: 'activity' | 'created' | 'name', group: 'day' | 'agent' | 'project' | 'none', unread: boolean, agents: string[] },
 projects: { sort: 'activity' | 'name' | 'manual', agents: string[], order: string[] },
 sections: { order: SidebarSection[], hidden: SidebarSection[], folded: SidebarSection[] },
};
export const sidebarSections: readonly SidebarSection[];
export const foldingSections: readonly SidebarSection[];
export const conversationSorts: readonly SidebarView['conversations']['sort'][];
export const conversationGroups: readonly SidebarView['conversations']['group'][];
export const projectSorts: readonly SidebarView['projects']['sort'][];
export const defaultSidebarView: SidebarView;
export function sidebarView(value: unknown): SidebarView;
export function conversationsFiltered(view: SidebarView): boolean;
export function projectsFiltered(view: SidebarView): boolean;
export function moveTo<T>(list: T[], key: T, to: number): T[];
export function moveBy<T>(list: T[], key: T, by: number): T[];
export type ConversationGroup<T> = { key: string, agent?: string, project?: string, name?: string, items: T[] };
export function arrangeConversations<T extends { id: string, at: string, created?: string, title?: string, agent?: string, pinned?: boolean, unread?: boolean }>(chats: T[], view: SidebarView,
 options?: { now?: Date, agents?: { id: string, name: string }[], projects?: { key: string, name: string }[], projectOf?: (id: string) => { key: string } | null }): { groups: ConversationGroup<T>[], hidden: number };
export function arrangeProjects<T extends { key: string, agent: string, name: string }>(projects: T[], view: SidebarView, activity?: Record<string, string>): { shown: T[], hidden: number };
