import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// A local browser run checks, before each lane's stack starts, that the lane's database has every migration of the tree
// (#3459): the real scripts/lane-migrations.mjs runs against a stand-in `docker` whose psql prints the recorded versions.
const tree = readdirSync('supabase/migrations').filter(name => name.endsWith('.sql') && !name.endsWith('.verify.sql')).map(name => name.split('_')[0]).sort();
const newest = tree.at(-1);

function check(t, lane, { recorded, fails = false }) {
 const bin = mkdtempSync(join(tmpdir(), 'gtmworks-lane-migrations-'));
 t.after(() => rmSync(bin, { recursive: true, force: true }));
 writeFileSync(join(bin, 'versions'), recorded.join('\n') + '\n');
 writeFileSync(join(bin, 'args'), '');
 const docker = fails
  ? '#!/bin/sh\necho "Error response from daemon: No such container: $2" >&2\nexit 1\n'
  : `#!/bin/sh\necho "$@" > ${JSON.stringify(join(bin, 'args'))}\necho 00000000000000\ncat ${JSON.stringify(join(bin, 'versions'))}\n`;
 writeFileSync(join(bin, 'docker'), docker);
 chmodSync(join(bin, 'docker'), 0o755);
 const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
 delete env.CI;
 const run = spawnSync(process.execPath, ['scripts/lane-migrations.mjs', String(lane)], { env, encoding: 'utf8' });
 return { ...run, asked: readFileSync(join(bin, 'args'), 'utf8') };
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
