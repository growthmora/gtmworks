'use client';
import type { ComponentProps } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import Link from '@/lib/link';
import { useShellPlace, type Place } from './shell-place';

// Whether a sidebar entry names the page shown (#789): Chats any chat or Conversation, and the main Agent's Team chat, which it opens: its `entry` names both, `chat team/<main Agent>` (#2080); Marketing board every
// view of the work, Work (the rail's, #3701) the Plan board and the Kanban board, its two tabs; any other entry its own page.
const entryOpen=(place:Place,entry:string)=>entry==='chat'?place.chat:entry.startsWith('team/')?place.section==='team'&&place.agent===entry.slice(5):entry==='work/kanban'?place.section.startsWith('work/'):entry==='work'?place.section.startsWith('work/')||place.section==='plan':place.section===entry;

// One of the sidebar's entries, marked as the current page while its page is the one shown under the Shell. An entry
// whose address is a Settings section (`settings?section=<key>`, #1826, #2062) is current while Settings show that
// section, which the address's query says and the place does not; the rail's Settings (`settings`) while any does.
export function SidebarEntry({entry,...props}:ComponentProps<typeof Link>&{entry:string}) {
 const place=useShellPlace();
 const search=useSearchParams();
 const atSettings=usePathname().endsWith('/settings');
 const overlaySection=entry.startsWith('settings?section=')?entry.slice('settings?section='.length):null;
 const current=overlaySection?atSettings&&search.get('section')===overlaySection:entry.split(' ').some(one=>entryOpen(place,one));
 return <Link {...props} aria-current={current?'page':undefined}/>;
}
