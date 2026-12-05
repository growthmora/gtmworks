import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testDb } from './pgtap.mjs';

// ADR 0047 (#1629): a migration's version comes from its own ticket, so a pull request can merge after one whose version
// is newer than its own. An install that already applied the newer migration applies the older one on its next update:
// this replays the installer's own `apply_migrations` (scripts/install.sh), the block every install, update and restore
// runs, twice on one database. The first update carries the newer migration only; the second carries both, and applies
// the older one alone. The block is run as written, with `compose` handing its psql script here and each `\ir` it
// names read in from the file the install mounts at that path.
const install = readFileSync('scripts/install.sh', 'utf8');
const start = install.indexOf('apply_migrations() {');
const block = install.slice(start, install.indexOf('\n}\n', start) + 3);
const older = '20991230099980_older_probe.sql', newer = '20991231099990_newer_probe.sql';
const files = {
 [older]: 'create table public.update_probe_older(id integer);\n',
 [newer]: 'create table public.update_probe_newer(id integer);\n',
};

function update(names) {
 const dir = mkdtempSync(join(tmpdir(), 'gtmworks-older-migration-'));
 try {
  mkdirSync(join(dir, 'supabase/migrations'), { recursive: true });
  mkdirSync(join(dir, '.install-lock'));
  for (const name of names) writeFileSync(join(dir, 'supabase/migrations', name), files[name]);
  const run = spawnSync('bash', ['-c', `compose() { cat; }\n${block}apply_migrations`], { cwd: dir, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`apply_migrations failed: ${run.stderr}`);
  return run.stdout.replace(/^\\ir (\S+)$/gm, (_, path) => path === '/bootstrap-grants.sql'
   ? readFileSync('scripts/local-default-privileges.sql', 'utf8')
   : readFileSync(join(dir, 'supabase/migrations', path.replace(/^\/migrations\//, '')), 'utf8'));
 } finally { rmSync(dir, { recursive: true, force: true }); }
}

const first = update([newer]);
const second = update([older, newer]);
if (!second.includes(`\\echo Applying migration: ${older}`)) throw new Error('the second update does not carry the older migration');
const sql = `begin;
create extension if not exists pgtap with schema extensions;
select plan(5);
${first}
select has_table('public','update_probe_newer','the first update applies the newer migration');
select hasnt_table('public','update_probe_older','the first update carries no older migration');
${second}
select has_table('public','update_probe_older','the next update applies the migration older than the newest applied');
select is((select count(*)::int from gtmworks_install.schema_migrations where name in ('${older}','${newer}')),2,'both are recorded');
select has_table('public','update_probe_newer','the newer migration is not applied again (a second create would have failed)');
select * from finish();
rollback;
`;
testDb(import.meta.url, sql);
