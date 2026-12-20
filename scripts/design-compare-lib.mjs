// The measured design compare (#3792; the tool of #285, pointed at the new layout): the screen map of spec #3698 against
// the approved prototype `design-reference-layout/`, what is measured on each screen, the verdict, the allow file, which
// screens a change touches, and a static server over the reference that never answers outside it. The browser work is
// scripts/design-compare.mjs; usage and the rules are design/COMPARE.md.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';

// GTMWORKS_DESIGN_REFERENCE points the tool at another copy of the reference: a test gives it a broken one (#271).
export const referenceRoot = process.env.GTMWORKS_DESIGN_REFERENCE || join(import.meta.dirname, '..', 'design-reference-layout');
/** The prototype's one page; every screen is an address of it (`#/chats`, `#/agents` …, its README, "Using it"). */
export const referencePage = 'app/index.html';

/** The two sizes every screen is measured at (spec #3698, "Implementation Decisions": 1440 × 900 and 390 × 844). */
export const sizes = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

/**
 * The frame's landmarks at each size: where each sits on the reference and on the built page. A selector list is read in
 * order and the first element drawn inside the window counts; the built side also looks inside a same-origin frame (the
 * Plan board's page is the Add-on's, in an iframe). The sizes are the prototype's own (NOTES.md, "Shell: rail 64, panel
 * 248, top bar 40, header row 44, Agent strip 48, dock 360, peek 600").
 * @typedef {{ name: string, reference: string, built: string }} Landmark
 * @type {Record<keyof typeof sizes, Landmark[]>}
 */
export const landmarks = {
  desktop: [
    { name: 'rail', reference: 'nav.rail', built: 'nav.shell-rail' },
    { name: 'top bar', reference: 'header.topbar', built: 'header.shell-top' },
    { name: 'context panel', reference: 'aside.ctx', built: 'aside#sidebar' },
    { name: 'page head', reference: '.page-head', built: 'header.frame-head, header.work-head, header.board-head' },
    { name: 'page', reference: 'main.page', built: 'div.shell' },
    { name: 'Agent strip', reference: 'aside.astrip', built: 'aside.astrip, aside.agent-strip' },
  ],
  phone: [
    { name: 'top bar', reference: 'header.m-top', built: 'header.frame-head' },
    { name: 'page', reference: 'main.page', built: 'div.app-content' },
    { name: 'tab bar', reference: 'nav.tabbar', built: 'nav.shell-tabbar' },
  ],
};

/**
 * Named elements whose computed colours and type are compared. `props` are CSS properties read with getComputedStyle;
 * a colour is compared as the colour drawn (rgba), whatever its notation, a font family by its first name.
 * @typedef {{ name: string, reference: string, built: string, props: string[] }} Styled
 * @type {Record<keyof typeof sizes, Styled[]>}
 */
export const styled = {
  desktop: [
    { name: 'rail', reference: 'nav.rail', built: 'nav.shell-rail', props: ['background-color'] },
    { name: 'rail label', reference: '.rail-item > span:last-child', built: '.rail-item .rail-name', props: ['font-family', 'font-size', 'font-weight', 'color'] },
    { name: 'top bar', reference: 'header.topbar', built: 'header.shell-top', props: ['background-color'] },
    { name: 'wordmark', reference: 'header.topbar .wordmark', built: 'header.shell-top .shell-word', props: ['font-family', 'font-size', 'font-weight', 'color'] },
    { name: 'search box', reference: '.tb-search', built: '#btn-search', props: ['font-size', 'color'] },
    { name: 'context panel', reference: 'aside.ctx', built: 'aside#sidebar', props: ['background-color'] },
    { name: 'context panel title', reference: 'aside.ctx .ctx-title', built: 'aside#sidebar .ctx-title', props: ['font-size', 'font-weight', 'color'] },
    { name: 'page', reference: 'main.page', built: 'div.shell', props: ['background-color'] },
  ],
  phone: [
    { name: 'top bar', reference: 'header.m-top', built: 'header.frame-head', props: ['background-color'] },
    { name: 'page', reference: 'main.page', built: 'div.app-content, div.shell', props: ['background-color'] },
    { name: 'tab bar', reference: 'nav.tabbar', built: 'nav.shell-tabbar', props: ['background-color'] },
    { name: 'tab label', reference: 'nav.tabbar button', built: 'nav.shell-tabbar .tab-item', props: ['font-size', 'font-weight', 'color'] },
  ],
};

