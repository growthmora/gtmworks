export function orderAgents<T extends { name: string, is_default: boolean }>(agents: T[]): T[];
export function recentDay(value: string, now?: Date): 'today' | 'yesterday' | 'earlier';
export function dayGroup(value: string, now?: Date, locale?: string): 'today' | 'yesterday' | 'thisWeek' | 'thisMonth' | 'older';
export function groupRecents<T extends { at: string, pinned?: boolean }>(conversations: T[], now?: Date): { day: 'pinned' | 'today' | 'yesterday' | 'thisWeek' | 'thisMonth' | 'older', items: T[] }[];
export function conversationUnread(conversation: { at: string, readAt: string | null, archived: boolean }): boolean;
export function conversationAt(input: { session: string | null, heardAt: number | null, last: string }): string;
export function snoozePresets(now?: Date, locale?: string): { key: 'laterToday' | 'tomorrow' | 'nextWeek', at: string }[];
export function settleSnooze(input: { at: string, readAt: string | null, snoozedAt?: string | null, snoozedUntil?: string | null, archived: boolean }, now?: Date): { at: string, unread: boolean, snoozed: false } | { at: string, unread: false, snoozed: true, snoozedUntil: string };
export function sidebarChats<T extends { archived: boolean, pinned: boolean, unread: boolean, asks?: boolean, snoozedUntil?: string, status?: 'running' | 'waiting' | 'idle' }>(chats: T[], newest?: number, fits?: ((chat: T) => boolean) | null): T[];
export type CompanyAgent = { id: string, connection_id: string, name: string, is_default: boolean, requested_by: string | null, requester_opened_at: string | null, template: string | null };
export function isNewFor(agent: { is_default: boolean, requested_by?: string | null, requester_opened_at?: string | null }, person: string): boolean;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function companyAgents(db: any, company: string): Promise<CompanyAgent[]>;
export function waitingLabel(count: number): [string, ...unknown[]];
export const moreSections: readonly (readonly [string, string, 'home' | 'folder' | 'bulb' | 'review' | 'cpu' | 'team' | 'gear' | 'shield'])[];

// The person's own view of the sidebar (#3426).
export type SidebarSection = 'agents' | 'projects' | 'conversations' | 'addons' | 'more';
export type ConversationView = { sort: 'activity' | 'created' | 'name', group: 'day' | 'status' | 'label' | 'agent' | 'person' | 'project' | 'none', then: 'day' | 'status' | 'label' | 'agent' | 'person' | 'project' | 'none', rows: 'one' | 'two', unread: boolean, agents: string[], everyone: boolean, people: string[], labels: string[], folded: string[] };
export type SavedView = { id: string, name: string, conversations: Omit<ConversationView, 'folded'> };
export type SidebarView = {
 conversations: ConversationView,
 projects: { sort: 'activity' | 'name' | 'manual', agents: string[], order: string[] },
 sections: { order: SidebarSection[], hidden: SidebarSection[], folded: (SidebarSection | 'open:agents')[] },
 saved: SavedView[],
};
export const sidebarSections: readonly SidebarSection[];
export const savedViewMost: number;
export const defaultSidebarView: SidebarView;
export function agentsByName(view: SidebarView, phone: boolean): boolean;
export function toggleAgentNames(view: SidebarView, phone: boolean): SidebarView;
export function firstAgents<T>(agents: readonly T[], busy: (agent: T) => boolean): T[];
export function lastUsedAgents(agents: readonly string[], chats: readonly { at: string, agent?: string }[]): Set<string>;
export function sidebarView(value: unknown, options?: { admin?: boolean }): SidebarView;
export function addSavedView(view: SidebarView, name: string, id: string, seen?: SidebarView['conversations']): SidebarView;
export function renameSavedView(view: SidebarView, id: string, name: string): SidebarView;
export function updateSavedView(view: SidebarView, id: string, seen?: SidebarView['conversations']): SidebarView;
export function removeSavedView(view: SidebarView, id: string): SidebarView;
export function applySavedView(view: SidebarView, id: string, options?: { people?: string[] | null, labels?: string[] | null }): SidebarView;
export function conversationsFiltered(view: SidebarView): boolean;
export function projectsFiltered(view: SidebarView): boolean;
export function moveTo<T>(list: T[], key: T, to: number): T[];
export function moveBy<T>(list: T[], key: T, by: number): T[];
export type ConversationGroup<T> = { key: string, name?: string, color?: string, items: T[], groups?: ConversationGroup<T>[] };
export type Standing = 'waiting' | 'unanswered' | 'working' | 'finished' | '';
type Stands = { owner?: string, unread?: boolean, asks?: boolean, unanswered?: boolean, snoozedUntil?: string, status?: 'running' | 'waiting' | 'idle' };
export const defaultGroup: 'status';
export const defaultRows: 'two';
export const quietFirst: number;
export const quietMore: number;
export function standingOf(chat: Stands, person?: string): Standing;
export function waitsOnReader(chat: Stands, person?: string): boolean;
export function waitsOnOwner(chat: Stands, person?: string): boolean;
export function standingCounts(chats: readonly Stands[], person?: string): { waiting: number, finished: number };
export function isQuiet(view: SidebarView, key: string, under?: string | null): boolean;
export function groupFolded(view: SidebarView, key: string, under?: string | null): boolean;
export function toggleGroup(view: SidebarView, key: string, under?: string | null): SidebarView;
export function sinceMoved(at: string, now?: Date): [string, ...number[]];
export function dayAhead(value: string, now?: Date): 'today' | 'tomorrow' | 'week' | 'later';
export type GroupPlace = { key: string, name?: string, color?: string, ids: string[], groups?: GroupPlace[] };
export function placesOf<T extends { id: string }>(groups: ConversationGroup<T>[]): GroupPlace[];
export function isPlaced(places: GroupPlace[], id: string): boolean;
export function drawPlaces<T extends { id: string }>(places: GroupPlace[], groups: ConversationGroup<T>[]): ConversationGroup<T>[];
export function movePlaces<T extends { id: string }>(places: GroupPlace[], groups: ConversationGroup<T>[], ids: readonly string[]): GroupPlace[];
export function arrangeConversations<T extends { id: string, at: string, created?: string, title?: string, agent?: string, owner?: string, ownerName?: string, pinned?: boolean, unread?: boolean, asks?: boolean, snoozedUntil?: string, status?: 'running' | 'waiting' | 'idle', labels?: readonly { id: string, name?: string, color?: string }[] }>(chats: T[], view: SidebarView,
 options?: { now?: Date, agents?: { id: string, name: string }[], people?: readonly { id: string, name: string }[], projects?: { key: string, name: string }[], projectOf?: (id: string) => { key: string } | null, person?: string, labels?: readonly { id: string, name: string, color?: string }[] }): { groups: ConversationGroup<T>[], snoozed: T[], hidden: number };
export function arrangeProjects<T extends { key: string, agent: string, name: string }>(projects: T[], view: SidebarView, activity?: Record<string, string>): { shown: T[], hidden: number };
