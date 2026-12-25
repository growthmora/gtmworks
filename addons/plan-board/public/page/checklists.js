import { current } from './board.js';
import { drawPopoverAct } from './acts.js';
import { moveOf, placedAmong, putBack, canChange, el, say, t } from './shared.js';
import { saved } from './changes.js';
import { warnPast } from './lists.js';
import { cardOf, cardWindow, day, drawCard, initials, localDate, localTime, openPopover, personOf, saveCard, when } from './card.js';
import { held } from './state.js';
import { fingerDrag } from './touch-drag.js';
import { icon } from '../card-icons.js';
import { writeTimer } from './timings.js';
import { calledApart } from './faces.js';

// The open card's checklists and their items (#1374, #1701).
// Its checklists (#1374): the item composer open (its checklist and what is typed), the item and the checklist title
// being edited, and the item or checklist a popover is about.
Object.assign(held, { addingItem: null, editingItem: null, renamingChecklist: null, popoverFor: null });
/** The id each checklist or item added on the page was saved with, by the one it had until then (focus follows it). */
export const savedAs = new Map();
/** The id a checklist or an item has now: the one it was saved with, if it was added on the page and saved since. */
const savedId = id => savedAs.get(id) ?? id;
/** Clears what the card's checklists hold open, when another card opens or this one closes. */
export const forgetChecklists = () => { held.addingItem = null; held.editingItem = null; held.renamingChecklist = null; held.popoverFor = null; };
const hiddenKey = 'plan-board:hide-checked';
const hidden = new Set((() => { try { const kept = JSON.parse(localStorage.getItem(hiddenKey) || '[]'); return Array.isArray(kept) ? kept : []; } catch { return []; } })());
const keepHidden = () => { try { localStorage.setItem(hiddenKey, JSON.stringify([...hidden].slice(-500))); } catch { /* kept for this page alone */ } };
/** An item of the card the board holds now, by its id (#2546, #3082): a part drawn before the board was read again carries the one it was drawn from. */
const itemOf = (card, id) => card.checklists.flatMap(one => one.items).find(one => one.id === id);
/**
 * A checklist dragged and let go over `over`, an element of the open card, at the height `y`: before or after the
 * checklist it is over. Let go over itself, or over no checklist, it stays where it is.
 */
function dropChecklistOver(card, carried, over, y) {
  card = current(card);
  // A checklist added just before it was dragged may have been saved since, under its own id (#1887).
  const dragged = savedId(carried);
  const section = over?.closest('section.checklist');
  if (!section || section.dataset.checklist === dragged) return;
  const checklist = card.checklists.find(one => one.id === section.dataset.checklist);
  if (!checklist) return;
  const box = section.getBoundingClientRect();
  const others = card.checklists.filter(one => one.id !== dragged);
  moveChecklist(card, dragged, others.indexOf(checklist) + (y > box.top + box.height / 2 ? 1 : 0));
}
/**
 * A checklist's item dragged and let go over `over` at the height `y`: before or after the item it is over, in that
 * item's checklist, or at the end of a checklist let go over none of its items. Over itself, or no checklist, it stays.
 */
function dropItemOver(card, dragged, over, y) {
  card = current(card);
  const section = over?.closest('section.checklist');
  const checklist = section && card.checklists.find(one => one.id === section.dataset.checklist);
  if (!checklist) return;
  const others = checklist.items.filter(one => one.id !== dragged);
  const row = over.closest('.item[data-item]');
  if (!row) { moveItem(card, dragged, checklist.id, others.length); return; }
  if (row.dataset.item === dragged) return;
  const item = checklist.items.find(one => one.id === row.dataset.item);
  if (!item) return;
  const box = row.getBoundingClientRect();
  moveItem(card, dragged, checklist.id, others.indexOf(item) + (y > box.top + box.height / 2 ? 1 : 0));
}
/** What is being dragged in the open card: a checklist or an item. */
let draggedChecklist = null, draggedItem = null;
const checklistsSave = (card, path, method, body, options = {}) => saveCard(card, path, method, body, { front: true, ...options });

