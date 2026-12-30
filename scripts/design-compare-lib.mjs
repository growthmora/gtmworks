// Helpers for scripts/design-compare.mjs (#285): argument checks, the screen table, output names, a press
// that waits for the page and a static server over design-reference-layout/ that never answers outside it.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';

export const fixture = {
  file: 'scripts/design-compare-fixture.sql',
  mainAgent: '61000000-0000-0000-0000-000000000001',
  agent: '61000000-0000-0000-0000-000000000002',
  // SEO & Content, made from the ready-made SEO content writer, with no Conversation yet (#170).
  newAgent: '61000000-0000-0000-0000-000000000003',
  // Analyst, for which Lead proposed a faster model (#19), waiting on Omar's OK (#178).
  analyst: '61000000-0000-0000-0000-000000000004',
};
const company = '/c/pq-learning/';
const board = 'plan/b/61000000-0000-0000-0000-000000000011';
const route = (hash, path) => ({ hash: '#/' + hash, builtPath: company + path });
export const screens = {
  chats: route('chats', 'chat'),
  inbox: route('inbox', 'approvals'),
  plan: route('plan', board),
  'boards-home': route('home', 'plan'),
  card: route('card', 'plan/c/61000000-0000-0000-0000-000000000013'),
  kanban: route('kanban', 'work/kanban'),
  dock: route('dock', board),
  search: route('search', board),
  phone: route('phone', 'chat'),
  agents: route('agents', 'agents'),
  agent: route('agents/lead', 'agents'),
  // The prototype opens at a section; on a phone the bare address is the list of sections (#3950).
  settings: route('settings', 'settings?section=company'),
};

export const defaultBuiltUrl = 'http://127.0.0.1:3000';
// The seeded Owner of every company.
export const defaultSignIn = 'omar@example.com';

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.exitCode = 2;
  }
}

const valued = { '--screen': 'screen', '--width': 'width', '--built-path': 'builtPath', '--built-url': 'builtUrl', '--sign-in': 'signIn', '--out': 'out' };

export function parseArgs(argv) {
  const raw = {};
  let referenceOnly = false;
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--reference-only') { referenceOnly = true; continue; }
    if (!(flag in valued)) throw new UsageError(`Unknown option ${flag}.`);
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`${flag} needs a value.`);
    raw[valued[flag]] = value;
  }
  for (const name of ['screen', 'width']) if (raw[name] === undefined) throw new UsageError(`--${name} is required.`);
  if (!Object.hasOwn(screens, raw.screen)) throw new UsageError(`Unknown screen "${raw.screen}". Valid screens: ${Object.keys(screens).join(', ')}.`);
  if (!/^[1-9]\d{1,4}$/.test(raw.width)) throw new UsageError('--width must be a whole number of pixels between 10 and 99999.');
  const builtPath = raw.builtPath ?? screens[raw.screen].builtPath;
  return {
    screen: raw.screen,
    width: Number(raw.width),
    builtPath,
    builtUrl: (raw.builtUrl ?? defaultBuiltUrl).replace(/\/+$/, ''),
    signIn: raw.signIn,
    out: raw.out,
    referenceOnly,
  };
}

export function outputPaths({ screen, width, out }) {
  const sideBySide = out ?? `test-results/design-compare/${screen}-${width}.png`;
  const stem = sideBySide.replace(/\.png$/i, '');
  return { sideBySide, report: stem + '.json', reference: `${stem}-reference.png`, built: `${stem}-built.png` };
}

// Presses a button until its panel shows: a press before the page has come alive does nothing (#5601). A button that
// says it is pressed is left alone, as a second press on Lead's closes the dock.
export async function pressUntilShown(button, panel, timeout = 30000) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      if (!await panel.isVisible() && await button.getAttribute('aria-pressed', { timeout: 1000 }) !== 'true') await button.click({ timeout: 1000 });
      return await panel.waitFor({ timeout: 1000 });
    } catch (error) {
      if (error.name !== 'TimeoutError') throw error;
      if (Date.now() >= end) throw new Error(`${panel} did not show within ${timeout / 1000} s: ${error.message}`);
    }
  }
}

// Maps a request path to a file inside root, or null when it is malformed or would leave root.
export function resolveStaticPath(root, requestPath) {
  let path;
  try {
    path = decodeURIComponent(requestPath.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  if (path.includes('\0')) return null;
  const base = resolve(root);
  const file = resolve(base, `.${path.endsWith('/') ? `${path}index.html` : path}`);
  return file.startsWith(base + sep) ? file : null;
}

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff' };

// Serves root on 127.0.0.1 at a free port. Resolves with the listening server.
export function startStaticServer(root) {
  const server = createServer((request, response) => {
    const file = resolveStaticPath(root, request.url ?? '/');
    let found = false;
    try { found = file !== null && statSync(file).isFile(); } catch { found = false; }
    if (!found) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }
    response.writeHead(200, { 'content-type': types[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    createReadStream(file).pipe(response);
  });
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => done(server));
  });
}

// Resolve from this checkout independently of the invoking directory.
export const referenceRoot = join(import.meta.dirname, '..', 'design-reference-layout');

/**
 * What differs between a reference folder and its SHA256SUMS: a listed file changed or missing, a file the list does not
 * name, a malformed line. Empty when the folder is the approved copy. The comparison tool is the one reader of the frozen
 * reference, so it checks the folder before it draws a screen from it (#285, #271). @param {string} root @returns {string[]}
 */
export function referenceProblems(root) {
  const sums = join(root, 'SHA256SUMS');
  if (!existsSync(sums)) return [`${sums} is missing`];
  const problems = [];
  const listed = new Set();
  for (const line of readFileSync(sums, 'utf8').split('\n').filter(Boolean)) {
    const match = line.match(/^([0-9a-f]{64}) [ *](.+)$/);
    if (!match) { problems.push(`SHA256SUMS line is not "<sha256>  <path>": ${line}`); continue; }
    const path = match[2].replace(/^\.\//, '');
    listed.add(path);
    const file = join(root, path);
    if (!existsSync(file)) problems.push(`listed file is missing: ${path}`);
    else if (createHash('sha256').update(readFileSync(file)).digest('hex') !== match[1]) problems.push(`changed: ${path}`);
  }
  if (!listed.has('app/index.html')) problems.push('SHA256SUMS does not list app/index.html');
  const files = (directory, prefix = '') => readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? files(join(directory, entry.name), path) : [path];
  });
  for (const path of files(root)) if (path !== 'SHA256SUMS' && !listed.has(path)) problems.push(`not in SHA256SUMS: ${path}`);
  return problems;
}
