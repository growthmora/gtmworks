'use client';
import { useEffect, useRef, type KeyboardEvent as KeyEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { agentPageTabs, agentPageHref, agentPageTabLabels as labels, legacyAgentAnchors, type AgentPageTab } from '@/lib/agent-page.mjs';
import { holdLeave } from './settings-draft';


// The nine tabs of an Agent's page (#3707; design-reference-layout: app/agents.js, .ag-tabs). Each is a link to its own
// address, so a reload, a link or a test opens the same tab; the arrow keys, Home and End move between them and leave the
// focus on the one chosen, as the design's tablist does. Leaving the Settings tab while its draft differs is held, as
// every way out of a settings page is (app/settings-draft). An old Settings address at #set-h-skills or #set-h-tools
// opens the Learning or Tools tab (#4130).
// The tab a key chose: the page is drawn again at the tab's address, so the focus is given back once it is there.
let focusOn: string | null = null;

export function AgentPageTabs({ slug, agent, tab, name }: { slug: string, agent: string, tab: AgentPageTab, name: string }) {
 const { t } = useI18n(); const router = useRouter();
 // A phone shows six of the nine tabs: the strip is brought to the open one, so its page always says which tab it is on.
 const strip = useRef<HTMLDivElement>(null);
 useEffect(() => {
  const row = strip.current, open = row?.querySelector<HTMLElement>('[aria-selected="true"]'); if (!row || !open) return;
  row.scrollLeft += open.getBoundingClientRect().left + open.offsetWidth / 2 - row.getBoundingClientRect().left - row.clientWidth / 2;
 }, [tab]);
 // An old address whose fragment named the Settings group now lands on the tab that holds that part (#4130), and a
 // fragment of the page takes the focus and scrolls there once it is drawn, as Settings' frame gave one (#2063). The parts
 // above it are read one by one and push it down, so it is kept in place until they came or the person moves (#4440).
 useEffect(() => {
  let anchor = '';
  try { anchor = decodeURIComponent(location.hash.slice(1)); } catch { return; }
  const target = legacyAgentAnchors[anchor];
  if (target && target !== tab) { location.replace(`${agentPageHref(slug, agent, target)}#${anchor}`); return; }
  if (!anchor) return;
  let focused = false;
  const take = () => {
   const element = document.getElementById(anchor);
   if (!element) return;
   if (!focused) { focused = true; element.focus({ preventScroll: true }); }
   element.scrollIntoView({ block: 'start' });
  };
  take();
  const watcher = new MutationObserver(take);
  watcher.observe(document.body, { childList: true, subtree: true });
  const moves = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
  const stop = () => { watcher.disconnect(); clearTimeout(timer); for (const move of moves) document.removeEventListener(move, stop, true); };
  const timer = setTimeout(stop, 8000);
  for (const move of moves) document.addEventListener(move, stop, true);
  return stop;
 }, [slug, agent, tab]);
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
 return <div ref={strip} className="ag-tabs" role="tablist" aria-label={t('agentsPlaceTabs', name)}>{agentPageTabs.map(key =>
  <Link key={key} replace role="tab" id={`agt-${key}`} className="ag-tab" href={agentPageHref(slug, agent, key)} aria-selected={tab === key} aria-controls="agp" tabIndex={tab === key ? 0 : -1} onKeyDown={move}
   onClick={event => { if (key !== tab && holdLeave(t('settingsSaveFirst'))) event.preventDefault(); }}>{t(labels[key])}</Link>)}</div>;
}