export function drawChecklists(card) {
  if (!card.checklists.length) return null;
  return el('div', { class: 'checklists' }, card.checklists.map(checklist => drawChecklist(card, checklist)));
}
function drawChecklist(card, checklist) {
  const done = checklist.items.filter(item => item.checked).length, total = checklist.items.length;
  const percent = total ? Math.round(done * 100 / total) : 0;
  const hides = hidden.has(checklist.id);
  const shownItems = hides ? checklist.items.filter(item => !item.checked) : checklist.items;
  const titleId = `checklist-${checklist.id}`;
  let title;
  if (canChange && held.renamingChecklist?.id === checklist.id) {
    const input = el('input', { type: 'text', class: 'checklist-title-input', value: held.renamingChecklist.text, maxlength: '512', dir: 'auto', 'aria-label': t('checklistTitle'), 'data-focus': `rename-${checklist.id}` });
    let left = false;
    const finish = keep => {
      if (left) return;
      left = true;
      const name = input.value.replace(/\s+/g, ' ').trim();
      held.renamingChecklist = null;
      if (keep && name && name !== checklist.name) { checklist.name = name; checklistsSave(card, () => `checklists/${checklist.id}`, 'PATCH', { name }); }
      else drawCard();
      cardWindow.querySelector(`[data-focus="checklist-${checklist.id}"]`)?.focus();
    };
    input.addEventListener('input', () => { if (held.renamingChecklist) held.renamingChecklist.text = input.value; });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); finish(true); }
      else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    title = el('h3', { id: titleId, class: 'checklist-title' }, input);
  } else {
    title = el('h3', { id: titleId, class: 'checklist-title', dir: 'auto' }, canChange
      ? el('button', { type: 'button', class: 'checklist-name', 'data-focus': `checklist-${checklist.id}`, 'aria-label': t('renameChecklist', checklist.name), text: checklist.name,
        onclick: () => { held.renamingChecklist = { id: checklist.id, text: checklist.name }; drawCard(); cardWindow.querySelector(`[data-focus="rename-${checklist.id}"]`)?.select(); } })
      : checklist.name);
  }
  const tools = el('div', { class: 'checklist-tools' },
    done > 0 || hides ? el('button', { type: 'button', 'data-focus': `hide-${checklist.id}`, 'aria-pressed': String(hides),
      text: hides ? t('showCheckedItems', String(done)) : t('hideCheckedItems'),
      onclick: () => { if (hides) hidden.delete(checklist.id); else hidden.add(checklist.id); keepHidden(); drawCard(); } }) : null,
    canChange ? el('button', { type: 'button', 'data-focus': `delete-${checklist.id}`, 'data-anchor': `delete-checklist:${checklist.id}`, 'aria-haspopup': 'dialog',
      'aria-label': t('deleteChecklistNamed', checklist.name), text: t('deleteChecklist'), onclick: () => openPopover('delete-checklist', checklist.id) }) : null);
  const head = el('div', { class: 'checklist-head card-section-head' }, el('span', { class: 'checklist-mark', 'aria-hidden': 'true' }, icon('checkSq', 20)), title, tools);
  const bar = el('div', { class: `progress${total && done === total ? ' all-done' : ''}` },
    el('span', { class: 'percent', text: t('percent', String(percent)) }),
    el('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(percent), 'aria-label': t('checklistProgress', checklist.name) },
      el('span', { style: `inline-size: ${percent}%` })));
  const items = el('ol', { class: 'items', 'aria-labelledby': titleId }, shownItems.map(item => drawItem(card, checklist, item)));
  if (hides && done === total && total) items.append(el('li', { class: 'all-checked', text: t('everyItemChecked') }));
  const section = el('section', { class: 'checklist card-section', 'data-checklist': checklist.id, 'aria-labelledby': titleId }, head, bar, items, canChange ? drawItemComposer(card, checklist) : null);
  if (canChange) {
    // The checklist is dragged by its head, and dropped on another to stand before or after it.
    head.draggable = !held.renamingChecklist;
    head.addEventListener('dragstart', event => { draggedChecklist = checklist.id; draggedItem = null; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', checklist.name); });
    head.addEventListener('dragend', () => { draggedChecklist = null; });
    section.addEventListener('dragover', event => { if (draggedChecklist || draggedItem) event.preventDefault(); });
    section.addEventListener('drop', event => {
      if (draggedChecklist) {
        event.preventDefault();
        dropChecklistOver(card, draggedChecklist, section, event.clientY);
        draggedChecklist = null;
      } else if (draggedItem && event.target.closest('.item') === null) {
        // Dropped on a checklist but on none of its items: at its end.
        event.preventDefault();
        dropItemOver(card, draggedItem, section, event.clientY);
        draggedItem = null;
      }
    });
    // A finger carries it by its head (#1397).
    fingerDrag(head, (over, y) => dropChecklistOver(card, checklist.id, over, y));
    head.addEventListener('keydown', event => {
      if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || event.target.closest('input')) return;
      event.preventDefault();
      const index = card.checklists.indexOf(checklist) + (event.key === 'ArrowUp' ? -1 : 1);
      if (index >= 0 && index < card.checklists.length) moveChecklist(card, checklist.id, index);
    });
  }
  return section;
}

