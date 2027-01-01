// The steps of the pages' switch that need more than a shell (#4495, ADR 0088), run by scripts/pages-switch.sh in a
// container of the install's own image:
//   route <json> < <the release's file>  the gateway's file (lib/pages-route.mjs)
//   ask <json>                           what this container's web process answers another of the install (lib/takeover.mjs)
//   session <json>                       the cookie of the session the host opened for the check, by SUPABASE_JWT_SECRET
//   check <json> < <that cookie>         the private check of one address (lib/pages-check.mjs)
//   build                                this image's build (lib/build-identity.mjs)
//   open                                 how many connections this container's web server holds, or nothing when unread
import { readFileSync } from 'node:fs';
import { builtIdentity } from '../lib/build-identity.mjs';
import { ownerKey, ownerKeyHeader } from '../lib/open-turns-read.mjs';
import { checkCookie, checkPages } from '../lib/pages-check.mjs';
import { pagesRoute } from '../lib/pages-route.mjs';

const [step, asked] = process.argv.slice(2);
if (step === 'route') {
  process.stdout.write(pagesRoute(readFileSync(0, 'utf8'), JSON.parse(asked)));
} else if (step === 'ask') {
  // `routed` is said on the way back from a version that may not answer, and nobody waits long for it.
  const wait = JSON.parse(asked).ask === 'routed' ? 5000 : 180000;
  const answer = await fetch('http://127.0.0.1:3000/api/holding', { method: 'POST', headers: { 'content-type': 'application/json', [ownerKeyHeader]: await ownerKey() ?? '' }, body: asked, signal: AbortSignal.timeout(wait) });
  process.stdout.write(`${await answer.text()}\n`);
  if (!answer.ok) process.exitCode = 1;
} else if (step === 'session') {
  // The issuer is Compose's own GOTRUE_JWT_ISSUER (docker-compose.install.yml).
  process.stdout.write(checkCookie({ secret: process.env.SUPABASE_JWT_SECRET ?? '', issuer: `${process.env.APP_ORIGIN}/auth/v1`, ...JSON.parse(asked) }));
} else if (step === 'check') {
  const found = await checkPages({ ...JSON.parse(asked), cookie: readFileSync(0, 'utf8') });
  if (!found.ok) { console.log(`${found.code} ${found.reason}`); process.exitCode = 1; }
} else if (step === 'build') {
  const build = builtIdentity('/app');
  if (!build) process.exit(1);
  console.log(build);
} else if (step === 'open') {
  // Established connections on the web server's port, 3000, but this container's own: its health check's.
  const held = ['/proc/net/tcp', '/proc/net/tcp6'].flatMap(file => { try { return readFileSync(file, 'utf8').trim().split('\n').slice(1); } catch (error) { if (file.endsWith('6')) return []; throw error; } })
    .map(line => line.trim().split(/\s+/)).filter(([, own, other, state]) => state === '01' && own.endsWith(':0BB8') && own.split(':')[0] !== other.split(':')[0]);
  console.log(held.length);
} else {
  console.error('usage: pages-switch.mjs route <json>|ask <json>|session <json>|check <json>|build|open');
  process.exit(2);
}
