#!/usr/bin/env node
// A local browser run stops before its first spec when a lane's database lacks a migration of the tree (#3459): a branch
// that merged `main` with new migrations would otherwise run every spec on the old schema, and fail them far from the
// cause. Each lane's web server command in playwright.config.ts runs this first, before the lane's stack and the build
// start, so its one message reaches the terminal. CI builds a fresh database for every run, so the check is left out there.
// A run through the lanes' gateways (GTMWORKS_LANE_GATEWAY=true, playwright.config.ts) also stops on a lane whose Auth
// names another issuer than the lane's own address (#3814): the lane's pages reach Supabase there and hold their tokens to
// it, so a stack built without the variable (`npm run cloud:up`, `npm run dev`) would fail every signed-in spec instead.
//
// Usage: node scripts/lane-migrations.mjs <lane>
import { execFileSync } from 'node:child_process';
import { dbContainerOf, maxLanes, originOf, projectOf } from '../tests/lane.mjs';
import { checkoutVersions } from './migration-version.mjs';

const lane = process.argv[2] ?? '';
if (!/^\d$/.test(lane) || Number(lane) >= maxLanes) {
 console.error(`usage: node scripts/lane-migrations.mjs <lane 0 to ${maxLanes - 1}>`);
 process.exit(2);
}
if (process.env.CI === 'true') process.exit(0);

// The versions the tree holds, the verify files left out (scripts/migration-version.mjs).
const tree = checkoutVersions();
const container = dbContainerOf(Number(lane));
const gateway = process.env.GTMWORKS_LANE_GATEWAY === 'true';
const rebuild = `${gateway ? 'GTMWORKS_LANE_GATEWAY=true ' : ''}LANE=${lane} scripts/local-db.sh`;

if (gateway) {
 const wanted = `${originOf(Number(lane))}/auth/v1`;
 let issuer;
 try {
  const env = execFileSync('docker', ['inspect', '-f', '{{range .Config.Env}}{{println .}}{{end}}', `supabase_auth_${projectOf(Number(lane))}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  issuer = /^GOTRUE_JWT_ISSUER=(.*)$/m.exec(env)?.[1] ?? '(none)';
 } catch (error) {
  console.error(`could not read lane ${lane}'s Auth (${String(error.stderr || error.message).trim()}); rebuild its stack with: ${rebuild}`);
  process.exit(1);
 }
 if (issuer !== wanted) {
  console.error(`lane ${lane}'s Auth names ${issuer} as its tokens' issuer, not the lane's own ${wanted}; rebuild its stack with: ${rebuild}`);
  process.exit(1);
 }
}

let recorded;
try {
 recorded = execFileSync('docker', ['exec', container, 'psql', '-X', '-U', 'supabase_admin', '-d', 'postgres', '-tAc', 'select version from supabase_migrations.schema_migrations'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
} catch (error) {
 const reason = String(error.stderr || error.message).trim();
 console.error(`could not read lane ${lane}'s migrations (${reason}); rebuild its database with: ${rebuild}`);
 process.exit(1);
}
const applied = new Set(recorded.split('\n').map(line => line.trim()).filter(Boolean));
const missing = tree.filter(version => !applied.has(version));
if (missing.length) {
 console.error(`lane ${lane}'s database is missing ${missing.length} migration${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}; rebuild it with: ${rebuild}`);
 process.exit(1);
}