function drawItem(card, checklist, item) {
  const changes = canChange;
  const person = item.member ? personOf(item.member) : null;
  const overdue = item.due && !item.checked && new Date(item.due) < new Date();
  let name;
  if (changes && held.editingItem?.id === item.id) {
    name = el('textarea', { class: 'item-input', rows: '1', dir: 'auto', maxlength: '16384', 'aria-label': t('itemText'), 'data-focus': `edit-${item.id}` });
    name.value = held.editingItem.text;
    let left = false;
    const finish = keep => {
      if (left) return;
      left = true;
      const text = name.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
      held.editingItem = null;
      const now = current(card), named = itemOf(now, item.id) ?? item;
      if (keep && text && text !== named.name) { named.name = text; checklistsSave(now, () => `items/${item.id}`, 'PATCH', { name: text }); }
      else drawCard();
      cardWindow.querySelector(`[data-focus="item-${item.id}"]`)?.focus();
    };
    name.addEventListener('input', () => { if (held.editingItem) held.editingItem.text = name.value; });
    name.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); finish(true); }
      else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); }
    });
    // A blur from the box being drawn over (a read of the board redraws the card, and a removed box loses its focus) is
    // not the person leaving it: the editor drawn in its place goes on with what they typed (#3082). A box taken away with
    // no editor in its place (the card closed, or another opened) keeps what was typed, as leaving it does.
    name.addEventListener('blur', () => queueMicrotask(() => { if (name.isConnected || held.editingItem?.id !== item.id) finish(true); }));
  } else if (changes) {
    name = el('button', { type: 'button', class: 'item-name', dir: 'auto', 'data-focus': `item-${item.id}`, 'aria-label': t('editItem', item.name), text: item.name,
      onclick: () => {
        if (item.id.startsWith('pending-')) return;
        held.editingItem = { id: item.id, text: item.name };
        drawCard();
        cardWindow.querySelector(`[data-focus="edit-${item.id}"]`)?.focus();
      } });
  } else name = el('span', { class: 'item-name', dir: 'auto', text: item.name });
  const tick = el('input', { type: 'checkbox', checked: item.checked, disabled: !changes, 'data-focus': `tick-${item.id}`, 'aria-label': item.name,
    onchange: event => {
      // Drawn at once and timed to drawn and to saved (#3419); a tick the store refuses is said and the board read again.
      const timed = writeTimer('tick');
      const now = current(card), ticked = itemOf(now, item.id) ?? item; ticked.checked = event.target.checked;
      checklistsSave(now, () => `items/${item.id}`, 'PATCH', { checked: ticked.checked }).then(timed);
    } });
  const due = item.due || changes ? (changes
    ? el('button', { type: 'button', class: `item-due${item.due ? ' set' : ''}${overdue ? ' overdue' : ''}`, 'data-focus': `due-${item.id}`, 'data-anchor': `item-due:${item.id}`, 'aria-haspopup': 'dialog',
      'aria-label': item.due ? t('itemDueIs', item.name, when(item.due)) : t('itemDue', item.name), onclick: () => openPopover('item-due', item.id) }, icon('clock', 14), el('span', { text: item.due ? day(item.due) : '' }))
    : el('span', { class: `item-due set${overdue ? ' overdue' : ''}`, title: when(item.due) }, icon('clock', 14), el('span', { text: day(item.due) }))) : null;
  const member = person || changes ? (changes
    ? el('button', { type: 'button', class: `face small${person ? '' : ' add'}`, 'data-focus': `member-${item.id}`, 'data-anchor': `item-member:${item.id}`, 'aria-haspopup': 'dialog',
      'aria-label': person ? t('itemMemberIs', item.name, person.name) : t('itemMember', item.name), title: person?.name, text: person ? initials(person.name) : '+', onclick: () => openPopover('item-member', item.id) })
    : el('span', { class: 'face small', role: 'img', 'aria-label': person.name, title: person.name, text: initials(person.name) })) : null;
  const actions = changes ? el('button', { type: 'button', class: 'item-actions', 'data-focus': `actions-${item.id}`, 'data-anchor': `item-actions:${item.id}`, 'aria-haspopup': 'dialog',
    'aria-label': t('itemActions', item.name), text: '⋯', onclick: () => openPopover('item-actions', item.id) }) : null;
  const row = el('li', { class: `item${item.checked ? ' checked' : ''}`, 'data-item': item.id },
    changes ? el('span', { class: 'item-handle', 'aria-hidden': 'true', title: t('dragItem') }, icon('grip', 14)) : null, el('label', { class: 'tick-hit' }, tick), name, el('span', { class: 'item-tools' }, due, member, actions));
  if (changes && !item.id.startsWith('pending-')) {
    row.draggable = held.editingItem?.id !== item.id;
    row.addEventListener('dragstart', event => { if (event.target !== row) return; draggedItem = item.id; draggedChecklist = null; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', item.name); });
    row.addEventListener('dragend', () => { draggedItem = null; });
    row.addEventListener('dragover', event => { if (draggedItem) event.preventDefault(); });
    row.addEventListener('drop', event => {
      if (!draggedItem) return;
      event.preventDefault();
      event.stopPropagation();
      dropItemOver(card, draggedItem, row, event.clientY);
      draggedItem = null;
    });
    // A finger carries it held still on it (#1397).
    fingerDrag(row, (over, y) => dropItemOver(card, item.id, over, y));
    row.addEventListener('keydown', event => {
      if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || event.target.closest('textarea')) return;
      event.preventDefault();
      // Past the first or last item, an item goes to the end of the checklist before or the start of the one after.
      const index = checklist.items.indexOf(item) + (event.key === 'ArrowUp' ? -1 : 1);
      const at = card.checklists.indexOf(checklist);
      if (index >= 0 && index < checklist.items.length) moveItem(card, item.id, checklist.id, index);
      else if (index < 0 && at > 0) moveItem(card, item.id, card.checklists[at - 1].id, card.checklists[at - 1].items.length);
      else if (index >= checklist.items.length && at < card.checklists.length - 1) moveItem(card, item.id, card.checklists[at + 1].id, 0);
      cardWindow.querySelector(`[data-focus="${event.target.dataset.focus}"]`)?.focus();
    });
  }
  return row;
}

