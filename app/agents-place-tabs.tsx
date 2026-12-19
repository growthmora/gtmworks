'use client';
import { useEffect, type KeyboardEvent as KeyEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { agentPageTabs, agentPageHref, type AgentPageTab } from '@/lib/agent-page.mjs';
import { holdLeave } from './settings-draft';

const labels: Record<AgentPageTab, string> = {
 activity: 'agentsPlaceTabActivity', tasks: 'agentsPlaceTabTasks', files: 'agentsPlaceTabFiles', memory: 'agentsPlaceTabMemory',
 routines: 'agentsPlaceTabRoutines', tools: 'agentsPlaceTabTools', learning: 'agentsPlaceTabLearning', log: 'agentsPlaceTabLog', settings: 'agentsPlaceTabSettings',
};

// The nine tabs of an Agent's page (#3707; design-reference-layout: app/agents.js, .ag-tabs). Each is a link to its own
// address, so a reload, a link or a test opens the same tab; the arrow keys, Home and End move between them and leave the
// focus on the one chosen, as the design's tablist does. Leaving the Settings tab while its draft differs is held, as
// every way out of a settings page is (app/settings-draft).
// The tab a key chose: the page is drawn again at the tab's address, so the focus is given back once it is there.
let focusOn: string | null = null;

export function AgentPageTabs({ slug, agent, tab, name }: { slug: string, agent: string, tab: AgentPageTab, name: string }) {
 const { t } = useI18n(); const router = useRouter();
 useEffect(() => { if (focusOn !== tab) return; focusOn = null; document.getElementById(`agt-${tab}`)?.focus(); }, [tab]);
 const move = (event: KeyEvent<HTMLAnchorElement>) => {
  const at = agentPageTabs.indexOf(tab), last = agentPageTabs.length - 1;
  const to = event.key === 'ArrowRight' ? (at + 1) % agentPageTabs.length : event.key === 'ArrowLeft' ? (at + last) % agentPageTabs.length
   : event.key === 'Home' ? 0 : event.key === 'End' ? last : -1;
  if (to < 0) return;
  event.preventDefault();
  const next = agentPageTabs[to];
  if (next !== tab && holdLeave(t('settingsSaveFirst'))) return;
  focusOn = next;
  router.replace(agentPageHref(slug, agent, next));
  document.getElementById(`agt-${next}`)?.focus();
 };
 return <div className="ag-tabs" role="tablist" aria-label={t('agentsPlaceTabs', name)}>{agentPageTabs.map(key =>
  <Link key={key} replace role="tab" id={`agt-${key}`} className="ag-tab" href={agentPageHref(slug, agent, key)} aria-selected={tab === key} aria-controls="agp" tabIndex={tab === key ? 0 : -1} onKeyDown={move}
   onClick={event => { if (key !== tab && holdLeave(t('settingsSaveFirst'))) event.preventDefault(); }}>{t(labels[key])}</Link>)}</div>;
}
