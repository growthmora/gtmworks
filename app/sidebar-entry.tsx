'use client';
import type { ComponentProps } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import Link from '@/lib/link';
import { useShellPlace, type Place } from './shell-place';
import { rememberOpener } from './settings-opener';

// Whether a sidebar entry names the page shown (#789): Chats any chat or Conversation; Marketing board every
// view of the work; any other entry its own page.
const entryOpen=(place:Place,entry:string)=>entry==='chat'?place.chat:entry.startsWith('team/')?place.section==='team'&&place.agent===entry.slice(5):entry==='work/board'?place.section.startsWith('work/'):place.section===entry;

// One of the sidebar's entries, marked as the current page while its page is the one shown under the Shell. An entry
// whose address is a Settings section (`settings?section=<key>`, #1826, #2062) is current while that overlay is open,
// which the address says and the place does not: the overlay keeps the page under it in the segments. Its link
// remembers the page it was opened from, so closing Settings returns there rather than to the chat fallback
// (app/settings-opener).
export function SidebarEntry({entry,onClick,...props}:ComponentProps<typeof Link>&{entry:string}) {
 const place=useShellPlace();
 const search=useSearchParams();
 const atSettings=usePathname().endsWith('/settings');
 const overlaySection=entry.startsWith('settings?section=')?entry.slice('settings?section='.length):null;
 const current=overlaySection?atSettings&&search.get('section')===overlaySection:entryOpen(place,entry);
 return <Link {...props} onClick={overlaySection?event=>{ rememberOpener(); onClick?.(event); }:onClick} aria-current={current?'page':undefined}/>;
}