function drawItemComposer(card, checklist) {
  if (held.addingItem?.checklist !== checklist.id) {
    return el('button', { type: 'button', class: 'add-item', 'data-focus': `add-${checklist.id}`, text: t('addItem'),
      onclick: () => { held.addingItem = { checklist: checklist.id, text: '' }; drawCard(); cardWindow.querySelector(`[data-focus="new-${checklist.id}"]`)?.focus(); } });
  }
  const text = el('textarea', { class: 'item-input', rows: '2', dir: 'auto', maxlength: '16384', placeholder: t('addItemPlaceholder'), 'aria-label': t('addItemPlaceholder'), 'data-focus': `new-${checklist.id}` });
  text.value = held.addingItem.text;
  text.addEventListener('input', () => { if (held.addingItem) held.addingItem.text = text.value; });
  const close = () => { held.addingItem = null; drawCard(); cardWindow.querySelector(`[data-focus="add-${checklist.id}"]`)?.focus(); };
  const add = () => {
    // Each line is an item of its own, so a list pasted here is a list, without the marks it was written with (#5153).
    const lines = text.value.split(/[\r\n]+/).map(line => line.trim()).filter(Boolean);
    const names = lines.length > 1 ? lines.map(line => line.replace(/^(?:[-*•]|\d{1,3}[.)])\s+/, '')) : lines;
    if (!names.length) return text.focus();
    held.addingItem = { checklist: checklist.id, text: '' };
    // On the card at once, at the end of its checklist; the composer stays open for the next.
    for (const name of names) {
      const item = { id: `pending-${++held.pending}`, name, position: undefined, checked: false, member: null, due: null };
      checklist.items.push(item);
      checklistsSave(card, () => `checklists/${checklist.id}/items`, 'POST', { name }, { saved: made => { savedAs.set(item.id, made.made.id); item.id = made.made.id; } });
    }
    cardWindow.querySelector(`[data-focus="new-${checklist.id}"]`)?.focus();
  };
  text.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); add(); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
  });
  return el('div', { class: 'item-composer' }, text,
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('addItemButton'), onclick: add }),
      el('button', { type: 'button', text: t('cancel'), onclick: close })));
}

