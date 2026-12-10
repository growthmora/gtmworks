import { api, el, failedWith, rtl, say, t } from './shared.js';
import { held } from './state.js';
import { drawerChanged, readDrawer, startDrawer } from './drawer.js';
import { readPlanner, startPlanner } from './planner.js';
import { icon } from './plan-icons.js';

// The split screen (#1394, spec #1365 story 85): the Drawer, the Planner and the page's own (a board, or the Company's
// boards) side by side. A bar at the foot of the page opens and closes each one, the last one open staying open; the
// edge after the Drawer and after the Planner is dragged, or moved with the arrow keys, to make it wider or narrower; and
// the layout is the person's own, kept for them on the server (store/split.mjs) and drawn as any page opens, on any
// device. On a phone's width one panel is shown at a time: opening one closes the others.
//
// The page's own stays where its own modules drew it (page/start.js on a board's page): it is only placed in the split.

const main = document.querySelector('main');
const onBoard = main?.id === 'board';
const hasDrawer = document.body.dataset.drawer === 'true';
const panels = ['drawer', 'planner', 'board'].filter(panel => panel !== 'drawer' || hasDrawer);
const narrowest = 240, widest = 960;
const phone = window.matchMedia('(max-width: 640px)');

/** The layout the person left, or the page's own alone; a panel this person has none of is left out. */
const left = JSON.parse(document.getElementById('layout')?.textContent || 'null');
const layout = {
  open: (left?.open ?? ['board']).filter(panel => panels.includes(panel)),
  // The Inbox and the Planner at the widths Trello draws them (#2359) until the person chooses their own.
  widths: { drawer: left?.widths?.drawer ?? 274, planner: left?.widths?.planner ?? 402 },
};
if (!layout.open.length) layout.open = ['board'];
// A Plan card's own address (a card opened from the Drawer or the Planner) shows its board, whatever was left closed.
if (main?.dataset.card && !layout.open.includes('board')) layout.open.push('board');

const names = { drawer: t('drawer'), planner: t('planner'), board: t(onBoard ? 'splitBoard' : 'splitBoards') };
const section = (panel, label) => el('section', { class: `split-panel ${panel}-panel`, id: `${panel}-panel`, 'aria-labelledby': label, hidden: true });
const drawerPanel = hasDrawer ? section('drawer', 'drawer-title') : null;
const plannerPanel = section('planner', 'planner-title');
const mainPanel = el('div', { class: 'split-main', id: 'board-panel' });
/** The edge after a panel, which sets its width. */
const edge = panel => el('div', { class: 'split-edge', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-controls': `${panel}-panel`,
  'aria-label': t('splitResize', names[panel]), 'aria-valuemin': String(narrowest), 'aria-valuemax': String(widest), 'data-panel': panel, hidden: true });
const edges = { drawer: hasDrawer ? edge('drawer') : null, planner: edge('planner') };
const split = el('div', { class: 'split', id: 'split' }, drawerPanel, edges.drawer, plannerPanel, edges.planner, mainPanel);
const buttons = Object.fromEntries(panels.map(panel => [panel, el('button', { type: 'button', class: 'split-toggle', 'data-panel': panel, 'aria-controls': `${panel}-panel`, 'aria-label': names[panel],
  onclick: () => toggle(panel) }, icon(panel === 'drawer' ? 'inbox' : panel), el('span', { class: 'lbl', text: names[panel] }))]));
const bar = el('nav', { class: 'split-bar panel-nav', id: 'split-bar', 'aria-label': t('split') }, panels.map(panel => buttons[panel]));
// On a board, the bar's last control opens the person's boards (#2351), as Trello's "Switch boards" does.
if (onBoard && !drawerBoardGuard()) bar.append(el('span', { class: 'vsep', 'aria-hidden': 'true' }),
  el('button', { type: 'button', class: 'split-toggle split-switch', 'aria-controls': 'switcher', 'aria-label': t('switchBoards'), onclick: openSwitcher }, icon('boards'), el('span', { class: 'lbl', text: t('switchBoards') })));
/** Opens the board switcher above the bar, which the board menu draws (#2359). */
function openSwitcher() {
  const button = document.getElementById('switcher-button');
  if (!button) return;
  button.dataset.openFrom = 'bar';
  button.click();
  delete button.dataset.openFrom;
}
function drawerBoardGuard() { return main.dataset.drawer === 'true'; }

main.before(split);
mainPanel.append(main);
document.body.append(bar);
document.body.classList.add('split-screen');
if (drawerPanel) startDrawer(drawerPanel);
// A change of the Drawer made on its board's page beside the panel reads it again (drawer.js, #1815).
held.drawerChanged = drawerChanged;
startPlanner(plannerPanel);

