'use client';
import messages from '@/lib/messages/areas/screen-notes.en.json';
import { recentClientErrors } from '@/lib/client-errors';
import { topModal } from '@/lib/top-modal';

// Screen notes' browser layer (#4104, spec #4103, ADR 0077): one module owned by the Shell, loaded when the mode opens.
// It listens in the page and in every same-origin frame of gtmworks (the Plan board, Lead's dock), so a pick and the
// shortcut work there too; an Agent's sandboxed page is picked as one element. The layer lives inside the topmost open
// modal window because a modal <dialog> makes everything outside it inert, and returns to the page when it closes. On a
// phone it joins the shell's one overlay owner (app/frame.tsx, ADR 0075) through `gw:screen-notes-overlay`.

export type ScreenNotesConfig = { slug: string; company: string; person: string; admin: boolean; agent: string | null; version: string };
type Note = {
 id: string; company: string; person: { id: string; name: string | null }; session: string; words: string;
 picked: { kind: string; name: string; role: string | null; markup: string | null; box: { left: number; top: number; width: number; height: number } | null };
 pagePath: string; viewport: unknown; version: string; errors: string[]; picture: string | null; hasPicture: boolean;
 pictureFailed: boolean; pictureDeletedAt: string | null; voiceError: string | null; state: string; link: string | null;
 question: string | null; answer: string | null; reason: string | null; approvedBy: string | null; madeAt: string; sentAt: string | null;
 approvedAt: string | null; readyAt: string | null; liveAt: string | null; sentBackAt: string | null; sentBackCount: number; closedAt: string | null;
};
type Rect = { left: number; top: number; width: number; height: number };
type Picked = { kind: 'element' | 'area' | 'page'; name: string; role: string | null; markup: string | null; box: Rect | null; element: Element | null; view: View | null };
type Draft = {
 kind: Picked['kind']; name: string; role: string | null; markup: string | null; rect: Rect | null; element: Element | null; view: View | null;
 path: string; text: string; capture: { dataUrl?: string; failed?: boolean } | null; capturePromise: Promise<{ dataUrl?: string; failed?: boolean }> | null;
 recording: boolean; transcribing: boolean; saveAfterRecord: boolean; error: string; voiceError: string | null;
 media: MediaRecorder | null; stream: MediaStream | null; chunks: Blob[]; started: number; clock: ReturnType<typeof setInterval> | null;
 unavailable: boolean; micChecked: boolean; saving: boolean; starting: boolean;
};
type Drag = { x: number; y: number; moved: boolean; rect: Rect | null };
type View = { win: Window; frame: HTMLIFrameElement | null; parent: View | null; observer: MutationObserver | null; doc: Document | null; listening: AbortController | null };