/**
 * A checklist moved to stand at `index` among the card's others. One just added moves too, before it is saved (#1887):
 * the move is written after it, when its id and its neighbours' positions are known; one saved while it was dragged is
 * found by the id it was saved with. A move the store refuses puts it back, so a later move anchors on saved ones (#1908).
 */
function moveChecklist(card, id, index) {
  card = current(card);
  const checklist = card.checklists.find(one => one.id === savedId(id));
  if (!checklist) return;
  const from = card.checklists.indexOf(checklist);
  if (index < 0 || from === index) return drawCard();
  card.checklists.splice(from, 1);
  card.checklists.splice(index, 0, checklist);
  const placed = placedAmong(card.checklists, index);
  const owns = moveOf(checklist);
  checklistsSave(card, () => `checklists/${checklist.id}`, 'PATCH', () => ({ position: placed() }),
    { refused: () => { if (!owns()) return; putBack(checklist, card.checklists, card.checklists); drawCard(); } });
  say(t('checklistMoved', checklist.name, String(index + 1)));
}
/**
 * An item moved to stand at `index` in a checklist of its card (its own or another). Not into one still being saved: if
 * its add failed, the move would fail with it while a later change (its old checklist deleted) still went (#1887). A
 * move the store refuses puts it back, so a later move anchors on saved ones (#1908).
 */
function moveItem(card, id, to, index) {
  card = current(card);
  const from = card.checklists.find(one => one.items.some(item => item.id === id)), target = card.checklists.find(one => one.id === savedId(to));
  if (!from || !target || target.id.startsWith('pending-')) return;
  const item = from.items.find(one => one.id === id);
  const was = from.items.indexOf(item);
  if (index < 0 || (from === target && was === index)) return drawCard();
  from.items.splice(was, 1);
  target.items.splice(index, 0, item);
  const placed = placedAmong(target.items, index);
  const owns = moveOf(item);
  checklistsSave(card, () => `items/${item.id}`, 'PATCH', () => ({ checklist: target.id, position: placed() }),
    { refused: () => { if (!owns()) return; putBack(item, from.items, target.items); drawCard(); } });
  say(t('itemMoved', item.name, target.name, String(index + 1)));
}

