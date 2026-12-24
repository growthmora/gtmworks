import { useSyncExternalStore } from 'react';

// The page a person is opening right now through one of the app's links (a click or Enter, lib/link), by its path, until
// it has landed or the link stops waiting for it. Prefetches never count: only a link the person activated. The frame
// (app/frame.tsx) draws that page's loading frame from the press (#771).
let opening: string | null = null;
const listeners = new Set<() => void>();
export const pageBeingOpened = () => opening;
export function setPageBeingOpened(path: string | null) {
  if (opening === path) return;
  opening = path;
  listeners.forEach(listener => listener());
}
/** Told as a page starts to open and as it has landed or was given up; answers how to stop. */
export const onPageOpening = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const usePageBeingOpened = () => useSyncExternalStore(onPageOpening, pageBeingOpened, () => null);

let asks = 0;
/**
 * A press whose page is asked for before it opens (Work, #4547), from whichever control: answers whether it is still the
 * last such press, so an answer that comes after a later press, of the same control or another, opens nothing.
 */
export const askedToOpen = () => { const ask = ++asks; return () => ask === asks; };
