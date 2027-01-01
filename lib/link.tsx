'use client';
import { useI18n } from '@/lib/i18n-client';

import NextLink, { useLinkStatus } from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import { startTransition, useEffect, useLayoutEffect, useRef, useState, useTransition, type ComponentProps } from 'react';
import { toast } from '@/app/toast';
import { askedToOpen, pageBeingOpened, setPageBeingOpened } from './page-opening';
import { opensHere } from './opens-here';
import { askChatFocus } from './composer-focus';
import { takenBeside } from '@/app/beside-store';
import { readAheadHeader } from './read-ahead.mjs';
import { pageReadHeader } from './page-read.mjs';
import { doubtReach, noInstall, onReach } from './install-reach';

const requests = new Set<{ path: string }>();
const started = new EventTarget();

// How long a page that could not be asked for waits before it is asked again, unless the install answers first (lib/install-reach.ts).
const againAfter = 2000;
const reachedOrAWhile = () => new Promise<void>(resolve => {
  const done = () => { clearTimeout(timer); off(); resolve(); };
  const timer = setTimeout(done, againAfter), off = onReach(done);
  doubtReach();
});

// A page asked for while the server cannot be reached waits for it and is asked again: the router takes a failed request
// as a page it cannot open and loads the address itself, which with no network is the browser's own error page in place
// of the app and of everything written in it. A page only being prepared fails as before, and so does one given up.
// `unsent` is told once, for a page a person asked for: the browser has no network.
async function reached(ask: () => Promise<Response>, given: { up: () => boolean, preparing: boolean }, unsent: () => void) {
  for (let first = true; ; first = false) {
    try {
      const answer = await ask();
      // Nor is a gateway's answer, with no server behind it, a page to draw (#5796).
      if (given.preparing || given.up() || !noInstall(answer)) return answer;
      await reachedOrAWhile();
    } catch (error) {
      if (given.preparing || given.up() || error instanceof DOMException) throw error;
      if (first && navigator.onLine === false) unsent();
      await reachedOrAWhile();
    }
  }
}

function trackPageRequests(noNetwork: () => void) {
  const fetch = window.fetch;
  window.fetch = async (input, init) => {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    // Next's request for a page, or the Device app's (device/reads.ts), whose address is its read's and not the page's.
    const read = headers.get(pageReadHeader);
    if (headers.get('RSC') !== '1' && !read) return fetch.call(window, input, init);
    const request = { path: read ?? new URL(input instanceof Request ? input.url : String(input), location.href).pathname };
    requests.add(request);
    started.dispatchEvent(new Event('start'));
    try {
      const preparing = headers.has('Next-Router-Prefetch') || headers.has('Next-Router-Segment-Prefetch');
      // A whole page read ahead of a press (`intent`, below) is asked for as an open is, but at a low priority, which Next.js
      // gives no page a person opened: it is marked, so the server's log does not count it as one (#5459).
      if (!preparing && init?.priority === 'low') { headers.set(readAheadHeader, '1'); init = { ...init, headers }; }
      const response = await reached(() => fetch.call(window, input, init), { up: () => init?.signal?.aborted === true, preparing }, () => { if (request.path !== location.pathname) noNetwork(); });
      // Observe the whole page arriving without consuming or delaying the router's response.
      const done = () => { requests.delete(request); };
      void response.clone().text().then(done, done);
      return response;
    } catch (error) { requests.delete(request); throw error; }
  };
  return () => { window.fetch = fetch; requests.clear(); };
}

export function NavigationFeedback() {
  const { t } = useI18n();
  const say = useRef(t);
  useLayoutEffect(() => { say.current = t; });
  useLayoutEffect(() => trackPageRequests(() => toast(say.current('somethingWentWrongCheckYourConnectionAndTryAgain'), { icon: 'alert' })), []);
  // A page that landed is no longer being opened.
  const pathname = usePathname();
  useEffect(() => { setPageBeingOpened(null); }, [pathname]);
  return null;
}

function Feedback({ href }: { href: string }) { const {t}=useI18n();
  const path = new URL(href, location.href).pathname;
  const [visible, setVisible] = useState(() => [...requests].some(request => request.path === path));
  useEffect(() => {
    const check = () => { if ([...requests].some(request => request.path === path)) setVisible(true); };
    started.addEventListener('start', check);
    check();
    return () => started.removeEventListener('start', check);
  }, [path]);
  return visible ? <>
    <span className="link-pending" hidden />
    {createPortal(<div className="navigation-progress" role="progressbar" aria-label={t('openingPage')} />, document.body)}
  </> : null;
}