/** How far a landmark may sit from the reference's, in CSS pixels, on each edge and in each size. */
export const tolerance = { px: 4, channel: 4, alpha: 0.03, fontSize: 0.5 };

/**
 * The screens of spec #3698, each with its prototype address, its built page on the seeded data (with the compare's own
 * board when the run makes it: `--fixture`, `boardFixture` below), the steps that open its state on each side, the
 * landmarks of its own (a peek, the dock), and the source paths that draw it, for which a pull request runs it (`screensFor`).
 * A built step is one `click` or `waitFor` with a CSS selector, or `press` with a key as Playwright names it.
 * The phone is no screen of its own: every screen is measured at 390 × 844 as well, where the prototype draws its phone.
 * @typedef {{ name: string, reference: string, built: string | ((fixture: BoardFixture | null) => string), builtSteps?: Record<string, string>[], extra?: Landmark[], paths: RegExp[] }} Screen
 * @typedef {{ board: string, card: string }} BoardFixture
 * @type {Record<string, Screen>}
 */
export const screens = {
  chats: { name: 'Chats', reference: '#/chats', built: '/c/rs-learning',
    paths: [/^app\/(conversation|team-table|recent-chats|private-line|composer-|reply-|turn-cards|message-|lead-welcome|agent-(details|empty-chat|reply|working|screen|activity))/, /^app\/conversation\//, /^app\/c\/\[slug\]\/(team|chat|conversations)\//] },
  inbox: { name: 'Inbox', reference: '#/inbox', built: '/c/rs-learning/approvals',
    paths: [/^app\/(inbox|approvals-count|permission-card|question-card)/, /^app\/shell\/inbox\.css$/, /^app\/c\/\[slug\]\/\[\[\.\.\.section\]\]\//] },
  agents: { name: 'Agents', reference: '#/agents', built: '/c/rs-learning/agents',
    paths: [/^app\/(agents-place|agent-grid|agent-card)/, /^app\/c\/\[slug\]\/agents\//] },
  plan: { name: 'Work › Plan', reference: '#/plan', built: fixture => fixture ? `/c/rs-learning/plan/b/${fixture.board}` : '/c/rs-learning/plan',
    paths: [/^app\/c\/\[slug\]\/plan\//, /^app\/work-tabs\.tsx$/, /^addons\/plan-board\/(public|design)\//] },
  kanban: { name: 'Work › Kanban', reference: '#/kanban', built: '/c/rs-learning/work/kanban',
    // The prototype's Kanban opens with a task's window (t2); built, the first task's.
    builtSteps: [{ waitFor: '.kcard' }, { click: '.kcard .kcard__title' }, { waitFor: 'dialog.cw[open]' }],
    extra: [{ name: 'task window', reference: 'section.peek', built: 'dialog.cw[open]' }],
    paths: [/^app\/(board|kanban-look|card-|new-card)/, /^app\/work-tabs\.tsx$/, /^app\/c\/\[slug\]\/\[\[\.\.\.section\]\]\//] },
  card: { name: 'Card open', reference: '#/card', built: fixture => fixture ? `/c/rs-learning/plan/c/${fixture.card}` : '/c/rs-learning/plan',
    extra: [{ name: 'card peek', reference: 'section.peek', built: '.card-peek, .card-window, dialog[open]' }],
    paths: [/^app\/c\/\[slug\]\/plan\//, /^addons\/plan-board\/(public|design)\//] },
  dock: { name: 'Lead’s dock', reference: '#/dock', built: fixture => fixture ? `/c/rs-learning/plan/b/${fixture.board}` : '/c/rs-learning/plan',
    builtSteps: [{ click: 'header.shell-top button:has-text("Ask Lead")' }, { waitFor: 'aside.lead-dock' }],
    extra: [{ name: 'Lead’s dock', reference: 'section.dock', built: 'aside.lead-dock' }],
    paths: [/^app\/lead-dock\.tsx$/, /^app\/shell\/details\.css$/] },
  settings: { name: 'Settings', reference: '#/settings/company', built: '/c/rs-learning/settings',
    paths: [/^app\/settings-/, /^app\/settings\.css$/, /^app\/c\/\[slug\]\/@settings\//] },
};

/** What draws every screen: the shell and its tokens, and the compare itself (the tool, its map, its allow file, the reference). */
export const everyScreen = [
  /^app\/(frame|shell|shell-[a-z]+|page-frame|layout|sidebar-[a-z-]+|command-search|more-menu|floating-box|person-face|face)\.(tsx|css)$/,
  /^app\/shell\//, /^app\/(tokens|globals|sheet|toast)\.css$/, /^app\/c\/\[slug\]\/(layout|default)\.tsx$/,
  /^lib\/navigation\.ts$/, /^components\/shell-icon\.tsx$/,
  /^scripts\/design-compare/, /^design\/compare-allow\.json$/, /^design-reference-layout\//,
];

/** The screens a change to these files touches, in the map's order. */
export function screensFor(/** @type {string[]} */ files) {
  if (files.some(file => everyScreen.some(path => path.test(file)))) return Object.keys(screens);
  return Object.entries(screens).filter(([, screen]) => files.some(file => screen.paths.some(path => path.test(file)))).map(([key]) => key);
}

/** The built page of a screen, on the compare's board when the run made it. */
export const builtPathOf = (/** @type {Screen} */ screen, /** @type {BoardFixture | null} */ fixture) => typeof screen.built === 'function' ? screen.built(fixture) : screen.built;

/**
 * The board a run makes for the Plan, card and dock screens (`--fixture`, only into a throwaway stack: CI's own, or
 * `npm run cloud:up`'s): the prototype's Content Calendar with its five lists and a card in each, through the Add-on's
 * own API as the signed-in Owner, as a person makes it.
 */
export const boardFixture = {
  name: 'Content Calendar',
  lists: [
    ['Triage', ['Excel SUM silently skips amounts stored as text', 'Year-end checklist for small businesses']],
    ['Brief & Copy', ['Cash flow vs. profit in 60 seconds', 'December course launch email']],
    ['In Production', ['Excel shortcuts for accountants']],
    ['Review', ['Account reconciliation worksheet']],
    ['Scheduled', ['VAT deadlines reel']],
  ],
  // The card the prototype opens (`#/card`: k4, "December course launch email").
  open: 'December course launch email',
};

// gtmworks is English and dark only (ADR 0070), so both sides are drawn in English and dark.
export const defaultBuiltUrl = 'http://127.0.0.1:3000';
// The seeded Owner of every company.
export const defaultSignIn = 'omar@example.com';

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.exitCode = 2;
  }
}

const valued = { '--screen': 'screen', '--size': 'size', '--built-url': 'builtUrl', '--sign-in': 'signIn', '--out': 'out', '--allow': 'allow' };

export function parseArgs(argv) {
  const raw = {};
  const flags = { referenceOnly: false, fixture: false };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--reference-only') { flags.referenceOnly = true; continue; }
    if (flag === '--fixture') { flags.fixture = true; continue; }
    if (!(flag in valued)) throw new UsageError(`Unknown option ${flag}.`);
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`${flag} needs a value.`);
    raw[valued[flag]] = value;
  }
  const chosen = raw.screen ? raw.screen.split(',').filter(Boolean) : Object.keys(screens);
  for (const name of chosen) if (!Object.hasOwn(screens, name)) throw new UsageError(`Unknown screen "${name}". Valid screens: ${Object.keys(screens).join(', ')}.`);
  if (raw.size !== undefined && !Object.hasOwn(sizes, raw.size)) throw new UsageError(`Unknown size "${raw.size}". Valid sizes: ${Object.keys(sizes).join(', ')}.`);
  return {
    screens: chosen,
    sizes: raw.size ? [raw.size] : Object.keys(sizes),
    builtUrl: (raw.builtUrl ?? defaultBuiltUrl).replace(/\/+$/, ''),
    signIn: raw.signIn ?? defaultSignIn,
    out: raw.out ?? 'test-results/design-compare',
    allow: raw.allow ?? 'design/compare-allow.json',
    ...flags,
  };
}

/** The files a screen at a size writes in the output folder. */
export function outputPaths(/** @type {string} */ out, /** @type {string} */ screen, /** @type {string} */ size) {
  const stem = join(out, `${screen}-${size}`);
  return { sideBySide: `${stem}.png`, reference: `${stem}-reference.png`, built: `${stem}-built.png` };
}

/**
 * Runs in the page (Playwright's evaluate): each landmark's box, whether something else covers its middle, and each
 * named element's style, colours as the rgba drawn (a background as the one painted behind it). Elements drawn outside the window (a closed drawer) do not count.
 * @param {{ landmarks: {name:string,selector:string}[], styled: {name:string,selector:string,props:string[]}[] }} asked
 */
export function measureInPage({ landmarks, styled }) {
  const width = window.innerWidth, height = window.innerHeight;
  /** @type {{doc: Document, dx: number, dy: number}[]} */
  const documents = [{ doc: document, dx: 0, dy: 0 }];
  for (const frame of document.querySelectorAll('iframe')) {
    try { const doc = frame.contentDocument; if (doc) { const box = frame.getBoundingClientRect(); documents.push({ doc, dx: box.x, dy: box.y }); } } catch { /* another origin */ }
  }
  const drawn = (/** @type {Element} */ element, dx, dy) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    if (!box.width || !box.height || style.visibility === 'hidden' || style.display === 'none') return null;
    const x = box.x + dx, y = box.y + dy;
    if (x >= width || y >= height || x + box.width <= 0 || y + box.height <= 0) return null;
    return { x: Math.round(x), y: Math.round(y), width: Math.round(box.width), height: Math.round(box.height) };
  };
  const find = (/** @type {string} */ selector) => {
    for (const one of selector.split(',').map(part => part.trim())) {
      for (const { doc, dx, dy } of documents) {
        let all = [];
        try { all = [...doc.querySelectorAll(one)]; } catch { continue; }
        for (const element of all) { const box = drawn(element, dx, dy); if (box) return { element, box, doc, dx, dy }; }
      }
    }
    return null;
  };
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (/** @type {string} */ colour) => {
    if (!canvas) return colour;
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = '#000'; canvas.fillStyle = colour;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    return `rgba(${r}, ${g}, ${b}, ${Math.round(a / 255 * 100) / 100})`;
  };
  const value = (/** @type {string} */ prop, /** @type {string} */ raw) => prop.endsWith('color') ? rgba(raw)
    : prop === 'font-family' ? raw.split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase() : raw;
  return {
    landmarks: Object.fromEntries(landmarks.map(({ name, selector }) => {
      const found = find(selector);
      if (!found) return [name, null];
      const { element, box, doc, dx, dy } = found;
      const top = doc.elementFromPoint(box.x - dx + box.width / 2, box.y - dy + Math.min(box.height / 2, 20));
      return [name, { ...box, covered: !!top && !element.contains(top) && !top.contains(element) }];
    })),
    styles: Object.fromEntries(styled.map(({ name, selector, props }) => {
      const found = find(selector);
      if (!found) return [name, null];
      const style = getComputedStyle(found.element);
      // A background is the one drawn behind the element: a see-through element shows its nearest painted ancestor's.
      const painted = () => {
        for (let element = found.element; element; element = element.parentElement) {
          const colour = rgba(getComputedStyle(element).backgroundColor);
          if (!colour.endsWith(', 0)')) return colour;
        }
        return 'rgba(0, 0, 0, 0)';
      };
      return [name, Object.fromEntries(props.map(prop => [prop, prop === 'background-color' ? painted() : value(prop, style.getPropertyValue(prop))]))];
    })),
  };
}

/** What a side is asked to measure for a screen at a size. */
export function askedFor(/** @type {string} */ screen, /** @type {string} */ size, /** @type {'reference'|'built'} */ side) {
  const marks = [...landmarks[size], ...(screens[screen].extra ?? [])];
  return {
    landmarks: marks.map(mark => ({ name: mark.name, selector: mark[side] })),
    styled: styled[size].map(one => ({ name: one.name, selector: one[side], props: one.props })),
  };
}

const parseRgba = (/** @type {string} */ text) => (/rgba?\(([^)]+)\)/.exec(text)?.[1] ?? '').split(',').map(Number);

/** Whether two values of a property match within the tolerance. */
export function sameValue(/** @type {string} */ prop, /** @type {string} */ reference, /** @type {string} */ built) {
  if (prop.endsWith('color')) {
    const [a, b] = [parseRgba(reference), parseRgba(built)];
    if (a.length !== 4 || b.length !== 4) return reference === built;
    return a.slice(0, 3).every((channel, i) => Math.abs(channel - b[i]) <= tolerance.channel) && Math.abs(a[3] - b[3]) <= tolerance.alpha;
  }
  if (prop === 'font-size') return Math.abs(parseFloat(reference) - parseFloat(built)) <= tolerance.fontSize;
  return reference === built;
}

/**
 * The verdict of one screen at one size: one line per measure, each `ok` or not, with what the reference has and what
 * was built. A landmark the reference draws must be drawn at its place and size, within `tolerance.px` on each edge,
 * and not under something else; one the reference does not draw must not be drawn either. A named element must have
 * the reference's colours and type.
 * @typedef {{ measure: string, reference: string, built: string, ok: boolean }} Line
 * @returns {Line[]}
 */
export function judge(reference, built) {
  /** @type {Line[]} */
  const lines = [];
  // The built page's steps (a task opened, the dock opened) must reach the screen's state before anything is judged.
  if (built.stepError) lines.push({ measure: 'the screen\'s state opened', reference: 'opened', built: built.stepError, ok: false });
  const place = box => box ? `${box.x},${box.y} ${box.width}×${box.height}${box.covered ? ', covered' : ''}` : 'not drawn';
  for (const [name, want] of Object.entries(reference.landmarks)) {
    const got = built.landmarks[name] ?? null;
    if (!want && !got) continue;
    const ok = !!want && !!got && !got.covered && ['x', 'y', 'width', 'height'].every(edge => Math.abs(want[edge] - got[edge]) <= tolerance.px);
    lines.push({ measure: `${name}: place and size`, reference: place(want), built: place(got), ok });
  }
  for (const [name, want] of Object.entries(reference.styles)) {
    if (!want) continue;
    const got = built.styles[name] ?? null;
    for (const [prop, value] of Object.entries(want)) {
      const has = got?.[prop];
      lines.push({ measure: `${name}: ${prop}`, reference: value, built: has ?? 'not drawn', ok: has !== undefined && sameValue(prop, value, has) });
    }
  }
  return lines;
}

/**
 * The allow file (design/compare-allow.json): each entry a difference that stays, with why. `decision` names the
 * gtmworks decision that makes it different on purpose (0201, 0206, or the prototype README's "Where this copy is not
 * the rule"); `ticket` names the open issue that brings it back to the prototype, and leaves the file with that fix.
 * An entry matches a screen, optionally one size and one measure (a measure's start: `rail` matches every measure of the rail).
 * @typedef {{ screen: string, size?: string, measure?: string, decision?: string, ticket?: number, why: string }} Allowed
 */
export function allowProblems(/** @type {unknown} */ entries) {
  if (!Array.isArray(entries)) return ['the allow file is not a list'];
  return entries.flatMap((entry, at) => {
    const problems = [];
    const where = `entry ${at + 1}`;
    if (!entry || typeof entry !== 'object') return [`${where} is not an object`];
    if (!Object.hasOwn(screens, entry.screen)) problems.push(`${where}: unknown screen "${entry.screen}"`);
    if (entry.size !== undefined && !Object.hasOwn(sizes, entry.size)) problems.push(`${where}: unknown size "${entry.size}"`);
    const decision = typeof entry.decision === 'string' && /^\d{4}$/.test(entry.decision);
    const ticket = Number.isInteger(entry.ticket) && entry.ticket > 0;
    if (decision === ticket) problems.push(`${where}: names exactly one of a decision ("0201") or a ticket (a number)`);
    if (typeof entry.why !== 'string' || entry.why.trim().length < 10) problems.push(`${where}: says why`);
    for (const key of Object.keys(entry)) if (!['screen', 'size', 'measure', 'decision', 'ticket', 'why'].includes(key)) problems.push(`${where}: unknown key "${key}"`);
    return problems;
  });
}

/** The entry that allows a failing line, or null. */
export const allowedBy = (/** @type {Allowed[]} */ allow, /** @type {string} */ screen, /** @type {string} */ size, /** @type {string} */ measure) =>
  allow.find(entry => entry.screen === screen && (!entry.size || entry.size === size) && (!entry.measure || measure === entry.measure || measure.startsWith(`${entry.measure}:`))) ?? null;

/**
 * The run's verdict over every screen and size measured: what fails (not allowed), what is allowed and by what, and
 * the entries of a ticket that now match nothing (the screen was fixed: its line leaves the file with that fix).
 * @param {{ screen: string, size: string, lines: Line[] }[]} results @param {Allowed[]} allow
 */
export function verdict(results, allow) {
  const failing = [], allowed = [];
  const used = new Set();
  for (const { screen, size, lines } of results) for (const line of lines) {
    if (line.ok) continue;
    const entry = allowedBy(allow, screen, size, line.measure);
    if (entry) { used.add(entry); allowed.push({ screen, size, ...line, by: entry }); } else failing.push({ screen, size, ...line });
  }
  const measured = new Set(results.map(({ screen, size }) => `${screen} ${size}`));
  const fixed = allow.filter(entry => entry.ticket && !used.has(entry) && (entry.size ? measured.has(`${entry.screen} ${entry.size}`) : Object.keys(sizes).every(size => measured.has(`${entry.screen} ${size}`))));
  return { failing, allowed, fixed, passes: failing.length === 0 && fixed.length === 0 };
}

const cell = (/** @type {string} */ text) => String(text).replaceAll('|', '\\|');
/** The job summary: a table per screen and size, and its side-by-side image's name (the run's `design-compare` artifact). */
export function summary(/** @type {{ screen: string, size: string, lines: Line[] }[]} */ results, /** @type {ReturnType<typeof verdict>} */ judged, artifact = '') {
  const out = [`## Design compare against \`design-reference-layout/\``, ''];
  const failed = new Set(judged.failing.map(line => `${line.screen} ${line.size}`));
  out.push(judged.passes ? 'Every screen measured matches the prototype, or differs only where the allow file says why.' : `**${judged.failing.length} measure${judged.failing.length === 1 ? '' : 's'} differ from the prototype** with no line in \`design/compare-allow.json\`.`);
  for (const entry of judged.fixed) out.push(`- The allow file's line for ${entry.screen}${entry.size ? ` (${entry.size})` : ''}${entry.measure ? `, ${entry.measure}` : ''} (#${entry.ticket}) now matches nothing: the screen matches; remove the line with the fix.`);
  out.push('', `Side-by-side images: ${artifact || 'the `design-compare` artifact of this run'}, one \`<screen>-<size>.png\` each.`, '');
  for (const { screen, size, lines } of results) {
    const allowedHere = judged.allowed.filter(line => line.screen === screen && line.size === size);
    const state = failed.has(`${screen} ${size}`) ? 'differs' : allowedHere.length ? 'matches, with allowed differences' : 'matches';
    out.push(`### ${screens[screen].name}, ${size} (${sizes[size].width} × ${sizes[size].height}): ${state}`, '', '| Measure | Prototype | Built | |', '| --- | --- | --- | --- |');
    for (const line of lines) {
      const by = allowedHere.find(one => one.measure === line.measure)?.by;
      const mark = line.ok ? 'same' : by ? `allowed: ${by.decision ? `decision ${by.decision}` : `#${by.ticket}`}` : '**differs**';
      out.push(`| ${cell(line.measure)} | ${cell(line.reference)} | ${cell(line.built)} | ${mark} |`);
    }
    out.push('', `Image: \`${screen}-${size}.png\``, '');
  }
  return out.join('\n');
}

/** Maps a request path to a file inside root, or null when it is malformed or would leave root. */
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

/** Serves root on 127.0.0.1 at a free port. Resolves with the listening server. */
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

/**
 * What differs between a reference folder and its SHA256SUMS: a listed file changed or missing, a file the list does not
 * name, a malformed line. Empty when the folder is the approved copy. The comparison tool checks the folder before it
 * draws a screen from it (#285, #271). @param {string} root @param {string} page the page the list must name @returns {string[]}
 */
export function referenceProblems(root, page = referencePage) {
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
  if (!listed.has(page)) problems.push(`SHA256SUMS does not list ${page}`);
  const files = (directory, prefix = '') => readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? files(join(directory, entry.name), path) : [path];
  });
  for (const path of files(root)) if (path !== 'SHA256SUMS' && !listed.has(path)) problems.push(`not in SHA256SUMS: ${path}`);
  return problems;
}
