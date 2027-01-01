// Whether a request the proxy sees is a person's own action in the app (#2889, ADR 0058): an automatic update waits
// for an hour with none. A request that writes (a message, a click that saves, a server action) is one, and so is the
// browser's own navigation to a page. A tab left open makes only reads on a timer (fetch GETs, a stream, a HEAD), and a
// prefetch is not a page opened: neither is use. Next takes its own headers off before the proxy sees a request,
// so its client navigation and its prefetch both look like a page's fetch here: a page followed inside the app says so
// itself (lib/install-use.tsx), with a request that writes. A page's own POST on a timer, following a sign-in until it is
// connected, or keeping the list of open tabs (app/chat-tabs-store.ts), says so with pollHeader and is not use either.
// A page opened through the Device app's service worker (device/worker.js, #5796) says it is for nothing in particular: a
// worker asks for it in the browser's place.
export const pollHeader='x-gtmworks-poll';
export function personAction({method,headers}) {
 const verb=method.toUpperCase();
 if(headers.get(pollHeader)) return false;
 if(verb!=='GET'&&verb!=='HEAD') return true;
 if(verb==='HEAD'||/prefetch/i.test(headers.get('sec-purpose')??'')||/prefetch/i.test(headers.get('purpose')??'')) return false;
 return headers.get('sec-fetch-mode')==='navigate'&&['document','empty'].includes(headers.get('sec-fetch-dest')??'document');
}