function Pending({ href }: { href: string }) {
  const { pending } = useLinkStatus();
  // The navigation this link started has settled (landed, or given up) once it stops waiting.
  useEffect(() => {
    if (!pending) return;
    const path = new URL(href, location.href).pathname;
    return () => { if (pageBeingOpened() === path) setPageBeingOpened(null); };
  }, [pending, href]);
  return pending ? <Feedback href={href} /> : null;
}

// The page shown has nothing to prepare (#1565): the same path and the same parameters, in any order, whatever the
// fragment. An Agent's Settings page focuses its own tab as it opens, and a prefetch of it drew the whole page again on
// the server for every open.
function isShown(href: string) {
  const target = new URL(href, location.href);
  const query = (search: string) => { const params = new URLSearchParams(search); params.sort(); return params.toString(); };
  return target.origin === location.origin && target.pathname === location.pathname && query(target.search) === query(location.search);
}

// A link loads its page only when the person points at it, focuses it or touches it (#771, #739): never every link on
// screen in the background, which rendered a whole page (a Conversation's included) for each. A press right after the
// intent opens the page it prepared, and a link to the page shown prepares nothing; a press with none, or before it is
// ready, paints the page's loading frame at once (app/frame.tsx, from lib/page-opening) and the page takes its place when
// it arrives.
//
// `open` is for a link whose page is only known at the press (Work, the person's last board, #4547: lib/plan-board-open): a
// plain press asks it where to go, with a way to tell whether the person still wants it, and goes there, or nowhere when it
// answers null. Such a link prepares nothing, for its own address could lead elsewhere by then; its `href` is for a new tab.
// `opening` is the page it is drawn as opening meanwhile.
type Asked = { open?: (wanted: () => boolean) => Promise<string | null>, opening?: string };
export default function Link({ children, open, opening, ...props }: ComponentProps<typeof NextLink> & Asked) {
  const router = useRouter();
  const [asking, ask] = useTransition();
  const latest = useRef<() => boolean>(() => false);
  const target = props.as || props.href;
  const href = typeof target === 'string' ? target : target.pathname || '';
  const intent = () => { if (open) return; try { if (!isShown(href) && navigator.onLine !== false) router.prefetch(href, { kind: 'full' } as Parameters<typeof router.prefetch>[1]); } catch { /* A prefetch never stands in the way of a press. */ } };
  // A plain click or Enter (which the browser turns into a click) opens the page here; a modified click opens it
  // elsewhere and is not this page being opened.
  const onClick: ComponentProps<typeof NextLink>['onClick'] = event => {
    props.onClick?.(event);
    if (event.defaultPrevented || !opensHere(event, event.currentTarget)) return;
    const path = new URL(opening ?? href, location.href).pathname;
    // Enter on a link clicks it with no press counted.
    if (!open) askChatFocus(href, event.detail === 0);
    // With two pages open, the side the page belongs in may be the other one (#5172).
    if (!open) { if (takenBeside(href)) event.preventDefault(); else setPageBeingOpened(path); return; }
    event.preventDefault();
    // A later press, of this link or another way to the same page, asks again, and its answer is the one that counts.
    const last = latest.current = askedToOpen();
    setPageBeingOpened(path);
    const wanted = () => last() && pageBeingOpened() === path;
    ask(async () => {
      const address = await open(wanted);
      if (address && wanted() && !takenBeside(address)) startTransition(() => router.push(address));
      else if (wanted()) setPageBeingOpened(null);
    });
  };
  // The page asked for has landed, the one already shown included, which changes no address (NavigationFeedback).
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current && !asking && latest.current() && pageBeingOpened() === new URL(opening ?? href, location.href).pathname) setPageBeingOpened(null);
    asked.current = asking;
  }, [asking, opening, href]);
  return <NextLink {...props} onClick={onClick} prefetch={false}
    onMouseEnter={event => { props.onMouseEnter?.(event); intent(); }} onFocus={event => { props.onFocus?.(event); intent(); }}
    onTouchStart={event => { props.onTouchStart?.(event); intent(); }}>{children}<Pending href={href} /></NextLink>;
}
