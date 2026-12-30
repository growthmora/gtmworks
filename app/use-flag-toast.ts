'use client';
import { useEffect } from 'react';
import type { ShellIconName } from '@/components/shell-icon';
import { toast } from './toast';

// A notice a page comes back with (#169): the address names what happened, the page says it once, and then the flag
// leaves the address so a reload does not say it again. A flag names a record or an answer, never its text, so an email or
// an Agent's name is never in a link that is copied, mailed or left in a history.
//
// Next's router is told the clean address too: a redirect still being committed when the page arrives would otherwise put
// the flag back on the next move of the page, and the toast would be raised again on a reload. Next's own `replaceState`
// tells it, at once and with no read of the page, when it is not handed the router's own state; a `router.replace` read
// the whole page again, and a link pressed before that read was back was dropped (#5368).
export function useFlagToast(flags: string[], message: string | null, icon?: ShellIconName) {
 const names = flags.join(',');
 useEffect(() => {
  if (message === null) return;
  // Back draws the page as it was read, with its notice, at an address whose flag has left: it was said already.
  const carried = new URL(location.href).searchParams, gone = names.split(',').filter(name => carried.has(name));
  if (!gone.length) return;
  // An empty notice says nothing: the flag leaves the address all the same.
  if (message) toast(message, icon ? { icon } : undefined);
  // On a page loaded anew this effect runs before the one of Next's router, above it, that puts its `replaceState` in
  // place: a microtask on, every effect of the page has run. The browser's own would lose the router's entry, and Back.
  // The address is read then too: another effect may have taken a word of its own off it (app/said-command.ts).
  queueMicrotask(() => {
   const url = new URL(location.href);
   for (const name of gone) url.searchParams.delete(name);
   history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  });
 }, [names, message, icon]);
}
