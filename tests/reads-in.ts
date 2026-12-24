/** The addresses of the reads a request carries: its own, or the ones app/api/reads answers in one request (#4510), so a
 * spec that watches for one read sees it whether the page asked it alone or with others of the same moment. */
export function readsIn(address: string): URL[] {
 const url = new URL(address);
 return url.pathname === '/api/reads' ? url.searchParams.getAll('read').map(read => new URL(read, url.origin)) : [url];
}
