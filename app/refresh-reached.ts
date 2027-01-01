import { onReach, reaches } from '@/lib/install-reach';

// The page drawn again from the server once the server can be reached (#4217). A router's refresh that cannot reach it falls
// back to loading the address itself, which with no network is the browser's own error page in place of what is open. So
// the server is asked first, and one that does not answer is asked again each time it is worth trying (lib/install-reach.ts).
export function refreshOnceReached(refresh: () => void) {
 void fetch('/api/health', { cache: 'no-store' }).then(answer => answer.ok, () => false).then(reached => {
  if (reached) { refresh(); return; }
  let over = false; const again = () => { if (over) return; over = true; off(); refreshOnceReached(refresh); }, off = onReach(again);
  // One request lost, or an install that says it is not well, brings no such moment: it is asked again a little later.
  void reaches().then(there => { if (there) setTimeout(again, 2000); });
 });
}
