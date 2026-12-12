import { fileURLToPath } from 'node:url';
import { libraryUploadLimit } from './lib/library-rules.mjs';
import { foreignFormRoom, foreignLogLimit } from './lib/foreign-log.mjs';
import { boardArchiveFormRoom, boardArchiveLimit } from './lib/board-archive-limit.mjs';

// The CI image build sets NEXT_SKIP_CHECKS=true: the fast job already ran the lint and the type check, and `next build`
// runs both by default (#403). A release image and a local build leave it unset, so both keep the checks.
const skipChecks = process.env.NEXT_SKIP_CHECKS === 'true';

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // A page is written as it renders: its first content comes from the database before the Engine-backed parts own requests
  // draw (ADR 0030). The install's gateway (nginx) holds such an answer until its end unless the answer says not to, and
  // Next never says it (the install's `location /` keeps nginx's buffering on). Every page and RSC answer carries the
  // refusal here, once; an API route keeps its own headers (the live stream sets its own, app/api/conversation-live).
  async headers() {
    return [{ source: '/((?!api/|_next/).*)', headers: [{ key: 'X-Accel-Buffering', value: 'no' }] }];
  },
  // The development "N" badge is never part of a screen: it would show in design captures (dev only).
  devIndicators: false,
  // `next dev` keeps every page it compiled while it runs (dev only). By default it throws away a page nobody opened for
  // a minute, and that rebuilds the client code the Company layout shares: the page a person is on reloads itself and
  // the press it was answering is lost (the cloud journey's first-run answer stayed on Home, scripts/cloud-verify.mjs).
  onDemandEntries: { maxInactiveAge: 24 * 60 * 60 * 1000 },
  // The middleware passes a request's body on only up to this size, and cuts the rest (Next's default is 10 MB): a file
  // uploaded to an Agent's Library (#1263) is up to the Library's upload limit, and a session file brought from another
  // app (#1498) up to the Engine's importer's, with its form, so the middleware passes either whole.
  // The React Compiler memoises every component and hook of the app (#2751), so a callback or a value keeps its identity
  // between renders without a hand-written useCallback or useMemo, and a store fed from an effect cannot loop on a new one
  // each render (#2225). The component tests build with the same compiler (vitest.config.mts).
  experimental: { reactCompiler: true, staleTimes: { dynamic: 300, static: 300 }, serverActions: { bodySizeLimit: '51mb' }, middlewareClientMaxBodySize: Math.max(libraryUploadLimit,foreignLogLimit+foreignFormRoom,boardArchiveLimit+boardArchiveFormRoom) },
  // React's own fix for an element replayed while the page hydrates, given to the React Next 15 bundles for the browser
  // (#2813, scripts/react-replay-fix-loader.mjs): without it a long page, the Activity log first, could report its own
  // HTML as a mismatch (React #418) and be drawn again in the browser. It is webpack's: a build moved to Turbopack must
  // carry it there, or move to a Next that has the fix (#2886).
  webpack(config) {
    config.module.rules.push({ test: /[\\/]next[\\/]dist[\\/]compiled[\\/]react-dom(-experimental)?[\\/]cjs[\\/]react-dom-(client|profiling)\.[a-z]+\.js$/, use: [{ loader: fileURLToPath(new URL('./scripts/react-replay-fix-loader.mjs', import.meta.url)) }] });
    return config;
  },
  ...(skipChecks ? { eslint: { ignoreDuringBuilds: true }, typescript: { ignoreBuildErrors: true } } : {}),
};
export default nextConfig;
