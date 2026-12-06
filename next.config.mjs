import { libraryUploadLimit } from './lib/library-rules.mjs';
import { foreignFormRoom, foreignLogLimit } from './lib/foreign-log.mjs';

// The CI image build sets NEXT_SKIP_CHECKS=true: the fast job already ran the lint and the type check, and `next build`
// runs both by default (#403). A release image and a local build leave it unset, so both keep the checks.
const skipChecks = process.env.NEXT_SKIP_CHECKS === 'true';

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // The development "N" badge is never part of a screen: it would show in design captures (dev only).
  devIndicators: false,
  // `next dev` keeps every page it compiled while it runs (dev only). By default it throws away a page nobody opened for
  // a minute, and that rebuilds the client code the Company layout shares: the page a person is on reloads itself and
  // the press it was answering is lost (the cloud journey's first-run answer stayed on Home, scripts/cloud-verify.mjs).
  onDemandEntries: { maxInactiveAge: 24 * 60 * 60 * 1000 },
  // The middleware passes a request's body on only up to this size, and cuts the rest (Next's default is 10 MB): a file
  // uploaded to an Agent's Library (#1263) is up to the Library's upload limit, and a session file brought from another
  // app (#1498) up to the Engine's importer's, with its form, so the middleware passes either whole.
  experimental: { staleTimes: { dynamic: 300, static: 300 }, serverActions: { bodySizeLimit: '51mb' }, middlewareClientMaxBodySize: Math.max(libraryUploadLimit,foreignLogLimit+foreignFormRoom) },
  ...(skipChecks ? { eslint: { ignoreDuringBuilds: true }, typescript: { ignoreBuildErrors: true } } : {}),
};
export default nextConfig;
