'use client';
import { useI18n } from '@/lib/i18n-client';

import NextLink, { useLinkStatus } from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { toast } from '@/app/toast';
import { pageBeingOpened, setPageBeingOpened } from './page-opening';
import { opensHere } from './opens-here';

const requests = new Set<{ path: string }>();
const started = new EventTarget();

// How long a page that could not be asked for waits before it is asked again, unless the browser finds its network first.
const againAfter = 2000;
const networkOrAWhile = () => new Promise<void>(resolve => {
  const done = () => { clearTimeout(timer); window.removeEventListener('online', done); resolve(); };
  const timer = setTimeout(done, againAfter);
  window.addEventListener('online', done);
});

// A page asked for while the server cannot be reached waits for it and is asked again: the router takes a failed request
// as a page it cannot open and loads the address itself, which with no network is the browser's own error page in place
// of the app and of everything written in it. A page only being prepared fails as before, and so does one given up.
// `unsent` is told once, for a page a person asked for: the browser has no network.
async function reached(ask: () => Promise<Response>, given: { up: () => boolean, preparing: boolean }, unsent: () => void) {
  for (let first = true; ; first = false) {
    try { return await ask(); } catch (error) {
      if (given.preparing || given.up() || error instanceof DOMException) throw error;
      if (first && navigator.onLine === false) unsent();
      await networkOrAWhile();
    }
  }
}

function trackPageRequests(noNetwork: () => void) {
  const fetch = window.fetch;
  window.fetch = async (input, init) => {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (headers.get('RSC') !== '1') return fetch.call(window, input, init);
    const request = { path: new URL(input instanceof Request ? input.url : String(input), location.href).pathname };
    requests.add(request);
    started.dispatchEvent(new Event('start'));
    try {
      const preparing = headers.has('Next-Router-Prefetch') || headers.has('Next-Router-Segment-Prefetch');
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
export default function Link({ children, ...props }: ComponentProps<typeof NextLink>) {
  const router = useRouter();
  const target = props.as || props.href;
  const href = typeof target === 'string' ? target : target.pathname || '';
  const intent = () => { try { if (!isShown(href) && navigator.onLine !== false) router.prefetch(href, { kind: 'full' } as Parameters<typeof router.prefetch>[1]); } catch { /* A prefetch never stands in the way of a press. */ } };
  // A plain click or Enter (which the browser turns into a click) opens the page here; a modified click opens it
  // elsewhere and is not this page being opened.
  const onClick: ComponentProps<typeof NextLink>['onClick'] = event => {
    props.onClick?.(event);
    if (!event.defaultPrevented && opensHere(event, event.currentTarget)) setPageBeingOpened(new URL(href, location.href).pathname);
  };
  return <NextLink {...props} onClick={onClick} prefetch={false}
    onMouseEnter={event => { props.onMouseEnter?.(event); intent(); }} onFocus={event => { props.onFocus?.(event); intent(); }}
    onTouchStart={event => { props.onTouchStart?.(event); intent(); }}>{children}<Pending href={href} /></NextLink>;
}
