'use client';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { usePathname } from 'next/navigation';
import { useHydrated } from '@/lib/hydrated';
import { useI18n } from '@/lib/i18n-client';
import { handsOn } from '@/lib/quiet-moment';
import { ShellIcon } from '@/components/shell-icon';
import { mountScreenNotes, openScreenNotes, screenNotesState } from './screen-notes-layer';

// The Shell's one Screen notes layer and its buttons (#4104, ADR 0077). The layer is mounted once beside the page and
// follows the page's address, so one session covers many screens.
export function ScreenNotesMount({ slug, company, person, admin, agent, version }: { slug: string; company: string; person: string; admin: boolean; agent: string | null; version: string }) {
 const pathname = usePathname();
 const controller = useRef<ReturnType<typeof mountScreenNotes> | null>(null);
 const first = useRef(true);
 useEffect(() => {
  const mounted = mountScreenNotes({ slug, company, person, admin, agent, version });
  controller.current = mounted;
  return () => { mounted.unmount(); if (controller.current === mounted) controller.current = null; };
 }, [slug, company, person, admin, agent, version]);
 // Open on the page before, which was another document (lib/quiet-moment.ts handsOn): open here as they were there. Once the page is
 // hydrated, and the Shell knows a phone's screen, whose Back closes them: they are seen with that step of Back already theirs, or a
 // Back pressed as they appear would leave the page.
 const hydrated = useHydrated();
 useEffect(() => {
  if (!hydrated) return;
  const handed = handsOn('screen-notes', () => { const { mode, picking } = screenNotesState(); return mode ? { picking } : null; });
  if (handed) queueMicrotask(() => { flushSync(() => controller.current?.open()); if (!handed.picking) controller.current?.toggle(); });
 }, [hydrated]);
 useEffect(() => {
  if (first.current) { first.current = false; return; }
  controller.current?.pathChanged();
 }, [pathname]);
 return null;
}
function useNotesState() {
 const [state, setState] = useState(screenNotesState);
 useEffect(() => {
  const read = () => setState(screenNotesState());
  read();
  window.addEventListener('gw:screen-notes-state', read);
  return () => window.removeEventListener('gw:screen-notes-state', read);
 }, []);
 return state;
}
export function ScreenNotesButton() {
 const { t } = useI18n();
 const state = useNotesState();
 return <button type="button" className="top-btn sn-open-btn" aria-label={t('screenNotesButtonLabel')} title={t('screenNotesButtonLabel')} aria-pressed={state.mode} aria-keyshortcuts="Control+Period Meta+Period" onClick={() => openScreenNotes()}>
  <ShellIcon name="pencil" />
 </button>;
}
export function ScreenNotesMenuButton() {
 const { t } = useI18n();
 return <button type="button" className="circle-btn" id="drawer-notes" aria-label={t('screenNotesLeaveNote')} title={t('screenNotesLeaveNote')} onClick={() => openScreenNotes()}><ShellIcon name="pencil"/></button>;
}
