import type { ReactNode } from 'react';
import type { AgentDetailsView } from '@/app/agent-details-drawn';
import type { DetailsTab } from '@/lib/agent-details.mjs';

// An Agent's details whose tabs a test writes itself (#5784): what a panel does with its tabs is proved apart from what they draw, which
// agent-details-drawn.test.tsx proves. A test takes them with `vi.mock('@/app/agent-details-drawn', () => import('./given-tabs'))`.
type Tabs = Partial<Record<DetailsTab, ReactNode>>;
export const givenTabs = (tabs: Tabs) => ({ status: 'idle', tab: 'activity', log: [], tabs }) as unknown as AgentDetailsView;
export const AgentDetailsTab = ({ view, tab }: { view: AgentDetailsView, tab: DetailsTab }) => (view as unknown as { tabs: Tabs }).tabs[tab];
