#!/usr/bin/env node
// A local browser run stops before its first spec when a lane's database lacks a migration of the tree (#3459): a branch
// that merged `main` with new migrations would otherwise run every spec on the old schema, and fail them far from the
// cause. Each lane's web server command in playwright.config.ts runs this first, before the lane's stack and the build
// start, so its one message reaches the terminal. CI builds a fresh database for every run, so the check is left out there.
//
// Usage: node scripts/lane-migrations.mjs <lane>
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dbContainerOf } from '../tests/lane.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lane = process.argv[2] ?? '0';
if (!/^[0-6]$/.test(lane)) {
 console.error('usage: node scripts/lane-migrations.mjs <lane 0 to 6>');
 process.exit(2);
}
if (process.env.CI === 'true') process.exit(0);

// The versions the tree holds: a migration file's name starts with its version; a verify file is no migration.
const tree = readdirSync(join(root, 'supabase/migrations'))
 .filter(name => name.endsWith('.sql') && !name.endsWith('.verify.sql'))
 .map(name => name.split('_')[0])
 .sort();
const container = dbContainerOf(Number(lane));
const rebuild = `LANE=${lane} scripts/local-db.sh`;

let recorded;
try {
 recorded = execFileSync('docker', ['exec', container, 'psql', '-X', '-U', 'supabase_admin', '-d', 'postgres', '-tAc', 'select version from supabase_migrations.schema_migrations'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
} catch (error) {
 const reason = String(error.stderr || error.message).trim();
 console.error(`could not read lane ${lane}'s migrations (${reason}); rebuild its database with: ${rebuild}`);
 process.exit(1);
}
const applied = new Set(recorded.split('\n').map(line => line.trim()).filter(Boolean));
const missing = [...new Set(tree)].filter(version => !applied.has(version));
if (missing.length) {
 console.error(`lane ${lane}'s database is missing ${missing.length} migration${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}; rebuild it with: ${rebuild}`);
 process.exit(1);
}
