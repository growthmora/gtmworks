import { useSyncExternalStore } from 'react';
import { takenBeside } from '@/app/beside-store';
import { askedToOpen, pageBeingOpened, setPageBeingOpened } from './page-opening';
import { lastBoardOf, lastBoardPath, lastBoardPatience, planAddress } from './plan-board-last.mjs';

// Work opens the board the person viewed last (#4547). A press asks which one it is as it is made: the router keeps the
// page an address led to for five minutes (next.config staleTimes), so a press of /c/<slug>/work, which the server sends
// on to that board, would open the board of the press before. A new tab and a reload ask the server at that address.

/**
 * Where Work opens now: the person's last board in the Company, or `otherwise` while the Add-on cannot say one in time or
 * there is none to say it (the Plan board's Home).
 */
async function workAddress(slug: string, otherwise = planAddress(slug, null)) {
  try {
    const answer = await fetch(`/c/${slug}/plan/addon${lastBoardPath}`, { cache: 'no-store', signal: AbortSignal.timeout(lastBoardPatience) });
    return answer.ok ? planAddress(slug, lastBoardOf(await answer.json())) : otherwise;
  } catch { return otherwise; }
}

/** The event that hands an address to the Plan board's page already on screen (plan-frame.tsx), which takes it by preventing it. */
export const planOpenEvent = 'planboard:open';
/** The same with no step of the browser's history, for a step already taken (#5172, app/beside-store.ts). */
export const planReplaceEvent = 'planboard:open-in-place';

/**
 * Has the Plan board on screen go to `address` itself, and answers whether it did. The router cannot be asked instead: it holds the address it
 * opened last whatever the page inside has gone to since, so that address opened again changes nothing (#5009). `replace`: planReplaceEvent.
 */
export const boardGoes = (address: string, replace = false) => !window.dispatchEvent(new CustomEvent(replace ? planReplaceEvent : planOpenEvent, { cancelable: true, detail: address }));
/** The same for a page a person asks for: with two pages open it goes to the side it belongs in first (app/beside-store.ts, #5172). */
export const openOnBoard = (address: string) => takenBeside(address) || boardGoes(address);

// The board the Plan board's page on screen shows, as the page inside says it (plan-frame.tsx), which goes from one board to another
// with no word to the router (#5171): null on a page that is no board's, and undefined while no page has said, when the address stands.
let shown: string | null | undefined;
const listeners = new Set<() => void>();
export function setPlanBoardShown(board: string | null | undefined) { if (shown !== board) { shown = board; listeners.forEach(listener => listener()); } }
const onPlanBoardShown = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const usePlanBoardShown = () => useSyncExternalStore(onPlanBoardShown, () => shown, () => undefined);

/**
 * A press of Work or the Plan tab (lib/link `open`): where to go, or null when the Plan board on screen went there itself,
 * or when the person has gone elsewhere while it was asked.
 */
export const openWork = (slug: string, otherwise?: string) => async (wanted: () => boolean) => {
  const address = await workAddress(slug, otherwise);
  if (!wanted()) return null;
  return openOnBoard(address) ? null : address;
};

/**
 * Work opened from a control that is no link (the search box, the Company menu): it goes where a press of Work goes, unless
 * the person has gone or is going elsewhere, or asked again, while the board was asked.
 */
export async function goToWork(slug: string, push: (address: string) => void, otherwise?: string) {
  const last = askedToOpen(), at = location.href;
  // A link pressed before it is given up for this.
  setPageBeingOpened(null);
  const address = await openWork(slug, otherwise)(() => last() && location.href === at && pageBeingOpened() === null);
  if (address) push(address);
}
