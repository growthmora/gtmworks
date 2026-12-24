import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

// Hermes tells an Agent whose Screen is up that a program with a window it starts from its terminal opens there, and sees
// to it only on its own machine. In the work sandbox the login shell gives the Agent's commands the display (work-shell).
// scripts/check-work-sandbox.mjs opens the image's own Chromium on one.
const shell = fileURLToPath(new URL('../sandbox/work-shell', import.meta.url));
const id = () => randomBytes(6).toString('hex');
/** A command of one chat's terminal, as the Engine's ssh gives it to the login shell. */
const says = (terminal, folder) => spawnSync('perl', [shell, '-c', `source /tmp/hermes-snap-${terminal}.sh >/dev/null 2>&1 || true\nbuiltin cd -- ${folder} 2> /dev/null || true\necho "$DISPLAY $XAUTHORITY"`],
  { encoding: 'utf8', input: '', env: { PATH: process.env.PATH } }).stdout.trim();

test('a command opens its windows on its own Agent’s Screen while that is up, and never on another’s', async t => {
  const agent = `ag-check-${id()}`; const screen = `/tmp/hermes-bot-desktop/${agent}`;
  mkdirSync(screen, { recursive: true }); t.after(() => rmSync(screen, { recursive: true, force: true }));
  const [own, other, early] = [id(), id(), id()];
  t.after(() => [own, other, early].forEach(terminal => ['agent', 'folder'].forEach(file => rmSync(`/tmp/hermes-${file}-${terminal}`, { force: true }))));
  writeFileSync(`${screen}/env`, `DISPLAY=:20\nXAUTHORITY=${screen}/Xauthority\nXDG_CONFIG_HOME=${screen}/xdg\n`);
  assert.equal(says(early, `/work/${agent}/sub`), '', 'no Screen is up');
  const server = createServer().listen(`${screen}/rfb.sock`); t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise(resolve => server.on('listening', resolve));
  assert.equal(says(own, `/work/${agent}/sub`), `:20 ${screen}/Xauthority`);
  assert.equal(says(own, '/tmp'), `:20 ${screen}/Xauthority`, 'wherever the chat has gone since');
  assert.equal(says(early, '/'), `:20 ${screen}/Xauthority`, 'a chat that was open before the Screen');
  assert.equal(says(other, `/work/${agent}-other`), '');
  assert.equal(says(other, `/work/${agent}`), '', 'another Agent that goes into this one’s folder');
});
