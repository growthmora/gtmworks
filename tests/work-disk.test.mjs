import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A server can run more than one Docker daemon, and a Company's work disk is of use only in the mount namespace of the one
// that runs its Engine and sandbox (#5514, sandbox/work-disk). Here the script itself runs on a stand-in /proc and /disk,
// with the commands that need root (nsenter and those on the image) standing in too: each process of the stand-in has a
// folder that is its root, and `python3` (the look from its namespace) and `nsenter` answer from it. The install job mounts a real disk (scripts/ci-install-check.sh).
const host = '/srv/gtmworks/.work-disks/first';
const commands = {
  // python3 -ISc <code> <pid> <path>: what the path is from that process's namespace, with nothing of it run.
  python3: 'exec stat -L -c %d:%i "$STAND/root/$3$4"',
  // nsenter --target <pid> --mount -- <command> ...: the command is that namespace's own, run as the host's root.
  nsenter: `pid=$2; shift 4
echo "$pid runs $*" >> "$STAND/log"
case "$1" in
  mount) [ -n "\${MOUNTS_NOTHING:-}" ] || touch "$STAND/mounted-$pid";;
  mountpoint) [ -f "$STAND/mounted-$pid" ];;
esac`,
  umount: 'echo "umount $*" >> "$STAND/log"; [ -n "${BUSY:-}" ] || rm -f "$STAND/loop"',
  losetup: 'cat "$STAND/loop" 2> /dev/null',
  e2fsck: 'echo e2fsck >> "$STAND/log"',
  sleep: '',
};

/** The script run on a server with these processes. @param {import('node:test').TestContext} t
 * @param {Record<string, {comm: string, user?: string, sees?: 'disk' | 'other', mountinfo?: string}>} processes
 * @param {{action?: string, loop?: string, env?: Record<string, string>}} [options] */
async function workDisk(t, processes, { action = 'mount', loop = '', env = {} } = {}) {
  const stand = mkdtempSync(join(tmpdir(), 'gtmworks-work-disk-'));
  t.after(() => rmSync(stand, { recursive: true, force: true }));
  for (const folder of ['bin', 'disk/fs', 'proc/self/ns']) mkdirSync(join(stand, folder), { recursive: true });
  symlinkSync('user:[1]', join(stand, 'proc/self/ns/user'));
  writeFileSync(join(stand, 'proc/self/mountinfo'), '');
  // A disk already of the size asked, so nothing is made or resized.
  writeFileSync(join(stand, 'disk/fs.img'), Buffer.alloc(1048576));
  for (const [pid, { comm, user = 'user:[1]', sees = 'disk', mountinfo = '' }] of Object.entries(processes)) {
    mkdirSync(join(stand, 'proc', pid, 'ns'), { recursive: true });
    writeFileSync(join(stand, 'proc', pid, 'comm'), `${comm}\n`);
    writeFileSync(join(stand, 'proc', pid, 'mountinfo'), mountinfo);
    symlinkSync(user, join(stand, 'proc', pid, 'ns/user'));
    const seen = join(stand, 'root', pid, host);
    mkdirSync(join(seen, '..'), { recursive: true });
    if (sees === 'disk') symlinkSync(join(stand, 'disk'), seen); else mkdirSync(seen);
  }
  for (const [name, body] of Object.entries(commands)) writeFileSync(join(stand, 'bin', name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  if (loop) writeFileSync(join(stand, 'loop'), loop);
  const script = join(stand, 'work-disk');
  writeFileSync(script, readFileSync('sandbox/work-disk', 'utf8').replaceAll('/proc/', `${stand}/proc/`).replace(/(?<=[= ])\/disk\b/g, `${stand}/disk`));
  const { status, stderr } = await new Promise(resolve => execFile('sh', [script, action, host, '1m'],
    { env: { ...process.env, PATH: `${stand}/bin:${process.env.PATH}`, STAND: stand, ...env } },
    (error, _out, stderr) => resolve({ status: error ? error.code : 0, stderr })));
  const log = readFileSync(join(stand, 'log'), 'utf8').trimEnd().split('\n');
  return { status, stderr, log };
}
const mountedBy = (/** @type {string} */ pid) => ['e2fsck', `${pid} runs mount -o loop,nodev,nosuid ${host}/fs.img ${host}/fs`, `${pid} runs mountpoint -q ${host}/fs`];

test('the disk is mounted for the daemon that started the helper, not for a rootless one met first', async t => {
  const { status, stderr, log } = await workDisk(t, { 1: { comm: 'systemd' }, 1495: { comm: 'dockerd', user: 'user:[2]' }, 1580: { comm: 'dockerd' } });
  assert.equal(status, 0, stderr);
  assert.deepEqual(log, mountedBy('1580'));
});

test('a daemon inside a container, which has another folder at the same path, is passed over and none of its programs is run', async t => {
  const { status, stderr, log } = await workDisk(t, { 1: { comm: 'systemd' }, 1495: { comm: 'dockerd', sees: 'other' }, 1580: { comm: 'dockerd' } });
  assert.equal(status, 0, stderr);
  assert.deepEqual(log, mountedBy('1580'));
});

test('with no daemon of its own the disk is mounted from the host’s first process', async t => {
  const { status, stderr, log } = await workDisk(t, { 1: { comm: 'systemd' }, 1495: { comm: 'dockerd', user: 'user:[2]' } });
  assert.equal(status, 0, stderr);
  assert.deepEqual(log, mountedBy('1'));
});

test('a mount the daemon does not see fails and names the daemon', async t => {
  const { status, stderr } = await workDisk(t, { 1: { comm: 'systemd' }, 1580: { comm: 'dockerd' } }, { env: { MOUNTS_NOTHING: '1' } });
  assert.equal(status, 1);
  assert.equal(stderr, `work-disk: the disk is not mounted at ${host}/fs where the Docker daemon (process 1580) looks for it\n`);
});

test('a disk an earlier release mounted for another daemon is unmounted there before it is checked', async t => {
  // The kernel names the mount by its resolved path, a space escaped, which need not read as the path the installer gave.
  const stranded = (/** @type {string} */ device) => `90 80 ${device} / /mnt/resolved\\040path/fs rw,nosuid,nodev - ext4 /dev/loop0 rw\n`;
  const processes = {
    1: { comm: 'systemd' }, 1495: { comm: 'dockerd', user: 'user:[2]', mountinfo: stranded('7:0') }, 1580: { comm: 'dockerd' },
    // Another daemon's own disk is not this one's.
    1600: { comm: 'dockerd', sees: /** @type {const} */ ('other'), mountinfo: stranded('7:3') },
  };
  // One that something there still holds is not checked while it is mounted.
  const held = await workDisk(t, processes, { loop: '  7:0\n', env: { BUSY: '1' } });
  assert.equal(held.status, 1);
  assert.match(held.stderr, /the disk is still in use by a running container/);
  assert.deepEqual(held.log, [`umount -i -N 1495 ${host}/fs`]);
  const { status, stderr, log } = await workDisk(t, processes, { loop: '  7:0\n' });
  assert.equal(status, 0, stderr);
  assert.deepEqual(log, [`umount -i -N 1495 ${host}/fs`, ...mountedBy('1580')]);
});
