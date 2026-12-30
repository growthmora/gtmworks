// The Company's Screen awake with a page open in a Company's work sandbox, the work the install's default sandbox memory is
// measured on (#711). The Screen is started as the pinned Engine starts one inside its sandbox
// (tools/bot_desktop/sandbox_host.py start()): the Engine's own launcher.sh, handed in by the proof, runs Xvnc and Xfce in
// a session of its own on display :20 at the Engine's 1440x900; then Chromium, the sandbox image's own, opens one page on
// it with the flags of the Screen's Browser icon (tools/bot_desktop/browser.py dock_argv), and the driver computer_use
// runs there (`cua-driver mcp --no-overlay`) is started beside it. Run inside a running sandbox as its ordinary user by the
// install proof's sizes area (scripts/ci-install-check.sh), its source on stdin and the launcher in the environment:
//   docker exec -i -e SCREEN_LAUNCHER=<base64 of launcher.sh> <sandbox> node --input-type=module - [url] < sandbox/check/screen.mjs
// While it runs it reads the sandbox's own memory cgroup every 100 ms, as sandbox/check/render.mjs does, so the numbers
// it prints are the whole container's working set (usage less the page cache the kernel can drop). It prints one line
// for a person and one `screen=` JSON line for the proof, stops everything it started, and exits non-zero when the Screen
// or the page does not come up.
//
// Then the browser's window (#5401), opened as the Browser button opens it (the first Chromium under /opt/playwright, as
// bots/desktop/sandbox_host.py finds it) and as an Agent's command does, on a new folder and on one that kept a small window:
// each fills the desktop's free area, and none has the bar "Chrome for Testing is only for automated testing", which makes
// the browser's own part taller. With SCREEN_PICTURE set, a picture of the last one is written there.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const page = process.argv[2] || 'https://business.google.com/en-all/google-ads/';
const settle = 25000;
const folder = mkdtempSync(join(tmpdir(), 'screen-'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const mib = bytes => Math.round(bytes / 1048576);

const v2 = existsSync('/sys/fs/cgroup/memory.current');
const read = file => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };
const stat = key => Number(read(v2 ? '/sys/fs/cgroup/memory.stat' : '/sys/fs/cgroup/memory/memory.stat').match(new RegExp(`^${key} (\\d+)$`, 'm'))?.[1] ?? 0);
const usage = () => Number(read(v2 ? '/sys/fs/cgroup/memory.current' : '/sys/fs/cgroup/memory/memory.usage_in_bytes')) || 0;
const workingSet = () => Math.max(0, usage() - stat(v2 ? 'inactive_file' : 'total_inactive_file'));
const asleep = workingSet();
let peak = asleep;
const sampler = setInterval(() => { peak = Math.max(peak, workingSet()); }, 100);
const deadline = setTimeout(() => { console.error('screen: did not finish within 240 s'); stopAll(); process.exit(1); }, 240000);

const launcher = Buffer.from(process.env.SCREEN_LAUNCHER || '', 'base64');
const started = [];
// Each child leads a session of its own, as the Engine's launcher does, so one kill takes everything it started.
const start = (command, args, env = {}) => {
  const child = spawn(command, args, { cwd: folder, detached: true, stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, ...env } });
  child.on('error', () => {});
  started.push(child);
  return child;
};
// Each group is also killed member by member (`pkill -g`), as a group signal does not reach every member on every kernel.
function stop(child) {
  try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  spawnSync('pkill', ['-KILL', '-g', String(child.pid)]);
}
function stopAll() { started.forEach(stop); }
// The tabs and the address bar take 87 pixels of the pinned browser's window, and the warning bar 56 more.
const ownPart = 100;
// The size of the window a page is open in, and the height the page itself has.
const windowOf = async profile => {
  const [port] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n');
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const answer = new Promise(resolve => { socket.onmessage = event => resolve(JSON.parse(event.data).result.result.value); });
  socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: '({outer:[outerWidth,outerHeight],inner:innerHeight})', returnByValue: true } }));
  const size = await answer; socket.close();
  return size;
};

