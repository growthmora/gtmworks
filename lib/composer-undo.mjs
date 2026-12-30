// The box's own undo and redo (#1468, A11), as Hermes Desktop's composer keeps them (composer/undo-history.ts). The
// box's text is drawn from its state, so a picked chip, a recalled message or a shortcode turned into its emoji never
// reaches the browser's own undo; a half-owned stack would undo out of order. So every edit, typed or put in, is
// recorded here as the text and caret before it, and the box answers Ctrl/Cmd+Z and its redo itself.

// Typing inside this window is one step, so an undo takes back a burst, not one letter.
const burst = 600;
const limit = 200;

// A Snapshot may carry the references picked with "@" (#1501): an undo puts back the chips the text went with;
// and the Members a Team chat's words mentioned (#5084), which change with the text alone.
/** @typedef {{text:string,caret:number,references?:readonly unknown[],people?:readonly unknown[]}} Snapshot */
/** @param {() => number} [now] */
export function undoHistory(now = () => Date.now()) {
 /** @type {Snapshot[]} */ let past = [];
 /** @type {Snapshot[]} */ let future = [];
 let lastAt = 0; let lastTyped = false;
 // `before` is the state an edit leaves (the same text with other chips is a step of its own, #1501); `typed` merges it into the step a typing burst already opened.
 /** @param {Snapshot} before @param {{typed?:boolean}} [options] */
 function record(before, { typed = false } = {}) {
  const at = now(); const merges = typed && lastTyped && past.length > 0 && at - lastAt < burst;
  lastAt = at; lastTyped = typed; future = [];
  const last = past.at(-1);
  if (merges || last?.text === before.text && last.references === before.references) return;
  past.push(before);
  if (past.length > limit) past = past.slice(past.length - limit);
 }
 /** @param {Snapshot[]} from @param {Snapshot[]} to @param {Snapshot} current @returns {Snapshot|null} */
 function step(from, to, current) {
  const next = from.pop(); if (!next) return null;
  to.push(current); lastTyped = false;
  return next;
 }
 return {
  record,
  /** @param {Snapshot} current */ undo: current => step(past, future, current),
  /** @param {Snapshot} current */ redo: current => step(future, past, current),
  reset() { past = []; future = []; lastAt = 0; lastTyped = false; },
 };
}

// The letter a shortcut was pressed with. An Arabic (or any non-Latin) keyboard names the key by its own letter, so the
// key's place on the keyboard (`code`) stands in for it then; a Latin layout (AZERTY's Z included) keeps its own letter.
/** @param {{key:string,code?:string}} event */
const letterOf = ({ key, code }) => /^[a-z]$/i.test(key) ? key.toLowerCase() : /^Key[A-Z]$/.test(code ?? '') ? String(code).slice(3).toLowerCase() : '';
/** @typedef {{key:string,code?:string,ctrlKey:boolean,metaKey:boolean,shiftKey:boolean,altKey:boolean}} Shortcut */
// Ctrl/Cmd+Z.
/** @param {Shortcut} event */
export const isUndo = event => (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && letterOf(event) === 'z';
// Ctrl/Cmd+Shift+Z everywhere, and Ctrl+Y as Windows and Linux have it.
/** @param {Shortcut} event */
export const isRedo = event => !event.altKey && ((event.ctrlKey || event.metaKey) && event.shiftKey && letterOf(event) === 'z' || event.ctrlKey && !event.metaKey && !event.shiftKey && letterOf(event) === 'y');