const panelOf = { drawer: drawerPanel, planner: plannerPanel, board: mainPanel };
/** What is shown: the layout's open panels, or on a phone's width the last of them opened alone. */
let shownLast = layout.open[layout.open.length - 1];
function lay() {
  const shown = phone.matches ? [layout.open.includes(shownLast) ? shownLast : layout.open[0]] : layout.open;
  for (const panel of panels) {
    const open = shown.includes(panel);
    const wasHidden = panelOf[panel].hidden;
    panelOf[panel].hidden = !open;
    buttons[panel].setAttribute('aria-pressed', String(layout.open.includes(panel)));
    if (panel !== 'board') {
      panelOf[panel].style.setProperty('--split-width', `${layout.widths[panel]}px`);
      // An edge is between two panels shown, so a panel standing alone has none.
      edges[panel].hidden = !open || phone.matches || shown.length < 2 || shown[shown.length - 1] === panel;
      edges[panel].setAttribute('aria-valuenow', String(layout.widths[panel]));
      // A panel shown again is read again: what changed while it was closed is in it.
      if (open && wasHidden) (panel === 'drawer' ? readDrawer : readPlanner)();
    }
  }
  // The last panel shown takes the room the closed ones leave, as Trello's Inbox and Planner do (#2359): the Drawer when
  // neither the Planner nor the board is open, the Planner when the board is not.
  drawerPanel?.classList.toggle('is-last', !shown.includes('planner') && !shown.includes('board'));
  plannerPanel.classList.toggle('is-last', !shown.includes('board'));
  // Trello's split frame (#2359): panels and the board beside them on the page's own surface, with 16 px around them;
  // only the board open is the board's own full-bleed page, and only then the top bar takes the board's colours.
  const solo = shown.length === 1 && shown[0] === 'board';
  split.classList.toggle('is-solo', solo);
  document.body.classList.toggle('split-on', onBoard && !solo);
}

/** The layout saved for the person, a moment after the last change, so a drag saves once; one save at a time, each the
 * layout as it is when it is sent, so an earlier one never lands after a later one. */
let saving = 0, sent = Promise.resolve();
const save = () => {
  clearTimeout(saving);
  saving = setTimeout(() => {
    sent = sent.then(() => api('PUT', 'me/layout', structuredClone(layout))).catch(error => say(failedWith(error)));
  }, 400);
};

function toggle(panel) {
  const open = layout.open.includes(panel);
  // On a phone's width a panel chosen is the one shown, alone, and kept so: pressed while others are open with it in the
  // layout (one left on a wider window), it is the one kept, never closed.
  if (phone.matches && (!open || shownLast !== panel || layout.open.length > 1)) { layout.open = [panel]; shownLast = panel; lay(); save(); panelOf[panel].querySelector('input, button, a')?.focus(); return; }
  if (open && layout.open.length === 1) { say(t('splitLastPanel')); return; }
  if (open) layout.open = layout.open.filter(one => one !== panel);
  else layout.open = panels.filter(one => one === panel || layout.open.includes(one));
  shownLast = open ? layout.open[layout.open.length - 1] : panel;
  lay();
  save();
  if (!open) panelOf[panel].querySelector('input, button, a')?.focus();
}

/** A panel made `by` pixels wider (narrower when less than nought), within its bounds. */
const widen = (panel, by) => {
  layout.widths[panel] = Math.round(Math.min(widest, Math.max(narrowest, layout.widths[panel] + by)));
  lay();
  save();
};
for (const panel of ['drawer', 'planner']) {
  const handle = edges[panel];
  if (!handle) continue;
  // Dragged: the pointer's way along the line of reading makes the panel wider, which is to the left in Arabic.
  handle.addEventListener('pointerdown', event => {
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    let from = event.clientX;
    document.body.classList.add('resizing');
    const moved = moving => { widen(panel, (moving.clientX - from) * (rtl ? -1 : 1)); from = moving.clientX; };
    const ended = () => { handle.removeEventListener('pointermove', moved); handle.removeEventListener('pointerup', ended); handle.removeEventListener('pointercancel', ended); document.body.classList.remove('resizing'); };
    handle.addEventListener('pointermove', moved);
    handle.addEventListener('pointerup', ended);
    handle.addEventListener('pointercancel', ended);
  });
  // With the keyboard: the arrow along the line of reading widens it, Home and End take it to its narrowest and widest.
  handle.addEventListener('keydown', event => {
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight', back = rtl ? 'ArrowRight' : 'ArrowLeft';
    const by = event.key === forward ? 16 : event.key === back ? -16 : event.key === 'Home' ? -widest : event.key === 'End' ? widest : 0;
    if (!by) return;
    event.preventDefault();
    widen(panel, by);
  });
}
phone.addEventListener('change', lay);
// A card opened again by Back or Forward (card.js) is shown: its board's panel opens if it was closed.
addEventListener('planboard:address', () => {
  if (!/\/c\/[0-9a-f-]{36}$/i.test(location.pathname) || layout.open.includes('board') && (!phone.matches || shownLast === 'board')) return;
  layout.open = phone.matches ? ['board'] : panels.filter(one => one === 'board' || layout.open.includes(one));
  shownLast = 'board';
  lay();
  save();
  document.querySelector('.card-window')?.focus();
});
lay();
