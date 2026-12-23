// The page drawn again from the server once the server can be reached (#4217). A router's refresh that cannot reach it falls
// back to loading the address itself, which with no network is the browser's own error page in place of what is open. So
// the server is asked first, and one that does not answer is asked again as the browser comes back on its network.
export function refreshOnceReached(refresh: () => void) {
 const ask = () => fetch('/api/health', { cache: 'no-store' }).then(answer => answer.ok, () => false);
 void ask().then(reached => {
  if (reached) { refresh(); return; }
  window.addEventListener('online', () => { void ask().then(back => { if (back) refresh(); }); }, { once: true });
 });
}