/** The popovers of a card's checklists: adding one, deleting one, and an item's member, due date and actions. */
export function drawChecklistPopover(card, list, shell, close, searchBox, matches) {
  // The card and item as the page has them now: a board read again while a form was open has new ones in their place.
  const cardNow = () => cardOf(card.id)?.card;
  const itemNow = id => cardNow()?.checklists.flatMap(one => one.items).find(one => one.id === id);
  const checklist = card.checklists.find(one => one.id === held.popoverFor);
  const found = card.checklists.flatMap(one => one.items.map(item => ({ checklist: one, item }))).find(one => one.item.id === held.popoverFor);
  if (held.popover === 'checklist') {
    const name = el('input', { type: 'text', value: t('checklistDefault'), maxlength: '512', dir: 'auto', 'aria-label': t('checklistTitle') });
    // Every checklist of the board's cards, by its card, to copy items from.
    const copy = el('select', { 'aria-label': t('copyItemsFrom') }, el('option', { value: '', text: t('copyNone') }),
      held.board.lists.flatMap(one => one.cards).filter(one => one.checklists.some(each => !each.id.startsWith('pending-'))).map(one => el('optgroup', { label: one.name },
        one.checklists.filter(each => !each.id.startsWith('pending-')).map(each => el('option', { value: each.id, text: each.name })))));
    const add = () => {
      const named = name.value.replace(/\s+/g, ' ').trim();
      if (!named) return name.focus();
      const card = cardNow();
      if (!card) return close();
      // The checklist chosen to copy from, sent even when the page no longer has it, so the store refuses a copy of
      // one deleted meanwhile rather than making an empty checklist.
      const source = copy.value ? held.board.lists.flatMap(one => one.cards).flatMap(one => one.checklists).find(one => one.id === copy.value) : null;
      const made = { id: `pending-${++held.pending}`, name: named, position: undefined,
        // Its saved items only, as the server copies; the answer gives them their ids.
        items: (source?.items ?? []).filter(one => !one.id.startsWith('pending-')).map(one => ({ id: `pending-${++held.pending}`, from: one.id, name: one.name, position: one.position, checked: false, member: null, due: null })) };
      const copies = [...made.items];
      card.checklists.push(made);
      held.popover = null; held.popoverFor = null;
      // The item composer opens in it, for its first item.
      held.addingItem = { checklist: made.id, text: '' };
      checklistsSave(card, '/checklists', 'POST', copy.value ? { name: named, copyFrom: copy.value } : { name: named }, { saved: answer => {
        if (held.addingItem?.checklist === made.id) held.addingItem.checklist = answer.made.id;
        savedAs.set(made.id, answer.made.id);
        made.id = answer.made.id;
        // Each copy the page drew takes in place the saved id of the copy of the same item (the store answers which is
        // which), so a change already queued for it (a tick) is saved on it; one whose item was not copied goes, and
        // one the store copied that the page did not draw comes.
        const copied = answer.checklists.find(one => one.id === answer.made.id)?.items ?? [];
        const copyOf = new Map(Object.entries(answer.made.copies ?? {}));
        for (const one of copies) {
          const kept = copied.find(each => each.id === copyOf.get(one.from));
          delete one.from;
          if (!kept) { if (made.items.includes(one)) made.items.splice(made.items.indexOf(one), 1); continue; }
          savedAs.set(one.id, kept.id);
          Object.assign(one, { id: kept.id, position: kept.position });
        }
        const drawn = new Set(made.items.map(one => one.id));
        made.items.push(...copied.filter(one => !drawn.has(one.id)).map(one => ({ ...one })));
      } });
      cardWindow.querySelector(`[data-focus="new-${made.id}"]`)?.focus();
    };
    name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); add(); } });
    queueMicrotask(() => name.select());
    return shell(t('addChecklist'), el('label', { class: 'field' }, t('checklistTitle'), name), el('label', { class: 'field' }, t('copyItemsFrom'), copy),
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('addChecklistButton'), onclick: add })),
      drawPopoverAct(card, 'checklist', close));
  }
  if (held.popover === 'delete-checklist' && checklist) {
    const remove = () => {
      const card = cardNow();
      if (!card) return close();
      const at = card.checklists.findIndex(one => one.id === checklist.id);
      if (at < 0) return close();
      card.checklists.splice(at, 1);
      held.popover = null; held.popoverFor = null;
      if (held.addingItem?.checklist === checklist.id) held.addingItem = null;
      checklistsSave(card, () => `checklists/${checklist.id}`, 'DELETE');
      cardWindow.querySelector('[data-focus="checklist-action"]')?.focus();
    };
    return shell(t('deleteChecklistTitle', checklist.name), el('p', { class: 'hint', text: t('deleteChecklistSure') }),
      el('button', { type: 'button', class: 'danger wide', text: t('deleteChecklist'), onclick: remove }));
  }
  if (!found) return null;
  const { item } = found;
  if (held.popover === 'item-member') {
    const people = held.board.people.filter(person => matches(calledApart(person)));
    const pick = person => {
      const card = cardNow(), item = itemNow(found.item.id);
      if (!item) return close();
      item.member = item.member === person ? null : person;
      held.popover = null; held.popoverFor = null;
      checklistsSave(card, () => `items/${item.id}`, 'PATCH', { member: item.member });
      cardWindow.querySelector(`[data-focus="member-${item.id}"]`)?.focus();
    };
    return shell(t('assignItem'), searchBox(t('searchMembers')),
      people.length ? el('ul', { class: 'picks' }, people.map(person => el('li', {}, el('button', { type: 'button', 'data-focus': `person-${person.id}`, 'aria-pressed': String(item.member === person.id),
        onclick: () => pick(person.id) }, el('span', { class: 'face', 'aria-hidden': 'true' }, initials(person.name)), el('bdi', { text: calledApart(person) }),
        item.member === person.id ? el('span', { class: 'tick', 'aria-hidden': 'true', text: '✓' }) : null)))) : el('p', { class: 'empty', text: t('noMatches') }),
      item.member ? el('button', { type: 'button', class: 'wide', text: t('removeItemMember'), onclick: () => pick(item.member) }) : null);
  }
  if (held.popover === 'item-due') {
    const hadDue = Boolean(item.due);
    const shownAt = item.due ? new Date(item.due) : (() => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12, 0); })();
    const dueDay = el('input', { type: 'date', value: localDate(shownAt), 'aria-label': t('dueDateDay') });
    const dueTime = el('input', { type: 'time', value: localTime(shownAt), 'aria-label': t('dueDateTime') });
    const shown = { day: dueDay.value, time: dueTime.value };
    const set = due => {
      const card = cardNow(), item = itemNow(found.item.id);
      if (!item) return close();
      item.due = due;
      held.popover = null; held.popoverFor = null;
      checklistsSave(card, () => `items/${item.id}`, 'PATCH', { due });
      cardWindow.querySelector(`[data-focus="due-${item.id}"]`)?.focus();
    };
    // A date left as it was keeps the instant it has (as the card's Dates form does).
    const save = () => {
      if (!dueDay.value) return dueDay.focus();
      // The item as the page has it now: its due date may have been changed while the form was open.
      const now = itemNow(found.item.id);
      if (!now) return close();
      // A date left as shown keeps what the item has now, cleared meanwhile included; one shown as a default for an
      // item with none is set.
      set((hadDue || now.due) && dueDay.value === shown.day && dueTime.value === shown.time ? now.due : new Date(`${dueDay.value}T${dueTime.value || '12:00'}`).toISOString());
    };
    return shell(t('itemDueTitle'), el('div', { class: 'row' }, dueDay, dueTime), el('p', { class: 'hint', text: t('itemReminderHint') }),
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('save'), onclick: save }),
        item.due ? el('button', { type: 'button', text: t('remove'), onclick: () => set(null) }) : null));
  }
  if (held.popover === 'item-actions') {
    const convert = () => {
      const card = cardNow(), item = itemNow(found.item.id), list = card && cardOf(card.id)?.list;
      if (!item || !list) return close();
      const checklist = card.checklists.find(one => one.items.includes(item));
      checklist.items.splice(checklist.items.indexOf(item), 1);
      held.popover = null; held.popoverFor = null;
      // The new card is on its list at once, at its end, with the item's member and due date.
      const made = { id: `pending-${++held.pending}`, list: list.id, name: item.name, start: null, due: item.due, complete: false, repeat: null, reminder: null,
        members: item.member ? [item.member] : [], labels: [], checklists: [], description: '', attachments: [], cover: null, stickers: [], number: null, template: false, mirrorOf: null, voters: [] };
      list.cards.push(made);
      warnPast(list);
      checklistsSave(card, () => `items/${item.id}/card`, 'POST', undefined, { saved: answer => {
        saved(made, answer.made, 'card');
        // The item's member is on the card only if the store put them there (they read the board); a member change
        // made to the card meanwhile stays.
        if (item.member && !answer.made.members.includes(item.member)) made.members = made.members.filter(one => one !== item.member);
      } });
      say(t('itemConverted', item.name, list.name));
      cardWindow.querySelector('[data-focus="checklist-action"]')?.focus();
    };
    const remove = () => {
      found.checklist.items.splice(found.checklist.items.indexOf(item), 1);
      held.popover = null; held.popoverFor = null;
      checklistsSave(card, () => `items/${item.id}`, 'DELETE');
      cardWindow.querySelector(`[data-focus="add-${found.checklist.id}"], [data-focus="new-${found.checklist.id}"]`)?.focus();
    };
    return shell(t('itemActionsTitle'), el('div', { class: 'menu' },
      el('button', { type: 'button', text: t('convertToCard'), onclick: convert }),
      el('button', { type: 'button', class: 'danger', text: t('deleteItem'), onclick: remove })));
  }
  return null;
}

/** Tab and Shift+Tab go round the open card's controls, its open popover's among them: focus does not leave it while it is open. */
