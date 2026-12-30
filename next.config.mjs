import { libraryUploadLimit } from './lib/library-rules.mjs';
import { foreignFormRoom, foreignLogLimit } from './lib/foreign-log.mjs';
import { boardArchiveFormRoom, boardArchiveLimit } from './lib/board-archive-limit.mjs';

// The CI image build sets NEXT_SKIP_CHECKS=true: the fast job already ran the type check, and `next build` runs it by
// default (#403). Next 16's build no longer lints, so `npm run build` lints first (scripts/build.sh). A release image and
// a local build leave it unset, so both keep the lint and the type check.
const skipChecks = process.env.NEXT_SKIP_CHECKS === 'true';

// What a page of gtmworks draws comes from gtmworks: its pictures, fonts and stylesheets are its own, or made in the page
// (`data:`, `blob:`). The words of a chat are an Agent's, and an Agent reads what outsiders wrote; whatever draws them, a
// library's own markup included, the browser asks no other site for any of these. A video or a player a person chose to
// load is a frame of its own site, which this leaves alone. The Plan board and the Company's Engine dashboard are programs of
// their own behind their gates, with pictures of their own. An API route, and a route that answers a file under a Company's
// address, says its own policy (lib/attachments.mjs), which this one would take the place of.
export const drawnFromHere = "img-src 'self' data: blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'";
const ownPages = '/((?!api/|_next/|c/[^/]+/(?:hermes|plan/addon|files|agent-files|conversations/[^/]+/export)(?:/|$)).*)';

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // A page is written as it renders: its first content comes from the database before the Engine-backed parts own requests
  // draw (ADR 0030). The install's gateway (nginx) holds such an answer until its end unless the answer says not to, and
  // Next never says it (the install's `location /` keeps nginx's buffering on). Every page and RSC answer carries the
  // refusal here, once; an API route keeps its own headers (the live stream sets its own, app/api/conversation-live).
  async headers() {
    return [
      { source: '/((?!api/|_next/).*)', headers: [{ key: 'X-Accel-Buffering', value: 'no' }] },
      { source: ownPages, headers: [{ key: 'Content-Security-Policy', value: drawnFromHere }] },
    ];
  },
  // The development "N" badge is never part of a screen: it would show in design captures (dev only).
  devIndicators: false,
  // The `next dev` command would end AGENTS.md, which every session here reads, with two blocks of Next's own rules (#4623):
  // this turns off the first and `agentUpgrade` below the second. The app's own start (scripts/web-server.mjs) writes neither.
  agentRules: false,
  // `next dev` serves its own scripts only to the address it was started on, unless told otherwise (Next 16, dev only);
  // `cloud:up` opens the app at 127.0.0.1 (scripts/cloud-up.sh), so without it no page there hydrates (#2886).
  allowedDevOrigins: ['127.0.0.1'],
  // `next dev` keeps every page it compiled while it runs (dev only). By default it throws away a page nobody opened for
  // a minute, and that rebuilds the client code the Company layout shares: the page a person is on reloads itself and
  // the press it was answering is lost (the cloud journey's first-run answer stayed on Home, scripts/cloud-verify.mjs).
  onDemandEntries: { maxInactiveAge: 24 * 60 * 60 * 1000 },
  // The React Compiler memoises every component and hook of the app (#2751), so a callback or a value keeps its identity
  // between renders without a hand-written useCallback or useMemo, and a store fed from an effect cannot loop on a new one
  // each render (#2225). The component tests build with the same compiler (vitest.config.mts).
  reactCompiler: true,
  // The `Link` header React writes on a page (#3788): what the page preloads, fonts first, then its stylesheets and
  // scripts, which its <head> names again. Next lets it grow to 6000 bytes, and with a signed-in person's auth cookies a
  // page's head passed the gateway's buffer (scripts/install-nginx.conf) and was answered 502. 1000 bytes still carries the
  // faces app/layout.tsx preloads; what is cut is read from the <head> a moment later.
  reactMaxHeadersLength: 1000,
  // The request proxy (`proxy.ts`, #2955) passes a request's body on only up to this size, and cuts the rest (Next's
  // default is 10 MB): a file uploaded to an Agent's Library (#1263) is up to the Library's upload limit, and a session
  // file brought from another app (#1498) up to the Engine's importer's, with its form, so the proxy passes either whole.
  experimental: { agentUpgrade: false, staleTimes: { dynamic: 300, static: 300 }, serverActions: { bodySizeLimit: '51mb' }, proxyClientMaxBodySize: Math.max(libraryUploadLimit,foreignLogLimit+foreignFormRoom,boardArchiveLimit+boardArchiveFormRoom) },
  ...(skipChecks ? { typescript: { ignoreBuildErrors: true } } : {}),
};
export default nextConfig;
