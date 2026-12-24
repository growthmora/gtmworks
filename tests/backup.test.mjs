import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { backupIncludes, backupExcludes, backupCommands } from '../lib/backup.mjs';
import { messages as appMessages } from '../lib/i18n.mjs';

// #33: the Backup section in Settings lists what the install's backup archives. The list is the contract: it must be
// exactly the paths scripts/install.sh puts in its archive, so the section can never promise more or less than backup does.
const install = readFileSync('scripts/install.sh', 'utf8');

function archivedPaths() {
  // Since #3079 the archive is compressed from a staging volume with the held copy's list of entries (backup_compress),
  // which backup_copy writes there from /tmp/entries.
  const compress = install.indexOf('tar -czf - --no-recursion -T /staging/entries');
  assert.notEqual(compress, -1, 'scripts/install.sh compresses the archive from the held copy\'s list of entries');
  assert.notEqual(install.indexOf('> .install-lock/backup.tgz', compress), -1, 'the backup tar writes .install-lock/backup.tgz');
  const copy = install.indexOf('backup_copy() {');
  const start = install.indexOf('} > /tmp/entries', copy);
  assert.ok(copy >= 0 && start > copy && install.indexOf('cp /tmp/entries /staging/entries', start) > start, 'the held copy keeps its list for the archive');
  // Since #1803 tar archives each entry by its own path, listed by `find` from the folders and files the backup holds:
  // the paths every walk that feeds the list starts from (written into it, or into /tmp/found, which it reads), up to
  // each walk's first test.
  const list = install.slice(install.lastIndexOf('\n      {\n', start), start);
  const found = install.slice(copy, start).split('\n').map(line => line.trim())
    .filter(line => line.startsWith('find ') && /> \/tmp\/found( \|\| walked)?$/.test(line));
  const finds = [...list.split('\n').map(line => line.trim()).filter(line => line.startsWith('find ')), ...found];
  assert.ok(finds.length > 0, 'the archive is made from the paths its list finds');
  return finds.flatMap(line => {
   const args = line.split(/\s+/).slice(1).filter(arg => arg !== '\\');
   const tests = args.findIndex(arg => arg.startsWith('\\(') || arg.startsWith('-') || arg.startsWith('!') || arg === '|');
   return tests === -1 ? args : args.slice(0, tests);
  }).sort();
}

test('the Backup section holds exactly what scripts/install.sh archives', () => {
  // #349 added the Agents' Hermes data to the archive; #386 holds every Company's Engine data, one folder per Engine.
  assert.deepEqual(archivedPaths(), backupIncludes.flatMap(item => item.paths).sort());
});

test('every archive path belongs to one item the section names, and every item names a message in the catalogue', () => {
  const en = appMessages;
  const paths = backupIncludes.flatMap(item => item.paths);
  assert.equal(new Set(paths).size, paths.length, 'no path is listed twice');
  for (const item of [...backupIncludes, ...backupExcludes]) {
    assert.ok(en[item.title], `en: ${item.title}`);
    if (item.detail) {
      assert.ok(en[item.detail], `en: ${item.detail}`);
    }
  }
  for (const { title } of backupCommands.install) {
    assert.ok(en[title], `the catalogue: ${title}`);
  }
  for (const command of backupCommands.source) {
    assert.ok(en[command] === undefined, `${command} is a command, not a message key`);
  }
});

// ADR 0048: a copy an Agent's Git made on the same disk shares its files by second names, and misses them after a restore.
test('what the installer leaves out of the folders it copies is named as not included', () => {
  const installer = readFileSync('scripts/install.sh', 'utf8');
  const named = new Set(backupExcludes.map(item => item.title));
  for (const [leavesOut, title] of [[/-type f -links \+1/, 'settingsBackupExcludeLinks'], [/node_modules/, 'settingsBackupExcludeCaches']]) {
    assert.match(installer, leavesOut);
    assert.ok(named.has(title), title);
  }
});

test('no backup or restore route exists: both stay on the host (#33)', () => {
  const walk = dir => readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
  assert.deepEqual(walk('app/api').filter(file => /backup|restore/i.test(file)), []);
});

// #386: every Company's Engine is in the backup, the restore brings them all back, and the update moves them all.
test('the install guide says every Company Engine is in the backup, the restore and the update', () => {
  const readme = readFileSync('docs/install.md', 'utf8');
  const section = name => readme.split(new RegExp(`^## ${name}$`, 'm'))[1].split(/^## /m)[0];
  for (const name of ['Update', 'Backup', 'Restore']) {
    assert.match(section(name), /every Company's Engine included/, name);
  }
  assert.match(section('Backup'), /each Company's Engine data volume/, 'the backup names every Engine volume');
  assert.match(section('Restore'), /refuses\s+an archive it cannot fully restore/, 'restore refuses an incomplete archive');
});

// Spec #667 story 30: an archived Conversation is still archived after a backup and a restore. Channels are switched off
// (spec #921) and the old board's Cards left with its tables (#1296): the install makes and checks none.
// Archived is a time and a person on it, kept in the database the archive holds whole; the backup area archives one in
// every Company before the backup and finds each still archived after the restore (`./ci.sh install backup`).
// An archived Conversation's Engine session flag is in that Engine's own data, which the archive holds too.
test('a backup and a restore keep archived Conversations archived', () => {
  const area = readFileSync('scripts/ci-install-check.sh', 'utf8');
  const backup = area.slice(area.indexOf('\nbackup() {'), area.indexOf('\n}\n', area.indexOf('\nbackup() {')));
  assert.match(backup, /(insert into|update) public\.conversations\b[^\n]*archived_at/, 'the backup area archives a Conversation before the backup');
  const read = backup.indexOf('archived_rows > archived.before'); const backedUp = backup.indexOf('sh scripts/install.sh backup');
  assert.ok(read >= 0 && backedUp >= 0 && read < backedUp, 'and reads them before the backup');
  assert.match(backup, /diff -u archived\.before archived\.after \|\| fail 'the restore keeps archived Conversations archived'/, 'and finds them archived after the restore');
  const archived = archivedPaths();
  assert.ok(archived.includes('var/lib/postgresql/data'), 'the database is in the archive');
  assert.ok(archived.includes('engines'), 'every Engine\'s data, which holds its sessions and their flags, is in the archive');
});
