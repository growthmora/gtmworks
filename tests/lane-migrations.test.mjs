import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkoutVersions } from '../scripts/migration-version.mjs';

// A local browser run checks, before each lane's stack starts, that the lane's database has every migration of the tree
// (#3459): the real scripts/lane-migrations.mjs runs against a stand-in `docker` whose psql prints the recorded versions.
const tree = checkoutVersions();
const newest = tree.at(-1);

// The stand-in also records scripts/local-default-privileges.sql's version, which scripts/local-db.sh applies to every
// lane and the tree does not hold: a version the database has beyond the tree's never stops the run.
function check(t, lane, { recorded, fails = false, issuer = '', env: extra = {} }) {
 const bin = mkdtempSync(join(tmpdir(), 'gtmworks-lane-migrations-'));
 t.after(() => rmSync(bin, { recursive: true, force: true }));
 writeFileSync(join(bin, 'versions'), recorded.join('\n') + '\n');
 writeFileSync(join(bin, 'args'), '');
 const docker = fails
  ? '#!/bin/sh\necho "Error response from daemon: No such container: $2" >&2\nexit 1\n'
  : `#!/bin/sh\nif [ "$1" = inspect ]; then echo "$@" >> ${JSON.stringify(join(bin, 'inspected'))}; printf 'GOTRUE_SITE_URL=x\\n${issuer}\\n'; exit 0; fi\necho "$@" > ${JSON.stringify(join(bin, 'args'))}\necho 00000000000000\ncat ${JSON.stringify(join(bin, 'versions'))}\n`;
 writeFileSync(join(bin, 'docker'), docker);
 chmodSync(join(bin, 'docker'), 0o755);
 const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
 delete env.CI;
 Object.assign(env, extra);
 const run = spawnSync(process.execPath, ['scripts/lane-migrations.mjs', String(lane)], { env, encoding: 'utf8' });
 let inspected = '';
 try { inspected = readFileSync(join(bin, 'inspected'), 'utf8'); } catch { /* Auth was not asked */ }
 return { ...run, asked: readFileSync(join(bin, 'args'), 'utf8'), inspected };
}

test('a lane database missing a migration stops the run, naming each missing version and the command that rebuilds it (#3459)', t => {
 const run = check(t, 3, { recorded: tree.filter(version => version !== newest && version !== tree[0]) });
 assert.equal(run.status, 1, run.stderr);
 assert.match(run.stderr, new RegExp(`lane 3's database is missing 2 migrations: ${tree[0]}, ${newest}`));
 assert.match(run.stderr, /LANE=3 scripts\/local-db\.sh/);
});

test('a lane database with every migration of the tree lets the run start, the verify files left out (#3459)', t => {
 const run = check(t, 0, { recorded: tree });
 assert.equal(run.status, 0, run.stderr);
 assert.equal(run.stderr, '');
 // Lane 0's own database, as scripts/local-db.sh names its container.
 assert.match(run.asked, /^exec supabase_db_repo psql .*supabase_migrations\.schema_migrations/);
});

test('a lane database that cannot be read stops the run with the same rebuild command (#3459)', t => {
 const run = check(t, 2, { recorded: tree, fails: true });
 assert.equal(run.status, 1);
 assert.match(run.stderr, /could not read lane 2's migrations/);
 assert.match(run.stderr, /No such container: supabase_db_repo-lane-2/);
 assert.match(run.stderr, /LANE=2 scripts\/local-db\.sh/);
});

test('a run through the lanes\' gateways stops on a lane whose Auth names another issuer than the lane\'s address, naming the rebuild (#3814)', t => {
 const gateway = { GTMWORKS_LANE_GATEWAY: 'true' };
 const own = check(t, 3, { recorded: tree, issuer: 'GOTRUE_JWT_ISSUER=http://127.0.0.1:3003/auth/v1', env: gateway });
 assert.equal(own.status, 0, own.stderr);
 assert.match(own.inspected, /supabase_auth_repo-lane-3/);
 const stack = check(t, 3, { recorded: tree, issuer: 'GOTRUE_JWT_ISSUER=http://127.0.0.1:54621/auth/v1', env: gateway });
 assert.equal(stack.status, 1);
 assert.match(stack.stderr, /lane 3's Auth names http:\/\/127\.0\.0\.1:54621\/auth\/v1 as its tokens' issuer, not the lane's own http:\/\/127\.0\.0\.1:3003\/auth\/v1/);
 assert.match(stack.stderr, /GTMWORKS_LANE_GATEWAY=true LANE=3 scripts\/local-db\.sh/);
 const none = check(t, 0, { recorded: tree, env: gateway });
 assert.equal(none.status, 1);
 assert.match(none.stderr, /names \(none\) as its tokens' issuer, not the lane's own http:\/\/127\.0\.0\.1:3000\/auth\/v1/);
 const direct = check(t, 3, { recorded: tree, issuer: 'GOTRUE_JWT_ISSUER=http://127.0.0.1:54621/auth/v1' });
 assert.equal(direct.status, 0, 'a run without the gateways asks nothing of Auth');
 assert.equal(direct.inspected, '');
});

test('a CI run, which builds a fresh database for each run, skips the check (#3459)', t => {
 const run = check(t, 1, { recorded: [], fails: true, env: { CI: 'true' } });
 assert.equal(run.status, 0, run.stderr);
 assert.equal(run.asked, '');
});
