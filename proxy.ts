import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';
import { supabaseConfig } from './lib/supabase-config';
import { personAction } from './lib/person-use.mjs';
import { tokenClaims } from './lib/session-token.mjs';
import { drawnForHeader, drawnForAnother } from './lib/drawn-for.mjs';
import { chatsHome, chatsHomeOf } from './lib/chats-home.mjs';
import { crossSiteWrite } from './lib/app-origin.mjs';
import { deviceCookie, movedScreen } from './lib/device-screens.mjs';

// An address of a screen that moved, asked for on a device that turned the Device app on, is answered with the page that starts it
// (#5783, app/device/route.ts); every other address, and every other device, as before.
const answered = (request: NextRequest) => {
  if (!['GET', 'HEAD'].includes(request.method) || request.cookies.get(deviceCookie)?.value !== 'on' || !movedScreen(request.nextUrl.pathname)) return NextResponse.next({ request });
  const start = request.nextUrl.clone();
  start.pathname = '/device';
  return NextResponse.rewrite(start, { request });
};

export async function proxy(request: NextRequest, event: NextFetchEvent) {
  // An Outside assistant's client reads the protected resource metadata at RFC 9728's well-known path (#2134, ADR 0051).
  // Next's route folders cannot start with a dot, so the route that answers it lives under /well-known and this path is
  // rewritten there; the answer is public, so no session is read for it.
  const wellKnown = '/.well-known/oauth-protected-resource';
  if (request.nextUrl.pathname === wellKnown || request.nextUrl.pathname.startsWith(`${wellKnown}/`)) {
    const url = request.nextUrl.clone();
    url.pathname = `/well-known/oauth-protected-resource${request.nextUrl.pathname.slice(wellKnown.length)}`;
    return NextResponse.rewrite(url);
  }
  // A page of another site writes nothing here in the name of who is signed in: asked once for every route of `/api`, one
  // added later included (each asks it again where it answers in words of its own). A server action is Next's to ask.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.nextUrl.pathname.startsWith('/api/') && crossSiteWrite(request.headers))
    return NextResponse.json({ error: 'notAllowed' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  let response = answered(request);
  // A request with no session cookie has none to refresh and no person's action to note: skip building a Supabase client.
  if (!request.cookies.getAll().some(cookie => cookie.name.startsWith('sb-') && cookie.name.includes('-auth-token'))) return response;
  const client = createServerClient(supabaseConfig.url, supabaseConfig.anonKey, {
    cookieOptions: supabaseConfig.cookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookies) => {
        cookies.forEach(({ name, value }) => request.cookies.set(name, value));
        response = answered(request);
        cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Refresh before server components read the session, and persist rotated tokens: a session whose access token has run
  // out is refreshed here, where the browser's cookie can still be written. It is read from the cookie, not checked with
  // the auth server (#3672): every page and route checks who is signed in itself (lib/supabase signedInUser), and a
  // second check here was a round to the auth server in series before each of them, the longest wait of a Member's page
  // under load. Nothing here trusts the session: the mark below is the database's, which checks its token.
  const { data: { session } } = await client.auth.getSession();
  // A page left open for one person, on a browser where another has signed in since, writes nothing in the other's name
  // (app/session-lost.ts): a write says whom its page was drawn for, whichever route or server action it is for.
  if (drawnForAnother({ method: request.method, drawnFor: request.headers.get(drawnForHeader), signedIn: tokenClaims(session?.access_token)?.sub }))
    return NextResponse.json({ error: 'sessionOther' }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
  // A Company's address opens Chats: sent on from here, with one read of its Agents, before any page is drawn to say so
  // (lib/chats-home.mjs, #4510). A session refreshed above goes with the answer.
  const home = session && (request.method === 'GET' || request.method === 'HEAD') ? chatsHomeOf(request.nextUrl.pathname) : null;
  const chat = home && await chatsHome(client, home);
  if (chat) {
    const url = request.nextUrl.clone();
    url.pathname = chat; url.search = '';
    const sent = NextResponse.redirect(url);
    response.cookies.getAll().forEach(cookie => sent.cookies.set(cookie));
    return sent;
  }
  // A signed-in person's own action marks the install used, so an automatic update waits for a quiet hour (#2889, ADR
  // 0020); the database moves the time at most once a minute. A tab left open that only polls is not use. A mark that
  // fails is not the person's problem, and no request waits for it (#4510).
  if (session && personAction(request)) event.waitUntil(Promise.resolve(client.rpc('note_install_use')).then(() => undefined, () => undefined));
  return response;
}

export const config = {
  // The manifest, like the mark, is fetched with no cookies, so it skips the session refresh (#453). /api/session reads the
  // session itself, asked again and again just after sign-in (#2438), so it is read there once, not here as well; so does
  // /api/install-use, which marks the install used itself (#2889).
  matcher: ['/((?!api/health|api/config|api/session|api/install-use|api/client-errors|api/waits|api/plan-board-email|api/agent-events|api/plan-board/agent|api/plan-board/member|api/agent-reports|api/agent-recall|api/agent-whiteboards|api/agent-question-tool|api/agent-figures|_next/static|_next/image|favicon.ico|manifest\\.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};