const words: Record<string, string> = messages;
const say = (key: string, ...values: string[]) => (words[key] ?? key).replace(/\{(\d)\}/g, (_, at: string) => values[Number(at)] ?? '');
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string));
// The shell's own icons (components/shell-icon.tsx: x, mic, stop), as markup, since the layer is drawn without React.
const icon = (paths: string) => `<svg class="gw-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const closeIcon = icon('<path d="M6 6l12 12M18 6L6 18"/>');
const micIcon = icon('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/>');
const stopIcon = icon('<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>');
const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent || '');
const uuid = () => typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : '10000000-0000-4000-8000-' + String(Date.now()).padStart(12, '0');
const stateKeys: Record<string, string> = { saved: 'screenNotesStateSaved', waiting: 'screenNotesStateWaiting', sent: 'screenNotesStateSent', building: 'screenNotesStateBuilding', ready: 'screenNotesStateReady', live: 'screenNotesStateLive', needs_answer: 'screenNotesStateNeedsAnswer', idea: 'screenNotesStateIdea', closed: 'screenNotesStateClosed' };
const stateWords = (state: string) => say(stateKeys[state] ?? 'screenNotesStateSaved');
const roleWord = (role: string | null) => role === 'button' ? say('screenNotesRoleButton')
 : role === 'link' ? say('screenNotesRoleLink') : role === 'heading' ? say('screenNotesRoleTitle')
 : role === 'input' || role === 'textarea' || role === 'select' ? say('screenNotesRoleBox')
 : role === 'image' || role === 'svg' || role === 'img' ? say('screenNotesRolePicture')
 : role === 'iframe' || role === 'frame' ? say('screenNotesRoleFrame') : say('screenNotesRolePart');

// What a page shows that no note may carry (#4104): what is typed in a box, a one-time link or a key shown once.
const secretBoxes = 'input[type="password"],input[autocomplete="one-time-code"],input[data-secret],[data-secret],#lnk-link,#pwl-link,.fr-link input';
const secretMask = '••••••••';
const boxLike = (element: Element) => element.matches('textarea,input:not([type="button"],[type="submit"],[type="reset"],[type="checkbox"],[type="radio"])');
/** The secrets in `clone`, a copy of `element`, drawn as dots: the copy itself too, and a key shown in a part around it. */
const maskSecrets = (clone: Element, element: Element | null) => {
 const found = [...clone.querySelectorAll(`${secretBoxes},.ag-setup code`)];
 if (element?.closest('.ag-setup')) found.push(...clone.querySelectorAll('code'), ...(clone.matches('code') ? [clone] : []));
 if (clone.matches(secretBoxes) || element?.matches(secretBoxes)) found.push(clone);
 for (const node of found) {
  if (node.tagName.toLowerCase() === 'input') { node.setAttribute('value', secretMask); try { (node as HTMLInputElement).value = secretMask; } catch { /* clone */ } }
  else node.textContent = secretMask;
 }
};
/** `element` as a note may tell it: no secret, and nothing of what is typed in its boxes. */
const tellable = (element: Element): Element => {
 const copy = element.cloneNode(true) as Element;
 maskSecrets(copy, element);
 for (const one of [copy, ...copy.querySelectorAll('input,textarea')]) if (boxLike(one)) { one.removeAttribute('value'); if (one.tagName.toLowerCase() === 'textarea') one.textContent = ''; }
 return copy;
};

let activeController: { open: () => void; toggle: () => void; pathChanged: () => void; unmount: () => void } | null = null;
let stateReader: (() => { mode: boolean; picking: boolean }) | null = null;
/** Open Screen notes from the Shell's button or the phone's menu. */
export function openScreenNotes() { activeController?.open(); }
/** The mode and picking state, for the button's pressed state. */
export function screenNotesState() { return stateReader?.() ?? { mode: false, picking: false }; }

/** Mount the one Screen notes layer of the Shell. */
export function mountScreenNotes(config: ScreenNotesConfig) {
 activeController?.unmount();
 const listeners = new AbortController();
 const signal = listeners.signal;
 const root = document.createElement('div');
 root.className = 'gw sn-layer';
 root.dataset.screenNotes = '';
 root.setAttribute('aria-hidden', 'false');
 const pins = document.createElement('div'); pins.className = 'sn-pins';
 const shields = document.createElement('div'); shields.className = 'sn-shields';
 const hot = document.createElement('div'); hot.className = 'sn-hot'; hot.hidden = true;
 const bar = document.createElement('div'); bar.className = 'sn-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', say('screenNotesTitle')); bar.hidden = true;
 const box = document.createElement('div'); box.className = 'sn-box'; box.hidden = true;
 const list = document.createElement('section'); list.className = 'sn-list'; list.setAttribute('aria-label', say('screenNotesListTitle')); list.hidden = true;
 const toast = document.createElement('div'); toast.className = 'sn-toast'; toast.setAttribute('role', 'status'); toast.hidden = true;
 const live = document.createElement('div'); live.className = 'sr-only'; live.setAttribute('aria-live', 'polite');
 root.append(pins, shields, hot, bar, box, list, toast, live);
 document.body.append(root);
 const hideBox = () => { asks(); box.hidden = true; box.innerHTML = ''; box.removeAttribute('role'); box.removeAttribute('aria-label'); };
 let toastTimer: ReturnType<typeof setTimeout> | null = null;
 const showToast = (text: string) => {
  toast.textContent = text; toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4000);
 };
 const sessionKey = 'gw-screen-notes-session';
 let sessionId: string | null = sessionStorage.getItem(sessionKey);
 let mode = false, on = false, listOpen = false, draft: Draft | null = null, drag: Drag | null = null;
 let notes: Note[] = [];
 let pickedHot: { element: Element; view: View } | null = null;
 let selectedForKeyboard: { element: Element; view: View } | null = null;
 let swallowClick = false;
 let listReading = false, listFailed = false;
 // What is being written in the list's boxes, by the box (`edit`, `answer`, `still`) and its note: kept until it is saved or
 // its Cancel is pressed, whatever draws the list again meanwhile. `was` is what the box opened with: words that differ from
 // it are saved nowhere else. `lost` says they were sent as they are and no answer came: the note may hold them.
 const written = new Map<string, { words: string; was: string; lost?: boolean }>();
 // The boxes whose words are on their way: read only until the answer, so nothing typed meanwhile is lost with them.
 const onTheWay = new Set<string>();
 // The edit a press on Send opened the list at: its box says why Send waits, and takes the focus once the list draws it.
 let holding: string | null = null, toFocus: string | null = null;
 const unsavedIn = (key: string) => { const kept = written.get(key); return !!kept && !!kept.words.trim() && kept.words !== kept.was; };
 // `listReads` counts the whole lists that arrived, so a session's own notes asked for before one never take its place.
 let listRead = false, listReads = 0, sending = false;
 let snapLoaded = false;
 const views = new Map<Window, View>();
 const shieldsByFrame = new Map<HTMLIFrameElement, HTMLDivElement>();
 let syncScheduled = false;

 const currentPath = () => {
  const path = location.pathname.split(/[?#]/)[0] || '/';
  const prefix = `/c/${config.slug}`;
  return path === prefix ? '/' : path.startsWith(`${prefix}/`) ? path.slice(prefix.length) : path;
 };
 const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
 const saveSession = () => { if (sessionId) sessionStorage.setItem(sessionKey, sessionId); else sessionStorage.removeItem(sessionKey); };
 const ensureSession = () => { if (!sessionId) { sessionId = uuid(); saveSession(); } return sessionId; };
 const emitState = () => {
  stateReader = () => ({ mode, picking: on });
  window.dispatchEvent(new CustomEvent('gw:screen-notes-state', { detail: { mode, picking: on } }));
 };
 const emitOverlay = (open: boolean) => {
  window.dispatchEvent(new CustomEvent('gw:screen-notes-overlay', { detail: { open } }));
 };
 const api = async <T,>(path: string, method = 'GET', body?: unknown): Promise<T> => {
  const response = await fetch(path, { method, credentials: 'same-origin', cache: 'no-store', headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const answer = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw Object.assign(new Error(answer.error || 'screenNoteFailed'), { status: response.status, reason: answer.error });
  return answer;
 };

 // ---- the layer's host: inside the topmost open modal window, else the page body ----
 const modalHost = (): HTMLElement => topModal() ?? document.body;
 const syncHost = () => {
  const host = modalHost();
  if (root.parentElement !== host) host.appendChild(root);
 };
 const scheduleSync = () => {
  if (syncScheduled) return;
  syncScheduled = true;
  queueMicrotask(() => { syncScheduled = false; if (!mounted) return; syncHost(); collectFrames(); syncShields(); renderChrome(); });
 };

 // ---- same-origin frames, and a shield over each inaccessible frame ----
 const docOf = (view: View): Document | null => {
  if (!view.frame) return document;
  try { return view.frame.contentDocument; } catch { return null; }
 };
 const offsetOf = (view: View): { x: number; y: number } => {
  let x = 0, y = 0, at: View | null = view;
  while (at?.frame) {
   const rect = at.frame.getBoundingClientRect();
   x += rect.left; y += rect.top;
   at = at.parent;
  }
  return { x, y };
 };
 const pointInTop = (view: View, clientX: number, clientY: number) => { const at = offsetOf(view); return { x: clientX + at.x, y: clientY + at.y }; };
 const rectInTop = (view: View, element: Element): Rect => {
  const rect = element.getBoundingClientRect(); const at = offsetOf(view);
  return { left: rect.left + at.x, top: rect.top + at.y, width: rect.width, height: rect.height };
 };

 const shellMenu = (event: Event) => event.target instanceof Element && !!event.target.closest('.mobile-menu');
 const attachView = (view: View) => {
  const win = view.win;
  // A frame's window keeps its name but not its listeners when another page opens in it: they are the page's own, and are
  // taken off and put on again with each page (#4145). This controller alone ends them, when the frame goes and when the layer
  // is taken off too: `AbortSignal.any` came in Firefox 124, after the oldest this app is built for (package.json, #5030).
  view.listening?.abort();
  view.listening = new AbortController();
  const own = view.listening.signal;
  const inView = (event: Event) => event.target instanceof Element && !!event.target.closest('.sn-layer');
  const isShield = (event: Event) => event.target instanceof Element && !!event.target.closest('.sn-shield');
  const block = (event: Event) => {
   // A press beside the open box is kept from the page too, the menu button's among them: it would lose the note being
   // written. So is one beside a phone's list, a sheet over the page (#4399); on a computer the list leaves the page free.
   if (shellMenu(event) && !draft) return false;
   if (!on && !(listOpen && window.innerWidth < 768)) return false;
   if (!view.frame && inView(event) && !isShield(event)) return false;
   event.preventDefault?.();
   event.stopPropagation();
   event.stopImmediatePropagation();
   return true;
  };
  const pointOf = (event: PointerEvent | MouseEvent) => pointInTop(view, event.clientX, event.clientY);
  const elementAt = (event: Event, clientX?: number, clientY?: number): { element: Element; view: View } | null => {
   const target = event.target instanceof Element ? event.target : null;
   if (target?.closest('.sn-shield')) {
    const frame = (target.closest('.sn-shield') as HTMLElement).dataset.frame;
    const found = [...shieldsByFrame.entries()].find(([, shield]) => shield === target.closest('.sn-shield'));
    if (found) return { element: found[0], view: topView };
    if (!frame) return null;
   }
   const doc = docOf(view); if (!doc) return null;
   const x = clientX ?? (event as MouseEvent).clientX, y = clientY ?? (event as MouseEvent).clientY;
   const stack = doc.elementsFromPoint(x, y);
   for (const element of stack) {
    if (element === root || root.contains(element)) continue;
    if (element === doc.documentElement || element === doc.body) continue;
    return { element: partOf(element), view };
   }
   return doc.body && doc.body !== root ? { element: doc.body, view } : null;
  };
  const move = (event: Event) => {
   if (!on || draft || listOpen) return;
   if (shellMenu(event)) { if (pickedHot) { pickedHot = null; renderHot(); } return; }
   if (!view.frame && inView(event) && !isShield(event)) return;
   const pointer = event as PointerEvent;
   if (drag) {
    const at = pointOf(pointer);
    const left = Math.min(drag.x, at.x), top = Math.min(drag.y, at.y);
    const width = Math.abs(at.x - drag.x), height = Math.abs(at.y - drag.y);
    if (Math.hypot(at.x - drag.x, at.y - drag.y) > 8) drag.moved = true;
    drag.rect = { left, top, width, height };
    pickedHot = null; renderHot(); event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
    return;
   }
   const found = elementAt(event);
   pickedHot = found; renderHot();
  };
  const down = (event: Event) => {
   swallowClick = false;
   if (!block(event) || draft || listOpen) return;
   const pointer = event as PointerEvent;
   const at = pointOf(pointer);
   drag = { x: at.x, y: at.y, moved: false, rect: null };
  };
  const up = (event: Event) => {
   if (!block(event) || draft || listOpen) return;
   const pointer = event as PointerEvent;
   const current = drag;
   drag = null;
   if (current?.moved && current.rect) {
    swallowClick = true;
    const rect = current.rect.width < 4 || current.rect.height < 4 ? { ...current.rect, width: Math.max(4, current.rect.width), height: Math.max(4, current.rect.height) } : current.rect;
    openDraft({ kind: 'area', name: say('screenNotesArea'), role: null, markup: null, box: rect, element: null, view: null });
    return;
   }
   const found = elementAt(event, pointer.clientX, pointer.clientY);
   if (found) { swallowClick = true; pickElement(found.element, found.view); }
  };
  const blockOther = (event: Event) => {
   if (event.type === 'click' && swallowClick) {
    swallowClick = false;
    event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
    return;
   }
   block(event);
  };
  const keys = (event: KeyboardEvent) => onKey(event, view);

  win.addEventListener('pointermove', move, { capture: true, signal: own });
  win.addEventListener('pointerdown', down, { capture: true, signal: own });
  win.addEventListener('pointerup', up, { capture: true, signal: own });
  for (const type of ['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'touchstart', 'touchmove', 'touchend', 'dragstart']) {
   win.addEventListener(type, blockOther, { capture: true, passive: false, signal: own });
  }
  win.addEventListener('keydown', keys, { capture: true, signal: own });
  const { frame, doc } = view;
  if (!frame || !doc) return;
  win.addEventListener('pagehide', () => follow(frame, doc), { signal: own });
  if (doc.URL === 'about:blank' && frame.src) follow(frame, doc);
 };
 const letGo = (view: View) => { view.observer?.disconnect(); view.listening?.abort(); };
 const topView: View = { win: window, frame: null, parent: null, observer: null, doc: document, listening: null };
 const addView = (win: Window, frame: HTMLIFrameElement | null, parent: View, doc: Document) => {
  const watch = (viewDoc: Document) => {
   const observer = new MutationObserver(list => {
    const relevant = list.some(mutation => mutation.type === 'attributes' || [...mutation.addedNodes, ...mutation.removedNodes].some(node => {
     if (!(node instanceof Element) || root.contains(node) || node === root) return false;
     return node.matches('dialog,iframe') || Boolean(node.querySelector?.('dialog,iframe'));
    }));
    if (relevant) scheduleSync();
   });
   observer.observe(viewDoc, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'src', 'sandbox'] });
   return observer;
  };
  const existing = views.get(win);
  if (existing) {
   const moved = existing.doc !== doc;
   existing.parent = parent; existing.frame = frame; existing.doc = doc;
   existing.observer?.disconnect();
   existing.observer = watch(doc);
   if (moved) attachView(existing);
   return existing;
  }
  const view: View = { win, frame, parent, observer: null, doc, listening: null };
  views.set(win, view);
  view.observer = watch(doc);
  attachView(view);
  return view;
 };
 const frameLoads = new WeakSet<HTMLIFrameElement>();
 // The page that opens next in a frame is listened to as soon as it is there, and not only once all of it has loaded.
 const follow = (frame: HTMLIFrameElement, was: Document, tries = 100) => {
  if (signal.aborted || !frame.isConnected || !tries) return;
  let now: Document | null = null;
  try { now = frame.contentDocument; } catch { /* another site's page: its load draws the shield */ }
  if (now !== was) scheduleSync(); else window.setTimeout(() => follow(frame, was, tries - 1), 50);
 };
 const collectFrames = (rootDoc: Document = document, parent: View = topView) => {
  let frames: HTMLIFrameElement[] = [];
  try { frames = [...rootDoc.querySelectorAll('iframe')]; } catch { return; }
  for (const frame of frames) {
   let doc: Document | null = null;
   try { doc = frame.contentDocument; } catch { doc = null; }
   if (!frameLoads.has(frame)) {
    frameLoads.add(frame);
    frame.addEventListener('load', () => { scheduleSync(); }, { signal });
   }
   if (doc && doc.documentElement) {
    shieldsByFrame.get(frame)?.remove(); shieldsByFrame.delete(frame);
    const child = addView(frame.contentWindow || window, frame, parent, doc);
    collectFrames(doc, child);
   } else if (doc) {
    // A page that has begun to open and holds nothing yet is no other site's: it is looked at again in a moment.
    window.setTimeout(scheduleSync, 50);
   } else {
    if (!shieldsByFrame.has(frame)) {
     const shield = document.createElement('div'); shield.className = 'sn-shield'; shield.dataset.frame = '1'; shields.append(shield); shieldsByFrame.set(frame, shield);
    }
   }
  }
  for (const [win, view] of [...views]) if (view.frame && !view.frame.isConnected) { letGo(view); views.delete(win); }
 };
 const syncShields = () => {
  const openDialog = topModal();
  for (const [frame, shield] of [...shieldsByFrame]) {
   if (!frame.isConnected) { shield.remove(); shieldsByFrame.delete(frame); continue; }
   if (!on || (openDialog && !openDialog.contains(frame))) { shield.style.display = 'none'; continue; }
   const rect = frame.getBoundingClientRect();
   shield.style.display = 'block';
   shield.style.left = `${rect.left}px`; shield.style.top = `${rect.top}px`; shield.style.width = `${rect.width}px`; shield.style.height = `${rect.height}px`;
  }
 };

 // ---- naming and picking ----
 const roleOf = (element: Element): string | null => {
  const tag = element.tagName.toLowerCase();
  const role = element.getAttribute('role');
  if (role) return role;
  if (tag === 'button') return 'button';
  if (tag === 'a') return 'link';
  if (/^h[1-6]$/.test(tag)) return 'heading';
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return 'input';
  if (tag === 'img') return 'img';
  if (tag === 'svg') return 'svg';
  if (tag === 'iframe') return 'iframe';
  return 'part';
 };
 const nameOf = (element: Element): string => {
  const attr = element.getAttribute('aria-label') || element.getAttribute('alt') || element.getAttribute('title') || element.getAttribute('placeholder') || (boxLike(element) ? '' : (element as HTMLInputElement).value) || '';
  // Copied only where it holds a box or a key: the name is read at each move of the pointer.
  const told = element.closest('.ag-setup') || element.matches('textarea,[data-secret]') || element.querySelector('textarea,[data-secret],.ag-setup') ? tellable(element) : element;
  const text = (told.textContent || '').trim().replace(/\s+/g, ' ');
  return (attr || text || roleWord(roleOf(element))).slice(0, 200);
 };
 const markupOf = (element: Element): string => {
  try { const html = tellable(element).outerHTML; return html.length > 600 ? `${html.slice(0, 600)}…` : html; } catch { return ''; }
 };
 // What a pick on `element` points at. A drawing hidden from a screen reader has no name: the button, link or heading it
 // sits in is picked, and the drawing itself only where there is none.
 const partOf = (element: Element): Element => element.closest('button,a,input,textarea,select,label,iframe,svg:not([aria-hidden="true"]),img,h1,h2,h3,h4,h5,h6,[role="button"],[role="link"],[role="menuitem"]') ?? element.closest('svg') ?? element;
 const pickElement = (element: Element, view: View) => {
  const info = { name: nameOf(element), role: roleOf(element), markup: markupOf(element), box: rectInTop(view, element), element, view };
  pickedHot = null; selectedForKeyboard = null;
  openDraft({ kind: 'element', ...info });
 };
 const pickPage = () => openDraft({ kind: 'page', name: say('screenNotesWholePage'), role: 'page', markup: null, box: { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }, element: document.body, view: null });
 const candidates = (): { element: Element; view: View }[] => {
  const all: { element: Element; view: View }[] = [];
  for (const view of views.values()) {
   const doc = docOf(view); if (!doc || !doc.body) continue;
   const selector = 'button,a,input,textarea,select,[role="button"],[role="link"],[tabindex]:not([tabindex="-1"]),iframe,h1,h2,h3,h4,h5,h6,img,svg';
   for (const element of doc.querySelectorAll(selector)) {
    if (element === root || root.contains(element)) continue;
    const rect = element.getBoundingClientRect();
    // A phone's closed drawer keeps its size and is not seen.
    if (rect.width < 1 || rect.height < 1 || !element.checkVisibility({ visibilityProperty: true })) continue;
    const at = offsetOf(view);
    if (rect.bottom + at.y < 0 || rect.top + at.y > window.innerHeight * 3) continue;
    all.push({ element, view });
   }
  }
  return all;
 };
 const moveSelection = (direction: 1 | -1) => {
  const all = candidates(); if (!all.length) return;
  const at = selectedForKeyboard ? all.findIndex(entry => entry.element === selectedForKeyboard!.element) : -1;
  const next = all[(at + direction + all.length) % all.length];
  selectedForKeyboard = next; pickedHot = next; renderHot();
  live.textContent = `${roleWord(next.element.getAttribute('role') ?? roleOf(next.element))} ${nameOf(next.element)}`;
 };

 // ---- the draft box and picture ----
 const loadSnap = async () => {
  if (snapLoaded) return;
  snapLoaded = true;
  await import('@zumer/snapdom');
 };
 const shrinkCanvas = (canvas: HTMLCanvasElement): string => {
  const max = 1280;
  const scale = Math.min(1, max / Math.max(canvas.width, canvas.height));
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(canvas.width * scale)); out.height = Math.max(1, Math.round(canvas.height * scale));
  const context = out.getContext('2d');
  if (!context) return canvas.toDataURL('image/jpeg', 0.8);
  context.fillStyle = '#121212'; context.fillRect(0, 0, out.width, out.height);
  context.drawImage(canvas, 0, 0, out.width, out.height);
  for (const quality of [0.8, 0.62, 0.45, 0.3]) {
   const url = out.toDataURL('image/jpeg', quality);
   if (url.length * 0.75 < 2 * 1024 * 1024) return url;
  }
  return out.toDataURL('image/jpeg', 0.25);
 };
 // The picked part as its page shows it now. A page that drew the part again since the pick took the picked one away: what
 // stands at the middle of the picked box under the same name is the part then, and nothing is when no such part does (#4484).
 const shownPart = ({ element, view, rect, name }: Draft): Element | null => {
  if (!element || element.isConnected || !view || !rect) return element;
  const at = offsetOf(view);
  const stack = docOf(view)?.elementsFromPoint(rect.left + rect.width / 2 - at.x, rect.top + rect.height / 2 - at.y) ?? [];
  return stack.filter(one => !root.contains(one)).map(partOf).find(one => one.tagName === element.tagName && nameOf(one) === name) ?? null;
 };
 const captureDraft = async (target: Draft): Promise<{ dataUrl?: string; failed?: boolean }> => {
  try {
   await loadSnap();
   // The person went on to another page before the picture was taken: that page is not what the note is about.
   if (currentPath() !== target.path) throw new Error('another page');
   const { snapdom } = await import('@zumer/snapdom');
   const part = shownPart(target);
   const element = part ?? document.body;
   const options: Record<string, unknown> = {
    fast: false, compress: true, format: 'png', exclude: (node: Element) => node.classList?.contains('sn-layer') || node.closest?.('.sn-layer') !== null,
    plugins: [{ name: 'screen-notes-mask', afterClone: (context: { clone?: Element | null }) => { if (context.clone) maskSecrets(context.clone, element); } }],
   };
   let shot;
   try {
    const clip = target.kind === 'page' ? 'viewport' : !part && target.rect ? { x: target.rect.left + window.scrollX, y: target.rect.top + window.scrollY, width: target.rect.width, height: target.rect.height } : null;
    shot = await snapdom(element, { ...options, ...(clip ? { clip } : {}) });
   } catch {
    if (part && target.kind !== 'page') shot = await snapdom(document.body, { ...options, clip: 'viewport' });
    else throw new Error('capture failed');
   }
   const canvas = await shot.toCanvas();
   // SnapDOM draws a part of no size as one pixel, and says nothing.
   if (Math.max(canvas.width, canvas.height) <= Math.ceil(window.devicePixelRatio)) throw new Error('empty picture');
   target.capture = { dataUrl: shrinkCanvas(canvas) };
  } catch { target.capture = { failed: true }; }
  return target.capture;
 };
 const startCapture = (target: Draft) => {
  if (target.capturePromise) return target.capturePromise;
  target.capturePromise = captureDraft(target);
  return target.capturePromise;
 };

 // ---- recording (the Engine's own speech-to-text, as the composer uses it) ----
 const audioUrl = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:${blob.type || 'audio/webm'};base64,${btoa(binary)}`;
 };
 const clearRecording = (target: Draft) => {
  if (target.clock) { clearInterval(target.clock); target.clock = null; }
  if (target.media) target.media.onstop = null;
  if (target.media && target.media.state !== 'inactive') { try { target.media.stop(); } catch { /* already stopped */ } }
  target.media = null;
  for (const track of target.stream?.getTracks?.() ?? []) { try { track.stop(); } catch { /* already stopped */ } }
  target.stream = null;
 };
 const micOff = async (target: Draft) => {
  target.unavailable = true;
  if (target === draft) renderBox();
 };
 // Says why the microphone is off, and never opens it: a recording starts only when the person presses it (#4475).
 const checkMic = async (target: Draft) => {
  if (target.micChecked) return;
  target.micChecked = true;
  if (!config.agent || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { await micOff(target); return; }
  try {
   const response = await fetch(`/api/dictation?${new URLSearchParams({ company: config.company, agent: config.agent })}`, { cache: 'no-store' });
   // Only an answer turns it off. A read that was lost or failed on the server says nothing of the microphone.
   if (!response.ok && response.status < 500) await micOff(target);
  } catch { /* Pressing it says what is wrong, if something still is. */ }
 };
 const stopRecorder = (target: Draft, keep: boolean) => new Promise<void>(resolve => {
  const made = target.media;
  if (!made) { clearRecording(target); target.recording = false; if (keep) target.voiceError = 'no_words'; target.saveAfterRecord = false; void settleSave(target); resolve(); return; }
  const chunks = target.chunks;
  const stopped = () => {
   const blob = new Blob(chunks, { type: chunks[0]?.type || 'audio/webm' });
   clearRecording(target); target.recording = false; target.media = null;
   if (!keep) { target.saveAfterRecord = false; if (target === draft) renderBox(); resolve(); return; }
   if (!chunks.length) { target.voiceError = 'no_words'; void settleSave(target); resolve(); return; }
   target.transcribing = true;
   if (target === draft) renderBox();
   void transcribe(target, blob).finally(() => {
    target.transcribing = false;
    if (target === draft) renderBox();
    void settleSave(target);
    resolve();
   });
  };
  // A recorder whose microphone went away has stopped by itself: what it heard until then is written all the same.
  if (made.state === 'inactive') { stopped(); return; }
  made.onstop = stopped;
  try { made.stop(); } catch { stopped(); }
 });
 const transcribe = async (target: Draft, blob: Blob) => {
  try {
   const dataUrl = await audioUrl(blob);
   const response = await fetch('/api/dictation', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company: config.company, agent: config.agent, dataUrl, mimeType: blob.type || 'audio/webm' }) });
   const body = await response.json().catch(() => null) as { text?: string; state?: string; error?: string } | null;
   if (response.ok && typeof body?.text === 'string' && body.text.trim()) { target.text = [target.text.trim(), body.text.trim()].filter(Boolean).join(' '); target.voiceError = null; return; }
   if (response.ok && body?.state === 'unavailable') { target.unavailable = true; target.voiceError = 'failed'; return; }
   if (response.ok) { target.voiceError = 'no_words'; return; }
   target.voiceError = 'failed';
  } catch { target.voiceError = 'failed'; }
 };
 const settleSave = async (target: Draft) => {
  if (!target.saveAfterRecord) { if (target === draft) renderBox(); return; }
  target.saveAfterRecord = false;
  await saveNow(target);
 };
 const startRecording = async (target: Draft) => {
  if (target.starting || target.saving || target.recording || target.transcribing || target.unavailable || draft !== target) return;
  target.error = ''; target.voiceError = null; target.starting = true;
  try {
   const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
   if (draft !== target) { for (const track of stream.getTracks()) track.stop(); return; }
   target.stream = stream;
   let made: MediaRecorder;
   try { made = new MediaRecorder(stream, { mimeType: 'audio/webm' }); } catch { made = new MediaRecorder(stream); }
   target.media = made; target.chunks = [];
   made.ondataavailable = event => { if (event.data?.size) target.chunks.push(event.data); };
   made.onstop = () => { void stopRecorder(target, true); };
   made.start(); target.recording = true; target.started = Date.now();
   if (target === draft) renderBox();
   target.clock = setInterval(() => { const clock = box.querySelector('[data-sn-clock]'); if (clock) { const seconds = Math.floor((Date.now() - target.started) / 1000); clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; } }, 250);
  } catch { target.unavailable = false; target.error = 'screenNotesError'; if (target === draft) renderBox(); }
  finally { target.starting = false; }
 };

 // ---- saving, editing, list ----
 const savedNotes = () => notes.filter(note => note.session === sessionId && note.state === 'saved' && note.person.id === config.person);
 const savedCount = () => savedNotes().length;
 /** Send waits for a new note being written, and for a saved one whose edit holds changed words: it would go with its old ones. */
 const heldEdits = () => savedNotes().map(note => `edit:${note.id}`).filter(unsavedIn);
 const listBox = (key: string) => list.querySelector<HTMLTextAreaElement>(`[data-sn-box="${key}"]`);
 const inSight = (key: string) => {
  const at = listOpen && listBox(key)?.getBoundingClientRect(), shown = list.getBoundingClientRect();
  return !!at && at.bottom > shown.top && at.top < shown.bottom;
 };
 /** The edit Send waits for when none of them is on the screen: Send can be pressed, and opens the list at it. */
 const heldUnseen = () => { const held = heldEdits(); return draft || held.some(inSight) ? undefined : held[0]; };
 const sendWaits = () => !!draft || heldEdits().length > 0;
 const sendOff = () => sendWaits() && !heldUnseen();
 const closeDraft = () => {
  if (draft) { clearRecording(draft); draft.capture = null; draft.capturePromise = null; }
  draft = null; drag = null; pickedHot = null; selectedForKeyboard = null; hot.hidden = true; hideBox();
  renderChrome(); renderList();
 };
 /** The notes are put away: a box with words in it, or a recording, waits for them to open again; an empty one closes. */
 const restDraft = () => {
  if (draft?.recording) void stopRecorder(draft, true);
  if (draft && !beingWritten()) closeDraft(); else hideBox();
 };
 /** A reload or a closed tab asks first, and gtmworks's page listens for its end only while words here are not saved: one
  * that always listens is held back by the browser each time it is left (#4301). */
 const ask = (event: Event) => event.preventDefault();
 let asking = false;
 const asks = () => {
  const unsaved = !signal.aborted && (beingWritten() || [...written.keys()].some(unsavedIn));
  if (unsaved === asking) return;
  asking = unsaved;
  if (unsaved) window.addEventListener('beforeunload', ask, { signal }); else window.removeEventListener('beforeunload', ask);
 };
 const beingWritten = () => !!draft && (!!draft.text.trim() || draft.recording || draft.transcribing || draft.saving);
 const openDraft = (picked: Picked) => {
  listOpen = false; list.hidden = true;
  if (draft) clearRecording(draft);
  const path = currentPath();
  const target: Draft = { kind: picked.kind, name: picked.name, role: picked.role, markup: picked.markup, rect: picked.box, element: picked.element, view: picked.view,
   path, text: '', capture: null, capturePromise: null, recording: false, transcribing: false, saveAfterRecord: false,
   error: '', voiceError: null, media: null, stream: null, chunks: [], started: 0, clock: null, unavailable: false, micChecked: false, saving: false, starting: false };
  draft = target; on = true;
  renderBox();
  const textarea = box.querySelector<HTMLTextAreaElement>('textarea'); textarea?.focus();
  setTimeout(() => { if (draft === target) void startCapture(target); }, 50);
  void checkMic(target);
  renderChrome();
 };
 const saveNow = async (target: Draft = draft as Draft) => {
  if (!target || target !== draft || target.saving) return;
  if (target.recording) { target.saveAfterRecord = true; await stopRecorder(target, true); return; }
  if (target.transcribing) { target.saveAfterRecord = true; return; }
  const wordsText = target.text.trim();
  if (!wordsText && !target.voiceError) {
   const textarea = box.querySelector<HTMLTextAreaElement>('textarea'); textarea?.focus(); return;
  }
  target.error = ''; target.saving = true; renderBox();
  const capture = await startCapture(target);
  if (target !== draft) return;
  const payload = {
   company: config.company, session: ensureSession(), words: wordsText,
   picked: { kind: target.kind, name: target.name, role: target.role, markup: target.markup, box: target.rect },
   pagePath: target.path, viewport: viewport(), version: config.version, errors: recentClientErrors(),
   picture: capture?.dataUrl ?? null, pictureFailed: capture?.failed === true || (!capture?.dataUrl && capture !== null),
   voiceError: target.voiceError,
  };
  try {
   const answer = await api<{ note?: Note }>('/api/screen-notes', 'POST', payload);
   if (answer.note) notes = [answer.note, ...notes.filter(note => note.id !== answer.note!.id)];
   // The person may have cancelled this box and be writing in another by now, or have put the notes away.
   if (target === draft) { closeDraft(); on = mode; }
   emitState(); renderChrome(); renderList();
  } catch (error) {
   target.saving = false;
   const reason = (error as { reason?: string }).reason;
   target.error = reason && words[reason] ? reason : 'screenNotesSaveFailed';
   if (target === draft) renderBox();
  }
 };
 const sendSession = async () => {
  const count = savedCount(), held = heldUnseen();
  if (!mode || !count || sending) return;
  if (held) { holding = toFocus = held; if (listOpen) void readList(); else openList(); return; }
  if (sendWaits()) return;
  sending = true;
  try {
   const answer = await api<{ sent?: number }>('/api/screen-notes/send', 'POST', { company: config.company, session: ensureSession() });
   showToast(say('screenNotesSent', String(answer.sent || count)));
   mode = false; on = false; listOpen = false; closeDraft(); sessionId = null; saveSession(); emitState(); emitOverlay(false); renderAll();
  } catch { showToast(say('screenNotesSendFailed')); }
  finally { sending = false; }
 };
 // Close puts the bar away and sends nothing (#4188). Saved notes stay in their session, which the button opens again; left
 // alone they count as sent ten minutes after the newest one (ADR 0077), and the person is told so.
 const putAway = () => {
  if (!mode) return;
  if (savedCount()) showToast(say('screenNotesPutAway')); else { sessionId = null; saveSession(); }
  mode = false; on = false; listOpen = false; restDraft(); emitState(); emitOverlay(false); renderAll();
 };
 const readSession = async () => {
  if (!sessionId) return;
  const before = listReads;
  try { const answer = await api<{ notes?: Note[] }>(`/api/screen-notes?${new URLSearchParams({ company: config.company, session: sessionId })}`); if (answer.notes && listReads === before) { notes = answer.notes; listRead = false; } renderChrome(); }
  catch { /* the bar's count holds until the list is opened */ }
 };
 /** The list's boxes: the states of a note that take their words, whether the note holds words that were sent, and the
  * names and labels of their buttons. A note in any other state has moved on: its words can only be copied or dropped. */
 const listBoxes = {
  edit: { states: ['saved'], holds: (note: Note, sent: string) => note.words.trim() === sent, label: 'screenNotesEdit', send: 'keep', sendWord: 'screenNotesKeep', cancel: 'unediting' },
  answer: { states: ['needs_answer'], holds: (note: Note, sent: string) => note.answer?.trim() === sent, label: 'screenNotesAnswerLabel', send: 'answer', sendWord: 'screenNotesAnswer', cancel: 'unanswer' },
  // What is sent back is added under the note's own words.
  still: { states: ['ready', 'live'], holds: (note: Note, sent: string) => note.words.trim().endsWith(sent), label: 'screenNotesStillLabel', send: 'sendback', sendWord: 'screenNotesSendBack', cancel: 'unstill' },
 };
 type BoxKind = keyof typeof listBoxes;
 const boxKinds = Object.keys(listBoxes) as BoxKind[];
 const takes = (kind: BoxKind, note: Note) => note.person.id === config.person && listBoxes[kind].states.includes(note.state);
 /** The box a key of `written` names, with its note when the list has it. */
 const boxOf = (key: string) => { const [kind, id] = key.split(':') as [BoxKind, string]; return { kind, id, note: notes.find(note => note.id === id) }; };
 const readList = async () => {
  listReading = true; listFailed = false; renderList();
  try {
   const answer = await api<{ notes?: Note[] }>(`/api/screen-notes?${new URLSearchParams({ company: config.company })}`);
   notes = answer.notes ?? []; listRead = true; listReads++;
   // A box of a note that moved on meanwhile, or is no longer in the list, is kept only for words that are saved nowhere.
   for (const [key, kept] of written) {
    const { kind, note } = boxOf(key);
    if (note && takes(kind, note)) continue;
    if (!unsavedIn(key) || (note && kept.lost && listBoxes[kind].holds(note, kept.words.trim()))) written.delete(key);
   }
  } catch { listFailed = true; }
  listReading = false; renderList(); renderChrome();
 };
 const openList = () => {
  if (listOpen) { listOpen = false; renderList(); renderChrome(); return; }
  listOpen = true; on = false; pickedHot = null; selectedForKeyboard = null; renderHot(); void readList(); renderChrome();
 };
 /** Sends a press on a note, with the words of its box when it has one (`from`): the box waits for the answer, and opens
  * again with its words when they were refused or lost on the way. */
 const sendNote = async (path: string, method: string, body: Record<string, unknown>, done: string, failed: (reason?: string) => string, from?: string) => {
  if (from) { onTheWay.add(from); renderList(); }
  try {
   await api(path, method, { company: config.company, ...body });
   if (from) written.delete(from);
  } catch (error) {
   const { reason, status } = error as { reason?: string; status?: number };
   // Refused, and not lost on the way: someone may have decided on the note meanwhile, so the list is read again.
   const refused = !!status && status < 500;
   if (from) {
    const kept = written.get(from);
    if (kept) kept.lost = !refused;
    onTheWay.delete(from); renderList();
    // The pressed button was off while the words were on their way, so the keyboard's place is given back to the box.
    if (document.activeElement === document.body) list.querySelector<HTMLTextAreaElement>(`[data-sn-box="${from}"]`)?.focus();
   }
   showToast(say(failed(reason)));
   if (refused) await readList();
   return;
  }
  if (from) onTheWay.delete(from);
  showToast(say(done)); await readList();
 };
 const postNote = (path: string, body: Record<string, unknown>, done: string, from?: string) =>
  sendNote(path, 'POST', body, done, reason => reason && words[reason] ? reason : 'screenNotesSaveFailed', from);

 // ---- rendering ----
 const renderBar = () => {
  if (!mode) { bar.hidden = true; bar.innerHTML = ''; return; }
  bar.hidden = false;
  // On a phone the stylesheet folds a picking bar to its Pick button.
  bar.classList.toggle('is-picking', on && !draft);
  const key = isMac() ? say('screenNotesCmdPeriod') : say('screenNotesCtrlPeriod');
  const count = savedCount();
  bar.innerHTML = `<span class="sn-dot${on ? ' is-on' : ''}" aria-hidden="true"></span>
   <button type="button" data-sn="pick" aria-pressed="${on}">${esc(on ? say('screenNotesPicking') : say('screenNotesPaused'))} <kbd>${esc(key)}</kbd></button>
   <button type="button" data-sn="whole"${draft ? ' disabled' : ''}>${esc(say('screenNotesWholePage'))}</button>
   <button type="button" data-sn="list" aria-expanded="${listOpen}">${esc(say('screenNotesNotes'))} <span class="num">${notes.length}</span></button>
   ${count ? `<button type="button" data-sn="send" class="solid"${sendOff() ? ' disabled' : ''}>${esc(say('screenNotesSend', String(count)))}</button>` : ''}
   <button type="button" data-sn="close" aria-label="${esc(say('screenNotesClose'))}"><span>${esc(say('screenNotesClose'))}</span>${closeIcon}</button>`;
  bar.querySelector<HTMLButtonElement>('[data-sn="pick"]')?.addEventListener('click', () => { if (!draft) { on = !on; pickedHot = null; selectedForKeyboard = null; renderAll(); } });
  bar.querySelector<HTMLButtonElement>('[data-sn="whole"]')?.addEventListener('click', () => { if (!draft) pickPage(); });
  bar.querySelector<HTMLButtonElement>('[data-sn="list"]')?.addEventListener('click', () => { if (!draft) openList(); });
  bar.querySelector<HTMLButtonElement>('[data-sn="send"]')?.addEventListener('click', () => { void sendSession(); });
  bar.querySelector<HTMLButtonElement>('[data-sn="close"]')?.addEventListener('click', putAway);
 };
 const renderPins = () => {
  if (!mode) { pins.innerHTML = ''; return; }
  const path = currentPath();
  const sessionNotes = notes.filter(note => note.session === sessionId).slice().sort((a, b) => Date.parse(a.madeAt) - Date.parse(b.madeAt));
  pins.innerHTML = sessionNotes.map((note, at) => {
   const box = note.picked.box;
   if (!box || note.pagePath !== path) return '';
   return `<span class="sn-pin" style="left:${Math.max(12, Number(box.left) || 0)}px;top:${Math.max(12, Number(box.top) || 0)}px" title="${esc(note.words.slice(0, 80))}">${at + 1}</span>`;
  }).join('');
 };
 const renderHot = () => {
  syncShields();
  if (pickedHot && !pickedHot.element.isConnected) pickedHot = null;
  const found = drag?.moved && drag.rect ? { rect: drag.rect, text: say('screenNotesArea') } : (pickedHot ? { rect: rectInTop(pickedHot.view, pickedHot.element), text: `${roleWord(pickedHot.element.getAttribute('role') ?? roleOf(pickedHot.element))} “${nameOf(pickedHot.element)}”` } : null);
  if (!found || !on || draft || listOpen) { hot.hidden = true; hot.innerHTML = ''; return; }
  const { rect, text } = found;
  const low = rect.top < 28;
  hot.hidden = false;
  hot.className = `sn-hot${low ? ' low' : ''}`;
  hot.style.left = `${Math.max(0, rect.left - 3)}px`; hot.style.top = `${Math.max(0, rect.top - 3)}px`;
  hot.style.width = `${Math.max(0, rect.width + 6)}px`; hot.style.height = `${Math.max(0, rect.height + 6)}px`;
  hot.innerHTML = `<span>${esc(text)}</span>`;
 };
 const renderBox = () => {
  asks();
  if (!draft || !mode) { hideBox(); return; }
  const target = draft;
  const active = box.contains(document.activeElement) && document.activeElement instanceof HTMLTextAreaElement ? document.activeElement : null;
  const selection = active ? [active.selectionStart, active.selectionEnd] as const : null;
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', say('screenNotesBoxLabel'));
  box.hidden = false;
  const phone = window.innerWidth < 768;
  if (!phone && target.rect) {
   const width = 340, height = 210;
   const left = Math.max(8, Math.min(window.innerWidth - width - 8, target.rect.left));
   const below = target.rect.top + target.rect.height + 12;
   const top = below + height < window.innerHeight ? below : Math.max(56, target.rect.top - height - 12);
   box.style.left = `${left}px`; box.style.top = `${top}px`; box.style.width = `${width}px`;
  } else if (!phone) { box.style.left = `${Math.max(8, window.innerWidth / 2 - 170)}px`; box.style.top = '64px'; box.style.width = '340px'; }
  else { box.style.left = ''; box.style.top = ''; box.style.width = ''; }
  const micLine = target.unavailable
   ? `<p class="sn-mic-off" role="status">${esc(say(config.admin ? 'screenNotesMicOff' : 'screenNotesMicOffAsk'))}${config.admin ? ` <a href="/c/${esc(config.slug)}/settings?section=models">${esc(say('screenNotesSetProvider'))}</a>` : ''}</p>`
   : '';
  const voiceLine = target.voiceError === 'no_words' ? `<p class="sn-voice-error" role="status">${esc(say('screenNotesVoiceNoWords'))}</p>`
   : target.voiceError === 'failed' ? `<p class="sn-voice-error" role="status">${esc(say('screenNotesVoiceFailed'))}</p>` : '';
  const errorLine = target.error ? `<p class="sn-error" role="alert">${esc(words[target.error] ?? target.error)}</p>` : '';
  if (target.recording || target.transcribing) {
   box.innerHTML = `<p class="sn-what" dir="auto">${esc(target.name)}</p>
    <div class="sn-rec" aria-live="polite"><span class="sn-rec-dot" aria-hidden="true"></span><span class="sn-rec-bars" aria-hidden="true">${Array.from({ length: 18 }, () => '<i></i>').join('')}</span><span class="sn-grow"></span><span class="num" data-sn-clock>0:00</span></div>
    ${target.transcribing ? `<p class="sn-hint" role="status">${esc(say('screenNotesWriting'))}</p>` : ''}${micLine}${voiceLine}${errorLine}
    <div class="sn-row"><button type="button" class="sn-ic" data-sn="cancel" aria-label="${esc(say('screenNotesCancel'))}" title="${esc(say('screenNotesCancel'))}">${closeIcon}</button><span class="sn-grow"></span>
    <button type="button" data-sn="recstop"${target.transcribing ? ' disabled' : ''}>${stopIcon}${esc(say('screenNotesStop'))}</button><button type="button" class="solid" data-sn="save" data-sn-title="${esc(say('screenNotesSave'))}">${esc(say('screenNotesSave'))}</button></div>
    <p class="sn-who">${esc(say('screenNotesWhoSees'))}</p>`;
  } else {
   const placeholder = target.transcribing ? say('screenNotesWriting') : say('screenNotesWhat');
   box.innerHTML = `<p class="sn-what" dir="auto">${esc(target.name)}</p>
    <textarea rows="3" dir="auto" aria-label="${esc(say('screenNotesWhat'))}" placeholder="${esc(placeholder)}"${target.saving ? ' readonly' : ''}>${esc(target.text)}</textarea>
    ${micLine}${voiceLine}${errorLine}
    <div class="sn-row"><button type="button" class="sn-ic" data-sn="cancel" aria-label="${esc(say('screenNotesCancel'))}" title="${esc(say('screenNotesCancel'))}">${closeIcon}</button><span class="sn-grow"></span>
    <button type="button" class="sn-ic" data-sn="rec" aria-label="${esc(say('screenNotesRecord'))}" title="${esc(say('screenNotesRecord'))}"${target.unavailable || target.transcribing || target.saving ? ' disabled' : ''}>${micIcon}</button>
    <button type="button" class="solid" data-sn="save"${target.saving ? ' disabled aria-busy="true"' : ''}>${esc(say('screenNotesSave'))}</button></div>
    <p class="sn-who">${esc(say('screenNotesWhoSees'))}</p>`;
  }
  const textarea = box.querySelector<HTMLTextAreaElement>('textarea');
  if (textarea) {
   textarea.value = target.text;
   textarea.addEventListener('input', () => { target.text = textarea.value; });
   if (active && selection) { textarea.focus(); textarea.setSelectionRange(selection[0], selection[1]); }
  }
  box.querySelector<HTMLButtonElement>('[data-sn="cancel"]')?.addEventListener('click', () => { closeDraft(); on = true; renderChrome(); });
  box.querySelector<HTMLButtonElement>('[data-sn="save"]')?.addEventListener('click', () => { const textarea2 = box.querySelector<HTMLTextAreaElement>('textarea'); if (textarea2) target.text = textarea2.value; if (target.recording) { target.saveAfterRecord = true; void stopRecorder(target, true); } else if (target.transcribing) { target.saveAfterRecord = true; } else void saveNow(target); });
  box.querySelector<HTMLButtonElement>('[data-sn="rec"]')?.addEventListener('click', () => { const textarea2 = box.querySelector<HTMLTextAreaElement>('textarea'); if (textarea2) target.text = textarea2.value; void startRecording(target); });
  box.querySelector<HTMLButtonElement>('[data-sn="recstop"]')?.addEventListener('click', () => { const textarea2 = box.querySelector<HTMLTextAreaElement>('textarea'); if (textarea2) target.text = textarea2.value; void stopRecorder(target, true); });
  if (draft === target && (target.recording || target.transcribing)) {
   const clock = box.querySelector('[data-sn-clock]');
   if (clock) { const seconds = Math.floor((Date.now() - target.started) / 1000); clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; }
  }
 };
 /** A note's box: open while the note takes its words; under a note that moved on, or with no note in the list, only what
  * was not saved, to copy or drop. */
 const noteBox = (kind: BoxKind, noteId: string, note?: Note) => {
  const key = `${kind}:${noteId}`, open = !!note && takes(kind, note), waiting = onTheWay.has(key), { label, send, sendWord, cancel } = listBoxes[kind], id = esc(noteId);
  // An asked note's Answer box is always there, so it has no Cancel until the note moves on.
  const always = open && kind === 'answer';
  if (!always && !(open ? written.has(key) : unsavedIn(key))) return '';
  return `<div class="sn-inline"><textarea rows="2" dir="auto" aria-label="${esc(say(label))}" data-sn-${kind}="${id}" data-sn-box="${esc(key)}"${open && holding === key ? ' aria-describedby="sn-held"' : ''}${open && !waiting ? '' : ' readonly'}>${esc(written.get(key)?.words ?? '')}</textarea>${
   open ? `<button type="button" data-sn="${send}" data-id="${id}"${waiting ? ' disabled aria-busy="true"' : ''}>${esc(say(sendWord))}</button>` : ''}${
   always ? '' : `<button type="button" data-sn="${cancel}" data-id="${id}">${esc(say('screenNotesCancel'))}</button>`}</div>${
   open && holding === key ? `<p class="sn-held" id="sn-held"${unsavedIn(key) ? '' : ' hidden'}>${esc(say('screenNotesSendHeld'))}</p>` : ''}`;
 };
 const noteItem = (note: Note) => {
  const own = note.person.id === config.person;
  const flag: string[] = [];
  if (note.pictureFailed) flag.push(say('screenNotesPictureFailed'));
  if (note.picture && !note.pictureDeletedAt) flag.push('');
  if (!note.picture && note.pictureDeletedAt) flag.push(say('screenNotesPictureDeleted'));
  if (note.voiceError === 'no_words') flag.push(say('screenNotesVoiceNoWords'));
  if (note.voiceError === 'failed') flag.push(say('screenNotesVoiceFailed'));
  const picture = note.picture && !note.pictureDeletedAt ? `<img class="sn-pic" src="${esc(note.picture)}" alt="${esc(say('screenNotesPicture'))}" loading="lazy">` : '';
  const wordsHtml = note.words ? `<p class="sn-words" dir="auto">${esc(note.words)}</p>` : '';
  const flags = flag.filter(Boolean).length ? `<p class="sn-flag" role="status">${esc(flag.filter(Boolean).join(' '))}</p>` : '';
  const link = note.link ? `<a class="sn-link" href="${esc(note.link)}" target="_blank" rel="noopener noreferrer">${esc(say('screenNotesLink'))}</a>` : '';
  const question = note.question ? `<p class="sn-question">${esc(say('screenNotesQuestion', note.question))}</p>` : '';
  const answerSaid = note.answer ? `<p class="sn-answer-said" dir="auto">${esc(say('screenNotesAnswerSaid', note.answer))}</p>` : '';
  const reason = note.reason ? `<p class="sn-reason">${esc(say('screenNotesReason', note.reason))}</p>` : '';
  const editable = takes('edit', note), backable = takes('still', note);
  const editBox = noteBox('edit', note.id, note), stillBox = noteBox('still', note.id, note);
  let actions = '';
  if (editable) {
   actions = editBox || `<button type="button" data-sn="edit" data-id="${esc(note.id)}">${esc(say('screenNotesEdit'))}</button><button type="button" data-sn="del" data-id="${esc(note.id)}">${esc(say('screenNotesDelete'))}</button>`;
  } else if (note.state === 'waiting' && config.admin) {
   actions = `<button type="button" data-sn="approve" data-id="${esc(note.id)}">${esc(say('screenNotesApprove'))}</button><button type="button" data-sn="drop" data-id="${esc(note.id)}">${esc(say('screenNotesDrop'))}</button>`;
  } else if (backable) {
   actions = stillBox || `<button type="button" data-sn="still" data-id="${esc(note.id)}">${esc(say('screenNotesStillNotFixed'))}</button>`;
  }
  const author = config.admin && !own && note.person.name ? `<span class="sn-author">${esc(note.person.name)}</span>` : '';
  return `<article class="sn-item" data-note="${esc(note.id)}" data-state="${esc(note.state)}">
   <div class="sn-item-meta">${author}<span class="sn-state">${esc(stateWords(note.state))}</span></div>
   ${picture}${wordsHtml}${flags}${link}${question}${answerSaid}${reason}${noteBox('answer', note.id, note)}${editable ? '' : editBox}${backable ? '' : stillBox}
   ${actions ? `<div class="sn-actions">${actions}</div>` : ''}
  </article>`;
 };
 const renderList = () => {
  asks();
  if (!listOpen) { holding = toFocus = null; list.hidden = true; list.innerHTML = ''; return; }
  list.hidden = false;
  const sorted = notes.slice().sort((a, b) => Date.parse(b.madeAt) - Date.parse(a.madeAt));
  const unread = sorted.some(note => note.state === 'sent') && !sorted.some(note => ['building', 'ready', 'live', 'needs_answer', 'idea'].includes(note.state)
   // Closed by an assistant; an Administrator's Drop closes a note at the moment it is decided.
   || (note.state === 'closed' && note.closedAt !== note.approvedAt));
  // Words whose note the list no longer has: deleted in another tab, or older than the newest the list reads.
  const notelessBoxes = listRead ? [...written.keys()].map(boxOf).filter(({ note }) => !note).map(({ kind, id }) => noteBox(kind, id)).join('') : '';
  let body = '';
  if (listReading && !listRead) body = `<p class="sn-empty" role="status">…</p>`;
  else if (listFailed && !listRead) body = `<p class="sn-empty" role="alert">${esc(say('screenNotesLoadFailed'))}</p>`;
  else if (!sorted.length && !notelessBoxes) body = `<p class="sn-empty">${esc(say('screenNotesListEmpty'))}</p>`;
  else body = `${listFailed ? `<p class="sn-flag" role="alert">${esc(say('screenNotesLoadFailed'))}</p>` : ''}${unread ? `<p class="sn-no-assistant" role="status">${esc(say('screenNotesNoAssistant'))}</p>` : ''}<div class="sn-items">${notelessBoxes}${sorted.map(noteItem).join('')}</div>`;
  const typing = list.contains(document.activeElement) && document.activeElement instanceof HTMLTextAreaElement ? document.activeElement : null;
  const at = typing && { box: typing.dataset.snBox, from: typing.selectionStart, to: typing.selectionEnd, scroll: list.scrollTop };
  list.innerHTML = `<div class="sn-list-head"><h2>${esc(say('screenNotesListTitle'))}</h2><button type="button" class="sn-ic" data-sn="closelist" aria-label="${esc(say('screenNotesClose'))}">${closeIcon}</button></div>${body}`;
  list.querySelector('[data-sn="closelist"]')?.addEventListener('click', () => { listOpen = false; renderAll(); });
  const press = (act: string, run: (id: string) => unknown) => list.querySelectorAll<HTMLButtonElement>(`[data-sn="${act}"]`).forEach(button => button.addEventListener('click', () => { void run(button.dataset.id || ''); }));
  // The words as the box holds them now: `written` has them from the first letter on.
  const wordsOf = (box: string) => listBox(box)?.value ?? written.get(box)?.words ?? '';
  list.querySelectorAll<HTMLTextAreaElement>('[data-sn-box]').forEach(area => area.addEventListener('input', () => { const key = area.dataset.snBox!; written.set(key, { words: area.value, was: written.get(key)?.was ?? '' }); const line = list.querySelector<HTMLElement>('.sn-held'); if (line && key === holding) line.hidden = !unsavedIn(key); renderBar(); }));
  press('edit', id => { if (holding === `edit:${id}`) holding = null; const was = notes.find(note => note.id === id)?.words ?? ''; written.set(`edit:${id}`, { words: was, was }); renderList(); });
  for (const kind of boxKinds) press(listBoxes[kind].cancel, id => { written.delete(`${kind}:${id}`); renderList(); renderBar(); });
  press('keep', id => sendNote(`/api/screen-notes/${id}`, 'PATCH', { words: wordsOf(`edit:${id}`) }, 'screenNotesUpdated', () => 'screenNotesEditFailed', `edit:${id}`));
  press('del', async id => {
   try { await api(`/api/screen-notes/${id}?${new URLSearchParams({ company: config.company })}`, 'DELETE'); notes = notes.filter(note => note.id !== id); showToast(say('screenNotesDeleted')); await readList(); }
   catch { showToast(say('screenNotesDeleteFailed')); }
  });
  press('answer', async id => {
   const answer = wordsOf(`answer:${id}`);
   if (answer.trim()) await postNote(`/api/screen-notes/${id}/answer`, { answer }, 'screenNotesAnswered', `answer:${id}`);
  });
  press('approve', id => postNote(`/api/screen-notes/${id}/decision`, { action: 'approve' }, 'screenNotesApproved'));
  press('drop', id => postNote(`/api/screen-notes/${id}/decision`, { action: 'drop' }, 'screenNotesDropped'));
  press('still', id => { written.set(`still:${id}`, { words: '', was: '' }); renderList(); });
  press('sendback', async id => {
   const again = wordsOf(`still:${id}`);
   if (again.trim()) await postNote(`/api/screen-notes/${id}/still-not-fixed`, { words: again }, 'screenNotesSentBack', `still:${id}`);
  });
  const same = at?.box && listBox(at.box);
  if (at && same) { same.focus(); same.setSelectionRange(at.from, at.to); list.scrollTop = at.scroll; }
  const opened = toFocus && listBox(toFocus);
  if (opened) { toFocus = null; opened.focus(); opened.closest('.sn-item')?.scrollIntoView({ block: 'nearest' }); }
 };
 const renderChrome = () => { renderBar(); renderPins(); renderHot(); };
 const renderAll = () => { renderChrome(); renderBox(); renderList(); emitState(); };

 // ---- keyboard (the page and every same-origin frame) ----
 const onKey = (event: KeyboardEvent, view: View) => {
  swallowClick = false;
  if (event.defaultPrevented) return;
  const ownControl = !view.frame && event.target instanceof Node && root.contains(event.target);
  // Ctrl+. / Cmd+. starts, pauses and resumes from anywhere: the page, the Plan board, Lead's dock and an open window.
  if (event.code === 'Period' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.isComposing) {
   event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
   if (draft && mode) return;
   if (!mode) openMode();
   else { on = !on; if (!on) { pickedHot = null; selectedForKeyboard = null; } renderAll(); }
   return;
  }
  if (!mode) return;
  if (draft) {
   if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation(); if (draft.recording) { void stopRecorder(draft, false); } closeDraft(); on = true; renderAll(); return; }
   if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !(event.target instanceof HTMLButtonElement)) {
    const target = draft;
    event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
    const textarea = box.querySelector<HTMLTextAreaElement>('textarea'); if (textarea) target.text = textarea.value;
    if (target.recording) { target.saveAfterRecord = true; void stopRecorder(target, true); }
    else if (target.transcribing) { target.saveAfterRecord = true; }
    else void saveNow(target);
   }
   return;
  }
  if (listOpen) {
   if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation(); listOpen = false; renderAll(); }
   return;
  }
  if (!on || ownControl) return;
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation(); on = false; pickedHot = null; selectedForKeyboard = null; renderAll(); return; }
  if (event.key === 'Tab' || event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
   if (event.altKey || event.ctrlKey || event.metaKey) return;
   event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
   const direction = event.key === 'Tab' && event.shiftKey || event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
   moveSelection(direction as 1 | -1);
   return;
  }
  if (event.key === 'Enter' && !event.isComposing) {
   if (pickedHot) { event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation(); pickElement(pickedHot.element, pickedHot.view); return; }
   if (selectedForKeyboard) { event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation(); pickElement(selectedForKeyboard.element, selectedForKeyboard.view); }
  }
 };

 // ---- opening and closing the mode ----
 const openMode = () => {
  void loadSnap().catch(() => undefined);
  ensureSession();
  mode = true; on = true; listOpen = false; list.hidden = true;
  syncHost(); collectFrames(); syncShields();
  emitState(); emitOverlay(true); renderAll();
  void readSession();
 };
 const hiddenByShell = () => {
  if (!mode) return;
  drag = null; pickedHot = null; selectedForKeyboard = null; mode = false; on = false; listOpen = false;
  restDraft();
  hot.hidden = true; list.hidden = true; list.innerHTML = '';
  renderAll();
 };
 window.addEventListener('gw:screen-notes-hidden', hiddenByShell, { signal });

 // An edit scrolled out of the list, or back into it, lets Send be pressed or not.
 list.addEventListener('scroll', () => { const send = bar.querySelector<HTMLButtonElement>('[data-sn="send"]'); if (send) send.disabled = sendOff(); }, { passive: true, signal });
 const onScroll = () => { if (mode && on && !draft) { renderHot(); syncShields(); } };
 window.addEventListener('scroll', onScroll, { capture: true, passive: true, signal });
 window.addEventListener('resize', () => { syncShields(); if (draft) renderBox(); renderHot(); }, { signal });
 const onVisible = () => { if (document.visibilityState === 'visible' && listOpen) void readList(); };
 document.addEventListener('visibilitychange', onVisible, { signal });
 // What is typed is not saved yet: a reload or a closed tab asks first (asks).
 root.addEventListener('input', asks, { signal });

 // The host document's own observer watches dialogs opening and closing and frames appearing.
 const topObserver = new MutationObserver(list => {
  const relevant = list.some(mutation => mutation.type === 'attributes' || [...mutation.addedNodes, ...mutation.removedNodes].some(node => {
   if (!(node instanceof Element) || root.contains(node) || node === root) return false;
   return node.matches('dialog,iframe') || Boolean(node.querySelector?.('dialog,iframe'));
  }));
  if (relevant) scheduleSync();
 });
 topObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'src', 'sandbox'] });
 views.set(window, topView);
 attachView(topView);
 collectFrames();
 syncHost();
 const opened = () => openMode();
 const toggled = () => { if (mode) { on = !on; if (!on) { pickedHot = null; selectedForKeyboard = null; } renderAll(); } else openMode(); };
 let mounted = true;
 const controller = { open: opened, toggle: toggled, pathChanged: () => {
  // Back leaves the page, never the words: the note is about the page it was picked on, and is saved for that one.
  if (draft && !beingWritten()) closeDraft();
  pickedHot = null; selectedForKeyboard = null; hot.hidden = true;
  renderAll();
 }, unmount: () => {
  if (!mounted) return;
  mounted = false;
  listeners.abort();
  topObserver.disconnect();
  for (const view of views.values()) letGo(view);
  views.clear(); shieldsByFrame.clear();
  if (draft) clearRecording(draft);
  if (toastTimer) clearTimeout(toastTimer);
  root.remove();
  if (activeController === controller) activeController = null;
  stateReader = null;
  emitOverlay(false);
 } };
 activeController = controller;
 stateReader = () => ({ mode, picking: on });
 if (sessionId) void readSession();
 return controller;
}