try {
  if (!launcher.length) throw new Error('no launcher.sh was handed in (SCREEN_LAUNCHER)');
  writeFileSync(join(folder, 'launcher.sh'), launcher, { mode: 0o700 });
  const display = {
    HERMES_BD_PROFILE: 'ag-screen-check', HERMES_BD_DISPLAY_NUM: '20', HERMES_BD_SOCKET: join(folder, 'rfb.sock'),
    HERMES_BD_XAUTH: join(folder, 'Xauthority'), HERMES_BD_ENV_FILE: join(folder, 'env'), HERMES_BD_CONFIG_HOME: join(folder, 'xdg'),
    HERMES_BD_GEOMETRY: '1440x900', HERMES_BD_WALLPAPER: join(folder, 'wallpaper.png'),
  };
  start('bash', [join(folder, 'launcher.sh')], display);
  let published = null;
  for (let attempt = 0; attempt < 200 && !published; attempt++) {
    const text = read(display.HERMES_BD_ENV_FILE);
    if (text.includes('DISPLAY=') && existsSync(display.HERMES_BD_SOCKET)) published = Object.fromEntries(text.trim().split('\n').map(line => line.split(/=(.*)/s).slice(0, 2)));
    else await sleep(100);
  }
  if (!published) throw new Error(`the Screen did not publish its display within 20 s: ${read(join(folder, 'launcher.log')).slice(-400)}`);
  await sleep(3000);
  const desktop = workingSet();
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const profile = join(folder, 'browser-profile');
  const browser = start('chromium', [`--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--test-type',
    `--disk-cache-size=${256 * 1024 * 1024}`, ...(proxy ? [`--proxy-server=${proxy}`] : []), page], published);
  start('cua-driver', ['mcp', '--no-overlay'], { ...published, CUA_DRIVER_RS_TELEMETRY_ENABLED: '0' });
  // The page is open once Chromium's devtools list it at an http(s) address with a title.
  let opened = null;
  for (let attempt = 0; attempt < 600 && !opened; attempt++) {
    try {
      const [port] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n');
      const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      opened = pages.find(candidate => candidate.type === 'page' && /^https?:/.test(candidate.url) && candidate.title && !candidate.url.includes(candidate.title));
    } catch {}
    if (!opened) await sleep(100);
  }
  if (!opened) throw new Error(`Chromium opened no page at ${page} within 60 s`);
  await sleep(settle);
  const awake = workingSet();
  clearInterval(sampler);
  peak = Math.max(peak, awake);
  const result = { page, title: opened.title, asleepMiB: mib(asleep), desktopMiB: mib(desktop), awakeMiB: mib(awake), peakMiB: mib(peak) };
  console.log(`screen: asleep the sandbox held ${result.asleepMiB} MiB; one Screen awake held ${result.desktopMiB} MiB, and ${result.awakeMiB} MiB with "${result.title}" open (${page}), peaking at ${result.peakMiB} MiB working set`);
  console.log(`screen=${JSON.stringify(result)}`);
  stop(browser);
  const run = (command, args) => String(spawnSync(command, args, { env: { ...process.env, ...published } }).stdout);
  const [, , width, height] = run('xprop', ['-root', '_NET_WORKAREA']).match(/\d+/g).map(Number);
  const button = run('bash', ['-c', 'for c in /opt/playwright/chromium-*/chrome-linux*/chrome; do [ -x "$c" ] && { printf %s "$c"; exit; }; done']);
  for (const [name, command, kept] of [['the Browser button', button, false], ['the Browser button, on a folder that kept 900 by 600', button, true], ["an Agent's chromium, on a folder that kept 900 by 600", 'chromium', true]]) {
    const own = mkdtempSync(join(folder, 'window-'));
    if (kept) { mkdirSync(join(own, 'Default')); writeFileSync(join(own, 'Default', 'Preferences'), JSON.stringify({ browser: { window_placement: { left: 40, top: 60, right: 940, bottom: 660, maximized: false, work_area_left: 0, work_area_top: 28, work_area_right: 1440, work_area_bottom: 856 } } })); }
    const opens = start(command, [`--user-data-dir=${own}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--test-type', 'data:text/html,<title>window</title>'], published);
    let window = null;
    for (let attempt = 0; attempt < 200 && !(window?.outer[0] === width && window.outer[1] === height); attempt++) {
      await sleep(100);
      try { window = await windowOf(own); } catch {}
    }
    // The page takes its place in the window a moment after the window has its size, and a bar slides in over it.
    if (window) { await sleep(2000); window = await windowOf(own); }
    if (process.env.SCREEN_PICTURE) run('import', ['-window', 'root', process.env.SCREEN_PICTURE]);
    stop(opens);
    if (!window) throw new Error(`${name} opened no window`);
    console.log(`screen: ${name} opened a window of ${window.outer.join(' by ')} on a free area of ${width} by ${height}, ${window.outer[1] - window.inner} of it the browser's own part`);
    if (window.outer[0] !== width || window.outer[1] !== height) throw new Error(`${name} does not fill the desktop`);
    if (window.outer[1] - window.inner > ownPart) throw new Error(`${name} opened with a bar over the page`);
  }
} catch (error) {
  console.error(`screen: ${error.message}`);
  process.exitCode = 1;
} finally {
  clearInterval(sampler);
  clearTimeout(deadline);
  stopAll();
  await sleep(500);
  rmSync(folder, { recursive: true, force: true });
  process.exit(process.exitCode ?? 0);
}
