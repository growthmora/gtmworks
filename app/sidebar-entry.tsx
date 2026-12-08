'use client';
import type { ComponentProps } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import Link from '@/lib/link';
import { routinesPath } from '@/lib/navigation';
import { useShellPlace, type Place } from './shell-place';

// Whether a sidebar entry names the page shown (#789): Chats any chat or Conversation; Marketing board every
// view of the work; any other entry its own page.
const entryOpen=(place:Place,entry:string)=>entry==='chat'?place.chat:entry.startsWith('team/')?place.section==='team'&&place.agent===entry.slice(5):entry==='work/board'?place.section.startsWith('work/'):place.section===entry;

// One of the sidebar's entries, marked as the current page while its page is the one shown under the Shell. Settings ›
// Recurring tasks is the entry's page while its overlay is open (#1826), which the address says and the place does not:
// the overlay keeps the page under it in the segments.
export function SidebarEntry({entry,...props}:ComponentProps<typeof Link>&{entry:string}) {
 const place=useShellPlace();
 const search=useSearchParams();
 const atSettings=usePathname().endsWith('/settings');
 const routines=atSettings&&search.get('section')==='routines';
 const current=entry===routinesPath?routines:entryOpen(place,entry);
 return <Link {...props} aria-current={current?'page':undefined}/>;
}
