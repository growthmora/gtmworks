import { pageAreas } from '../addons/plan-board/areas.mjs';
import { modulesRun } from '../addons/plan-board/assets.mjs';

// The Plan board's page in node (#3082): the Add-on's own HTML for a page (pages.mjs, account-pages.mjs) read into a small
// DOM of its own, and the page's modules imported in the order the page reads them, with the Add-on's API answered by the
// test. A test of a read's owner asks for two reads and lands their answers in the order it chooses, so the order rule
// (ADR 0064, read-order.js) is held where each owner draws, not in a browser spec. The DOM is enough for what the page's
// modules do as they are read and draw: elements, attributes, `data-` names, classes, children, events, and the simple
// selectors the page uses (a tag, an id, a class, an attribute, each of the last compound alone). No area is started
// (start.js): a test calls the owner it tests. One page per node process: a test file is one page.

const noop = () => {};
/** An element of the page, or its text. */
class Node {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase(); this.localName = tag; this.nodeName = this.tagName;
    this.children = []; this.childNodes = this.children; this.parentNode = null; this.attributes = new Map();
    this.dataset = {}; this.style = { setProperty: noop, removeProperty: noop, getPropertyValue: () => '' };
    this.listeners = new Map(); this.textContent = ''; this.value = ''; this.hidden = false; this.inert = false;
    this.classList = { set: new Set(), add: (...names) => names.forEach(n => this.classList.set.add(n)), remove: (...names) => names.forEach(n => this.classList.set.delete(n)), toggle: (n, on) => { const want = on ?? !this.classList.set.has(n); if (want) this.classList.set.add(n); else this.classList.set.delete(n); return want; }, contains: n => this.classList.set.has(n) };
    this.scrollTop = 0; this.scrollLeft = 0; this.offsetWidth = 0; this.offsetHeight = 0; this.clientWidth = 0; this.clientHeight = 0; this.scrollWidth = 0; this.scrollHeight = 0;
    // A select's value is its chosen option's, as in a browser: options put in anew forget the choice made among those before.
    if (tag === 'select') Object.defineProperty(this, 'value', { configurable: true,
      get: () => (this.options.find(one => one === this.chosen) ?? this.options.findLast(one => one.hasAttribute('selected')) ?? this.options[0])?.value ?? '',
      set: value => { this.chosen = this.options.find(one => one.value === String(value)) ?? null; } });
  }
  get isConnected() { let at = this.parentNode ?? this; while (at.parentNode) at = at.parentNode; return at === globalThis.document?.documentElement || at === globalThis.document; }
  /** A form's controls by their name. */
  get elements() { return Object.fromEntries(this.querySelectorAll('[name]').map(node => [node.getAttribute('name'), node])); }
  requestSubmit() { this.dispatchEvent(new Event('submit')); }
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this.children[0] ?? null; }
  get lastElementChild() { return this.children.at(-1) ?? null; }
  get firstChild() { return this.children[0] ?? null; }
  get lastChild() { return this.children.at(-1) ?? null; }
  get parentElement() { return this.parentNode; }
  get nextElementSibling() { const p = this.parentNode; return p ? p.children[p.children.indexOf(this) + 1] ?? null : null; }
  get previousElementSibling() { const p = this.parentNode; return p ? p.children[p.children.indexOf(this) - 1] ?? null : null; }
  get id() { return this.getAttribute('id') ?? ''; }
  set id(value) { this.setAttribute('id', value); }
  get className() { return [...this.classList.set].join(' '); }
  set className(value) { this.classList.set = new Set(String(value).split(/\s+/).filter(Boolean)); }
  setAttribute(name, value) {
    value = String(value); this.attributes.set(name, value);
    if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
    if (name === 'class') this.className = value;
    if (name === 'hidden') this.hidden = true;
    if (name === 'value') this.value = value;
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); if (name === 'hidden') this.hidden = false; }
  toggleAttribute(name, on) { const want = on ?? !this.attributes.has(name); if (want) this.setAttribute(name, ''); else this.removeAttribute(name); return want; }
  #adopt(child) { if (typeof child !== 'object' || child === null) { const text = new Node('#text'); text.textContent = String(child); child = text; } child.parentNode?.removeChild?.(child); child.parentNode = this; return child; }
  append(...nodes) { for (const node of nodes) this.children.push(this.#adopt(node)); }
  appendChild(node) { this.append(node); return node; }
  prepend(...nodes) { this.children.unshift(...nodes.map(node => this.#adopt(node))); }
  insertBefore(node, before) { const at = before ? this.children.indexOf(before) : -1; const made = this.#adopt(node); if (at < 0) this.children.push(made); else this.children.splice(at, 0, made); return node; }
  removeChild(node) { const at = this.children.indexOf(node); if (at >= 0) this.children.splice(at, 1); node.parentNode = null; return node; }
  replaceChildren(...nodes) { for (const child of this.children) child.parentNode = null; this.children.length = 0; this.append(...nodes); }
  replaceWith(...nodes) { const p = this.parentNode; if (!p) return; const at = p.children.indexOf(this); p.children.splice(at, 1, ...nodes.map(node => { if (typeof node === 'string') { const t = new Node('#text'); t.textContent = node; node = t; } node.parentNode = p; return node; })); this.parentNode = null; }
  before(...nodes) { const p = this.parentNode; if (!p) return; const at = p.children.indexOf(this); p.children.splice(at, 0, ...nodes.map(node => { node.parentNode = p; return node; })); }
  after(...nodes) { const p = this.parentNode; if (!p) return; const at = p.children.indexOf(this); p.children.splice(at + 1, 0, ...nodes.map(node => { node.parentNode = p; return node; })); }
  remove() { this.parentNode?.removeChild(this); }
  contains(node) { for (let at = node; at; at = at.parentNode) if (at === this) return true; return false; }
  *walk() { for (const child of this.children) { yield child; yield* child.walk(); } }
  matches(selector) { return selector.split(',').some(one => matchOne(this, one.trim())); }
  closest(selector) { if (this.matches(selector)) return this; return this.parentNode?.closest?.(selector) ?? null; }
  querySelectorAll(selector) { return [...this.walk()].filter(node => node.matches?.(selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  getElementsByTagName(tag) { return this.querySelectorAll(tag); }
  addEventListener(type, listener) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(listener); }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  dispatchEvent(event) { if (!event.target) Object.defineProperty(event, 'target', { value: this, configurable: true }); for (const listener of this.listeners.get(event.type) ?? []) (listener.handleEvent ?? listener).call(this, event); return true; }
  focus() { globalThis.document.activeElement = this; }
  blur() { if (globalThis.document.activeElement === this) globalThis.document.activeElement = globalThis.document.body; }
  click() { this.dispatchEvent(new Event('click')); }
  select() {} setSelectionRange(from, to) { this.selectionStart = from; this.selectionEnd = to; } scrollIntoView() {} scrollTo() {} scrollBy() {} showModal() {} close() {} showPopover() {} hidePopover() {}
  animate() { return { finished: Promise.resolve(), cancel: noop, onfinish: null }; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 }; }
  getClientRects() { return []; }
  setPointerCapture() {} releasePointerCapture() {} hasPointerCapture() { return false; }
  cloneNode() { return new Node(this.localName); }
  get innerHTML() { return ''; } set innerHTML(_) { this.replaceChildren(); }
  get selectedOptions() { return []; }
  get options() { return this.querySelectorAll('option'); }
}
function matchOne(node, selector) {
  if (node.localName === '#text') return false;
  // Only the last compound of a selector is matched (enough for the page's lookups by id, data-, class and tag).
  const last = selector.split(/\s+|>/).filter(Boolean).at(-1) ?? '';
  const parts = last.match(/(^[a-z][a-z0-9-]*)|(#[\w-]+)|(\.[\w-]+)|(\[[^\]]+\])|(:[\w-]+(\([^)]*\))?)/gi) ?? [];
  if (!parts.length) return false;
  return parts.every(part => {
    if (part.startsWith('#')) return node.id === part.slice(1);
    if (part.startsWith('.')) return node.classList.contains(part.slice(1));
    if (part.startsWith(':')) return false;
    if (part.startsWith('[')) {
      const [, name, value] = part.match(/^\[([\w-]+)(?:[~^$*|]?=["']?([^"'\]]*)["']?)?\]$/) ?? [];
      if (!name) return false;
      return value === undefined ? node.hasAttribute(name) : node.getAttribute(name) === value;
    }
    return node.localName === part.toLowerCase();
  });
}

const voids = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };
const decode = text => text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, name) => name[0] === '#' ? String.fromCodePoint(name[1] === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))) : entities[name] ?? all);
/** The page's own HTML read into nodes under `into`: tags, attributes, text, and a script's or style's text kept as it is. */
export function parseInto(into, html) {
  const stack = [into];
  const tag = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/gi;
  let at = 0, match;
  while ((match = tag.exec(html))) {
    const text = html.slice(at, match.index);
    if (text.trim()) { const node = new Node('#text'); node.textContent = decode(text); stack.at(-1).append(node); }
    at = tag.lastIndex;
    if (match[1]) { const name = match[1].toLowerCase(); const open = stack.findLastIndex(node => node.localName === name); if (open > 0) stack.length = open; continue; }
    if (!match[2]) continue;
    const name = match[2].toLowerCase();
    const node = new Node(name);
    for (const [, key, , double, single, bare] of match[3].matchAll(/([^\s"'>/=]+)(\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) node.setAttribute(key, decode(double ?? single ?? bare ?? ''));
    stack.at(-1).append(node);
    if (name === 'script' || name === 'style' || name === 'textarea') {
      const end = html.toLowerCase().indexOf(`</${name}`, at);
      node.textContent = html.slice(at, end < 0 ? undefined : end);
      if (name === 'textarea') node.value = decode(node.textContent);
      at = end < 0 ? html.length : html.indexOf('>', end) + 1; tag.lastIndex = at;
      continue;
    }
    if (!voids.has(name) && !match[4]) stack.push(node);
  }
}

const root = new URL('../addons/plan-board/', import.meta.url);
// The test's own clock: the page's timers (a socket's silence, a poll) never keep node running once the test is done.
const ownTimer = globalThis.setTimeout, ownClear = globalThis.clearTimeout, ownInterval = globalThis.setInterval;
/**
 * One page of the Plan board in node: its HTML read into the fake DOM, the Markdown reader the page loads first, then each
 * module the page names, a board page's areas in the order they start (areas.mjs) in place of start.js, which starts none.
 * Returns the API the page asks: every request it sent, each answered by the test in the order it chooses.
 * @param {string} html a page as pages.mjs or account-pages.mjs draws it
 * @param {{address?:string,clock?:boolean}} [options] `address`: the page's own, under the Add-on's (its query, a search's
 * words); `clock`: the page's timers are the test's, moved on with `advance`, so a limit it waits out is met at once
 */
export async function pageInNode(html, { address = '', clock = false } = {}) {
  const document = new Node('#document');
  parseInto(document, html);
  const documentElement = document.querySelector('html');
  const body = documentElement.querySelector('body');
  documentElement.lang = documentElement.getAttribute('lang') ?? 'en';
  documentElement.dir = documentElement.getAttribute('dir') ?? 'ltr';
  Object.assign(document, {
    documentElement, body, activeElement: body, baseURI: 'http://plan.test/c/rs/plan/addon/', visibilityState: 'visible', hidden: false,
    createElement: tag => new Node(tag), createElementNS: (_, tag) => new Node(tag),
    createTextNode: text => { const node = new Node('#text'); node.textContent = text; return node; },
    createDocumentFragment: () => new Node('#fragment'),
    getElementById: id => documentElement.querySelector(`#${id}`),
    querySelector: selector => documentElement.querySelector(selector), querySelectorAll: selector => documentElement.querySelectorAll(selector),
    getSelection: () => ({ removeAllRanges: noop, addRange: noop, rangeCount: 0 }), execCommand: () => false,
  });
  const window = new Node('window');
  const sockets = [];
  const storage = () => { const kept = new Map(); return { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: key => kept.delete(key) }; };
  Object.assign(globalThis, {
    document, window: globalThis, Node, Element: Node, HTMLElement: Node, Text: Node, SVGElement: Node, Event: globalThis.Event,
    location: new URL(address, document.baseURI), history: { pushState: noop, replaceState: noop, state: null, back: noop },
    addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
    matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop, addListener: noop }),
    requestAnimationFrame: callback => setTimeout(callback, 0), cancelAnimationFrame: id => clearTimeout(id),
    getComputedStyle: () => ({ getPropertyValue: () => '', direction: documentElement.dir }),
    innerWidth: 1280, innerHeight: 800, scrollX: 0, scrollY: 0, devicePixelRatio: 1,
    CSS: { escape: value => String(value) },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    localStorage: storage(), sessionStorage: storage(),
    WebSocket: class extends Node { constructor(url) { super('socket'); this.url = String(url); sockets.push(this); } close() {} send() {} },
  });
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} }, language: documentElement.lang, languages: [documentElement.lang], userAgent: 'node', maxTouchPoints: 0, serviceWorker: undefined }, configurable: true });
  // The page's clock: a timer it sets runs for real, unless the test runs them (`advance`), so a page's long wait (a
  // write's time limit, #3166) is moved past without waiting it out.
  const timers = [];
  let now = 0;
  globalThis.setTimeout = clock
    ? (run, ms = 0) => { const timer = { run, at: now + ms }; timers.push(timer); return timer; }
    : (...asked) => { const timer = ownTimer(...asked); timer.unref?.(); return timer; };
  globalThis.clearTimeout = timer => { const at = timers.indexOf(timer); if (at < 0) ownClear(timer); else timers.splice(at, 1); };
  // An interval a started area sets (filter.js's due-date tick) runs for real and keeps no test's process alive (#3492).
  globalThis.setInterval = (...asked) => { const timer = ownInterval(...asked); timer.unref?.(); return timer; };
  /** The page's clock moved on `ms`: every timer it set by then runs, and those they set meanwhile, in their order. */
  const advance = ms => {
    now += ms;
    for (;;) {
      const next = timers.filter(timer => timer.at <= now).sort((one, other) => one.at - other.at)[0];
      if (!next) return;
      timers.splice(timers.indexOf(next), 1);
      next.run();
    }
  };
  const sent = [];
  globalThis.fetch = (url, init = {}) => new Promise((resolve, reject) => {
    const path = String(url).replace(/^.*?\/api\//, '');
    const request = { method: init.method ?? 'GET', path, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body, answered: false,
      answer(read, status = 200) { this.answered = true; resolve({ ok: status < 400, status, json: async () => read }); },
      fail(status = 500) { this.answered = true; resolve({ ok: false, status, json: async () => ({ error: String(status) }) }); },
      /** An answer whose headers came and whose body is still on its way: the page's abort cuts the body, as fetch does. */
      answerHeaders(status = 200) {
        this.answered = true;
        resolve({ ok: status < 400, status, json: () => new Promise((_, reject) => {
          const cut = () => reject(init.signal?.reason ?? new TypeError('The operation was aborted.'));
          if (init.signal?.aborted) cut(); else init.signal?.addEventListener('abort', cut, { once: true });
        }) });
      },
      /**
       * An answer whose headers came and whose body the network cut short (#3613): reading it fails, as fetch's does. Its
       * headers are those given (a 201's `X-Plan-Board-Made`, #3618).
       */
      answerCut(status = 201, headers = {}) { this.answered = true; resolve({ ok: status < 400, status, headers: new Headers(headers), json: async () => { throw new TypeError('network error'); } }); },
      /** An answer whose body came whole and is empty, or no JSON: reading it fails as JSON.parse does. */
      answerEmpty(status = 200) { this.answered = true; resolve({ ok: status < 400, status, json: async () => { throw new SyntaxError('Unexpected end of JSON input'); } }); },
      drop() { this.answered = true; reject(new TypeError('Failed to fetch')); } };
    // The page let the request go at a time limit (`api`): the browser's fetch rejects, and its request is no longer open.
    init.signal?.addEventListener('abort', () => request.drop());
    sent.push(request);
  });
  // The Markdown reader is a plain script the page loads before its modules (pages.mjs).
  await import(new URL('public/markdown.js', root).href);
  // The page's one script (#3452) runs its modules in order; here each module under page/ is imported as it was written.
  // A page that names no built script runs none in the browser, so none is run here either: the test fails.
  const kind = /<script type="module" src="[^"]*?\/built\/([a-z-]+)\.js"/.exec(html)?.[1];
  if (!kind) throw new Error('the page names no built script (built/<kind>.js), so the browser would run none of its modules');
  const [script, visitor] = [kind.replace(/-visitor$/, ''), kind.endsWith('-visitor')];
  const named = modulesRun(script === 'page' ? '' : script, visitor).filter(path => path.startsWith('/page/')).map(path => path.slice(6, -3));
  for (const name of named.flatMap(name => name === 'start' ? pageAreas().map(area => area.name) : [name])) await import(new URL(`public/page/${name}.js`, root).href);
  return {
    document,
    /** The page's module by its name, as the page imported it. @param {string} name */
    module: name => import(new URL(`public/page/${name}.js`, root).href),
    /** The page's clock moved on `ms`, when the test runs its timers (`clock`). @param {number} ms */
    advance,
    /** Every request not yet answered whose method and path match. */
    open: (method, path) => sent.filter(one => !one.answered && one.method === method && (path instanceof RegExp ? path.test(one.path) : one.path === path)),
    sent,
    /** Every socket the page opened, in order, by its `url`: the test says what comes on one by dispatching its event. */
    sockets,
  };
}
/** Until the answers given are read and drawn: every promise the page chained on them, and the timers it set at once. */
export const drawn = () => new Promise(resolve => ownTimer(resolve, 5));
/** What an element holds as text, its children's with it. */
export const textOf = node => node.localName === '#text' ? node.textContent : node.textContent + node.children.map(textOf).join('');
