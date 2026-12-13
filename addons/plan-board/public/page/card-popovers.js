import { api, between, boardPage, drawerBoard, el, failedWith, moveOf, putBack, qrCode, say, t } from './shared.js';
import { drawLocationPopover } from './map.js';
import { current, currentList, listOf, write } from './board.js';
import { draw } from './lists.js';
import { cardOf, cardWindow, closeCard, colourBlindSwitch, drawCard, drawPlace, initials, placeByPosition, saveCard, toggleLabel, toggleMember } from './card.js';
import { labelText, when } from './activity-words.js';
import { chip } from './front-parts.js';
import { labelForm } from './labels.js';
import { drawAttachmentPopover, drawAttachPopover, drawCoverPopover, drawStickersPopover } from './attachments.js';
import { drawChecklistPopover } from './checklists.js';
import { drawDatesPopover } from './card-dates.js';
import { drawRowListPopover } from './table-cells.js';
import { fieldsShown } from './custom-fields.js';
import { held } from './state.js';
import { popoverHead } from './popover-parts.js';
import { fromMenu, menuPanels } from './popover-place.js';
import { icon } from '../card-icons.js';
import { drawCardAutomation, drawCardPowerUps } from './card-bar.js';

// Whether the person has a Drawer (#1394): a Member of the Company with a Role that writes; a Company Viewer and a Guest have none.
const hasDrawer = document.body.dataset.drawer === 'true';
const fieldKinds = { text: 'fieldText', number: 'fieldNumber', date: 'fieldDate', checkbox: 'fieldCheckbox', dropdown: 'fieldDropdown' };
// The open card's popovers (#1372, #1379, #1701): its members, labels, dates and custom fields, moving, copying, mirroring and making a
// card from a template, merging another into it, deleting it, and sharing it.
export function drawPopover(card, list) {
  const close = () => {
    const was = held.popover, about = held.popoverFor;
    held.popover = null; held.popoverFor = null; held.editing = null; held.moveTab = 'board'; drawCard();
    // Delete asked from the archived card's banner gives its focus back to that button (#2357).
    const banner = was === 'delete' && !held.fromMenu ? '[data-focus="delete-banner"], ' : '';
    // A panel the menu opened leaves the menu closed, so focus goes back to the ⋯ that opened it.
    // The floating bar's Power-Ups and Automation (#2551) give it back to the bar's button that opened them.
    const bar = { cardPowerUps: 'nav-pu', cardAutomation: 'nav-auto' }[was];
    (cardWindow.querySelector(about ? `[data-anchor="${was}:${about}"]` : `${banner}[data-focus="${was}"], [data-focus="${was}-action"]`)
      ?? (bar ? cardWindow.querySelector(`[data-focus="${bar}"]`) : null) ?? (held.fromMenu ? cardWindow.querySelector('[data-focus="actions"]') : null))?.focus();
  };
  const keys = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } };
  // A popover: its head (with a back button when it is a step of another's) and its body, which scrolls when the window is short.
  // A panel the actions menu opened has a back arrow to it (#2357), as Trello's Move, Copy, Mirror and Share have.
  const toMenu = () => { held.popover = null; held.fromMenu = false; held.search = ''; held.actionsOpen = true; drawCard(); cardWindow.querySelector('.card-menu-panel button')?.focus(); };
  const shell = (title, ...body) => el('div', { class: `popover${menuPanels.includes(held.popover) || held.popover === 'delete' ? ' action-panel' : ''}`, role: 'dialog', 'aria-label': title, onkeydown: keys },
    popoverHead(title, close, fromMenu() ? toMenu : null), el('div', { class: 'popover-body' }, ...body));
  shell.step = (title, back, ...body) => el('div', { class: 'popover', role: 'dialog', 'aria-label': title, onkeydown: keys },
    popoverHead(title, close, back), el('div', { class: 'popover-body' }, ...body));
  const searchBox = placeholder => {
    const input = el('input', { type: 'search', value: held.search, placeholder, 'aria-label': placeholder, dir: 'auto' });
    input.addEventListener('input', () => { held.search = input.value; drawCard(); });
    return input;
  };
  const matches = text => text.toLocaleLowerCase().includes(held.search.trim().toLocaleLowerCase());
  // A card's location (#1389), in its own area.
  if (held.popover === 'location') return drawLocationPopover(card, shell);
  // The floating bar's Power-Ups and Automation (#2551), in their own area.
  if (held.popover === 'cardPowerUps') return drawCardPowerUps(card, shell);
  if (held.popover === 'cardAutomation') return drawCardAutomation(card, list, shell);

  if (held.popover === 'members') {
    const people = held.board.people.filter(person => matches(person.name));
    return shell(t('members'), searchBox(t('searchMembers')),
      el('h4', { text: t('boardMembers') }),
      people.length ? el('ul', { class: 'picks' }, people.map(person => el('li', {}, el('button', { type: 'button', 'data-focus': `person-${person.id}`, 'aria-pressed': String(card.members.includes(person.id)),
        onclick: () => toggleMember(card, person.id) }, el('span', { class: 'face', 'aria-hidden': 'true' }, initials(person.name)), el('bdi', { text: person.name }),
        card.members.includes(person.id) ? el('span', { class: 'tick', 'aria-hidden': 'true', text: '✓' }) : null)))) : el('p', { class: 'empty', text: t('noMatches') }));
  }
  if (held.popover === 'labels' && !held.editing) {
    const shown = held.board.labels.filter(label => matches(labelText(label)));
    return shell(t('labels'), searchBox(t('searchLabels')),
      shown.length ? el('ul', { class: 'picks labels' }, shown.map(label => el('li', {},
        el('label', {}, el('input', { type: 'checkbox', 'data-focus': `label-${label.id}`, checked: card.labels.includes(label.id), onchange: () => toggleLabel(card, label) }), chip(label, { 'aria-hidden': 'true' }),
          el('span', { class: 'visually-hidden', text: labelText(label) })),
        label.id.startsWith('pending-') ? null : el('button', { type: 'button', class: 'edit', 'aria-label': t('editLabel', labelText(label)), onclick: () => { held.editing = { id: label.id, name: label.name, colour: label.colour }; drawCard(); cardWindow.querySelector('.popover input')?.focus(); } }, icon('pencil'))))) : el('p', { class: 'empty', text: t('noMatches') }),
      el('button', { type: 'button', class: 'wide', text: t('createLabel'), onclick: () => { held.editing = { id: null, name: held.search.trim(), colour: 'green' }; drawCard(); cardWindow.querySelector('.popover input')?.focus(); } }),
      colourBlindSwitch());
  }
  if (held.popover === 'labels' && held.editing) {
    const back = () => { held.editing = null; drawCard(); cardWindow.querySelector('.popover input')?.focus(); };
    return shell.step(held.editing.id ? t('editLabelTitle') : t('createLabelTitle'), back, ...labelForm(held.editing, {
      redraw: drawCard, root: () => cardWindow, back, backInHead: true,
      // A label made here is put on the card as one of its changes, so an answer to an earlier change does not take
      // it off the page.
      made: label => { const now = current(card); now.labels.push(label.id); saveCard(now, '/labels', 'POST', () => ({ label: label.id }), { draw: false }); } }));
  }
  if (held.popover === 'dates') return drawDatesPopover(card, close);
  // The Table's List cell (#2453): the board's lists, to put the card at the end of one.
  if (held.popover === 'rowList') return drawRowListPopover(card, list, shell);
  // Custom Fields (#2356): the board's fields, each taking the person to its place on the card.
  if (held.popover === 'fields') {
    const fields = fieldsShown().filter(field => matches(field.name));
    return shell(t('customFields'), el('p', { class: 'hint', text: t('fieldsPopoverSaid') }),
      fields.length ? el('ul', { class: 'picks' }, fields.map(field => el('li', {}, el('button', { type: 'button', 'data-focus': `field-${field.id}`,
        onclick: () => { held.popover = null; drawCard(); const control = cardWindow.querySelector(`#card-field-${field.id}`); control?.scrollIntoView({ block: 'center' }); control?.focus(); } },
      el('bdi', { text: field.name }), el('span', { class: 'muted', text: t(fieldKinds[field.kind]) }))))) : el('p', { class: 'empty', text: t('noMatches') }));
  }
  if (held.popover === 'attach') return drawAttachPopover(card, shell);
  if (held.popover === 'cover') return drawCoverPopover(card, shell);
  if (held.popover === 'stickers') return drawStickersPopover(card, shell);
  if (held.popover === 'attachment' && held.editing) return drawAttachmentPopover(card, shell, close);
  const checklistPopover = drawChecklistPopover(card, list, shell, close, searchBox, matches);
  if (checklistPopover) return checklistPopover;
  if (held.popover === 'move') {
    // This board's lists, or another board's the person may change (#1379); the form is kept as it was chosen when a
    // board read again replaces the card and its list.
    const place = drawPlace(card, list, 'move');
    const move = () => {
      const found = cardOf(card.id), chosen = place.chosen();
      if (!found || !chosen) return found ? undefined : close();
      const { card: moving, list: from } = found;
      if (chosen.board !== held.board.id) {
        from.cards.splice(from.cards.indexOf(moving), 1);
        // The newest move of the card: an earlier move of it refused after this does not put it back on this page.
        moveOf(moving);
        held.popover = null;
        closeCard();
        draw();
        // Made from this board (#3074): a card another tab moved to a third board since is refused there, not moved from it.
        const onBoard = held.board.id;
        write('PATCH', () => `cards/${moving.id}`, () => ({ board: chosen.board, list: chosen.list.id, position: chosen.position(), onBoard }))
          .then(made => { if (made) say(t('movedTo', chosen.boardName)); });
        return;
      }
      const target = listOf(chosen.list.id);
      if (!target) return close();
      if (target === from && from.cards.indexOf(moving) === chosen.index) return close();
      from.cards.splice(from.cards.indexOf(moving), 1);
      moving.list = target.id;
      target.cards.splice(chosen.index, 0, moving);
      held.popover = null;
      draw();
      // The position is worked out when the write's turn comes, from the nearest neighbour saved on each side by then; a
      // move the store refuses puts the card back, so a later write anchors on saved ones (#2279).
      const owns = moveOf(moving);
      write('PATCH', () => `cards/${moving.id}`, () => ({ list: target.id, position: chosen.position() }))
        .then(made => {
          // The card and its lists as the board holds them now (#3082).
          const now = current(moving);
          if (made) now.position = made.position;
          else if (owns()) { putBack(now, currentList(from).cards, currentList(target).cards); now.list = from.id; draw(); }
        });
      cardWindow.querySelector('.card-list, [data-focus="move-action"]')?.focus();
    };
    // Trello's Move has a tab for its Inbox (#2940), here the person's own Drawer, which a Company Viewer and a Guest do not have,
    // offered on any board but the Drawer itself. It moves the card to its top; a card moved into the private Drawer
    // loses the members who cannot read it, as any move to another board does (store/cards.mjs).
    const drawerTab = hasDrawer && !drawerBoard;
    const tab = drawerTab && held.moveTab === 'drawer' ? 'drawer' : 'board';
    const tabs = drawerTab && el('div', { class: 'tabs', role: 'tablist', 'aria-label': t('moveCard') }, ['drawer', 'board'].map(one => el('button', { type: 'button', role: 'tab',
      id: `move-tab-${one}`, 'data-focus': `move-tab-${one}`, 'aria-selected': String(tab === one), 'aria-controls': 'move-panel', text: t(one === 'drawer' ? 'drawer' : 'boardLabel'),
      onclick: () => { if (tab === one) return; held.moveTab = one; drawCard(); cardWindow.querySelector(`[data-focus="move-tab-${one}"]`)?.focus(); } })));
    if (tab === 'drawer') {
      let sending = false;
      const toDrawer = async () => {
        if (sending) return;
        sending = true;
        let drawer;
        try { drawer = await api('GET', 'me/drawer'); } catch (error) { sending = false; say(failedWith(error)); return; }
        // The card may have been closed, and another opened, while the Drawer was read: only its own window is closed.
        const ownsWindow = held.opened === card.id;
        const found = cardOf(card.id);
        if (!found) { if (ownsWindow) close(); return; }
        const { card: moving, list: from } = found;
        from.cards.splice(from.cards.indexOf(moving), 1);
        moveOf(moving);
        if (ownsWindow) { held.popover = null; held.moveTab = 'board'; closeCard(); }
        const onBoard = held.board.id;
        draw();
        // An open Drawer panel beside the board shows the card once it is there. Made from this board, as the board form's (#3074).
        write('PATCH', () => `cards/${moving.id}`, () => ({ board: drawer.board, list: drawer.list, position: between(undefined, drawer.cards[0]?.position), onBoard }))
          .then(made => { if (made) { say(t('movedToDrawer')); held.drawerChanged?.(); } });
      };
      return shell(t('moveCard'), tabs, el('div', { id: 'move-panel', role: 'tabpanel', 'aria-labelledby': 'move-tab-drawer' },
        el('p', { class: 'pop-note', text: t('drawerOnlyYou') }),
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', 'data-focus': 'move-to-drawer', text: t('move'), onclick: toDrawer }))));
    }
    const form = [el('h4', { text: t('selectDestination') }), ...place.fields, el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('move'), onclick: move }))];
    return shell(t('moveCard'), ...(tabs ? [tabs, el('div', { id: 'move-panel', role: 'tabpanel', 'aria-labelledby': 'move-tab-board' }, ...form)] : form));
  }
  if (held.popover === 'copy' || held.popover === 'fromTemplate') {
    // A copy, or a card made from a template: its name, the parts it keeps, and where it goes. A copy keeps one request
    // key for this form (#1814): sent again after an answer that never came, it makes no second card and names the one
    // it made. The form stays open until the copy is answered, and closes once it is.
    const fromTemplate = held.popover === 'fromTemplate';
    const request = fromTemplate ? null : crypto.randomUUID();
    let sending = false;
    const name = el('textarea', { rows: '2', maxlength: '16384', dir: 'auto', 'data-focus': 'copy-name' });
    name.value = fromTemplate ? '' : card.name;
    // Trello's Keep list (#2940, the approved prototype of decision 0158): each part the card has, counted, checked but
    // its comments, and its Custom Fields' values a part the copy follows. Its stickers always come with it, as before.
    const fieldsSet = Object.values(card.fields ?? {}).filter(value => value !== null && value !== undefined && value !== '' && value !== false).length;
    const parts = [['checklists', 'keepChecklists', (card.checklists ?? []).length], ['labels', 'keepLabels', card.labels.length],
      ['members', 'keepMembers', card.members.length], ['attachments', 'keepAttachments', (card.attachments ?? []).length],
      ['comments', 'keepComments', card.comments ?? 0, false], ['fields', 'keepFields', fieldsSet]]
      .filter(([, , count]) => count > 0)
      .map(([part, key, count, checked = true]) => ({ part, box: el('input', { type: 'checkbox', checked, 'data-focus': `keep-${part}` }), text: t(key, String(count)) }));
    const place = drawPlace(card, list, 'copy');
    const go = () => {
      if (sending) return;
      const named = name.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
      if (!named) return name.focus();
      const chosen = place.chosen();
      if (!chosen) return;
      const keep = [...parts.filter(one => one.box.checked).map(one => one.part), 'stickers'];
      sending = true;
      write('POST', () => `cards/${card.id}/copy`, () => ({ name: named, board: chosen.board, list: chosen.list.id, position: chosen.position(), keep, ...(request ? { request } : {}) }))
        .then(made => {
          sending = false;
          if (!made) return;
          held.popover = null;
          drawCard();
          cardWindow.querySelector(`[data-focus="${fromTemplate ? 'fromTemplate' : 'copy'}-action"]`)?.focus();
          // The copy the store answered may be one an earlier send made, on the board it went to then: it is put in the
          // list it is on now, if this board shows it, and a repeat says only that the card was copied.
          const into = made.list ? listOf(made.list) : chosen.board === held.board.id ? listOf(chosen.list.id) : null;
          if (into && made.position !== undefined && !cardOf(made.id)) { const copy = { ...made }; delete copy.spreadOut; placeByPosition(into, copy); draw(); }
          say(made.entries === 0 || chosen.board === held.board.id ? t(fromTemplate ? 'madeFromTemplate' : 'cardCopied') : t('copiedTo', chosen.boardName));
        });
    };
    name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); go(); } });
    queueMicrotask(() => { if (!fromTemplate) name.select(); });
    return shell(t(fromTemplate ? 'createFromTemplate' : 'copyCard'), el('label', { class: 'field' }, t('cardTitle'), name),
      parts.length ? el('fieldset', { class: 'keep' }, el('legend', { text: t('keep') }), parts.map(one => el('label', { class: 'switch' }, one.box, one.text))) : null,
      el('h4', { text: t('copyTo') }), ...place.fields,
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t(fromTemplate ? 'createCard' : 'copyCardButton'), onclick: go })));
  }
  if (held.popover === 'mirror') {
    const place = drawPlace(card, list, 'mirror');
    const go = () => {
      const chosen = place.chosen();
      if (!chosen) return;
      held.popover = null;
      drawCard();
      cardWindow.querySelector('[data-focus="mirror-action"]')?.focus();
      write('POST', () => `cards/${card.id}/mirror`, () => ({ board: chosen.board, list: chosen.list.id, position: chosen.position() }))
        .then(made => {
          if (!made) return;
          const into = chosen.board === held.board.id && listOf(chosen.list.id);
          if (into && !cardOf(made.id)) { const mirror = { ...made }; delete mirror.spreadOut; placeByPosition(into, mirror); draw(); }
          say(t('mirroredTo', chosen.boardName));
        });
    };
    return shell(t('mirrorCard'), el('h4', { text: t('selectDestination') }), ...place.fields, el('p', { class: 'pop-note', text: t('mirrorSaid') }),
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('mirrorButton'), onclick: go })));
  }
  if (held.popover === 'merge') {
    // Another card of this board, found by its name or number, merged into this one.
    const typed = held.search.trim().replace(/^#/, '');
    const candidates = held.board.lists.flatMap(one => one.cards).filter(one => one.id !== card.id && !one.mirrorOf && !one.id.startsWith('pending-')
      && (matches(one.name) || (typed && String(one.number) === typed)));
    return shell(t('mergeCards'), el('p', { class: 'hint', text: t('mergeSaid') }), searchBox(t('searchCards')),
      candidates.length ? el('ul', { class: 'picks' }, candidates.map(one => el('li', {}, el('button', { type: 'button', 'data-focus': `merge-${one.id}`,
        onclick: () => merge(card, one) }, one.number != null && el('span', { class: 'muted', text: `#${one.number}` }), el('bdi', { text: one.name })))))
        : el('p', { class: 'empty', text: t('noMatches') }));
  }
  if (held.popover === 'share') return drawCardShare(card, shell);
  if (held.popover === 'delete') {
    return shell(t('deleteCardTitle'), el('p', { text: t('deleteCardSure') }),
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'danger strong', 'data-focus': 'delete-confirm', text: t('delete'), onclick: () => deleteCard(card) })));
  }
  return null;
}

/** Another card merged into this one: it goes to the archive, and this card takes what it had. */
function merge(card, other) {
  const found = cardOf(other.id);
  if (!found) return;
  // The card merged in as the board holds it now: the one drawn in the list may be a copy a read since dropped.
  other = found.card;
  found.list.cards.splice(found.list.cards.indexOf(other), 1);
  other.archivedAt = new Date().toISOString();
  held.board.archivedCards.unshift(other);
  held.popover = null;
  held.search = '';
  draw();
  saveCard(card, '/merge', 'POST', { card: other.id });
  cardWindow.querySelector('[data-focus="merge-action"]')?.focus();
  say(t('merged', other.name));
}
/** An archived card deleted for good: it leaves the board and the card closes. */
function deleteCard(card) {
  held.board.archivedCards = held.board.archivedCards.filter(one => one.id !== card.id);
  held.popover = null;
  closeCard();
  draw();
  write('DELETE', () => `cards/${card.id}`).then(made => { if (made) say(t('cardDeleted')); });
}

// What Share shows (#1379): the card's number, when it was added (#2940) and, once the install receives email, its own
// address, read from its export when Share opens; its link, and a QR code of it drawn by the Add-on (qr.mjs).
let shared = null;
const frameAt = boardPage.dataset.frame;
function drawCardShare(card, shell) {
  const link = new URL(`${frameAt}/c/${card.id}`, location.origin).href;
  if (shared?.id !== card.id) {
    shared = { id: card.id, read: null, qr: false };
    api('GET', `cards/${card.id}`).then(read => { if (shared?.id === card.id) { shared.read = read; if (held.popover === 'share' && held.opened === card.id) drawCard(); } }, () => {});
  }
  const number = card.number ?? shared.read?.number;
  const copy = (value, done) => navigator.clipboard?.writeText(value).then(() => say(t(done)), () => {});
  const linkInput = el('input', { type: 'text', readonly: true, value: link, dir: 'ltr', 'aria-label': t('cardLink'), 'data-focus': 'share-link', onfocus: event => event.target.select() });
  // The card's embed (#1789): a frame of its read-only view, a page of the Add-on served through the gate like every
  // other, at a fixed size, which a person pastes into another page.
  const embedLink = new URL(`${frameAt}/addon/c/${card.id}?embed`, location.origin).href;
  const embedCode = `<iframe src="${embedLink}" width="400" height="300" title="${String(card.name ?? '').replace(/[&<>"]/g, mark => `&#${mark.charCodeAt(0)};`)}"></iframe>`;
  const embedBox = el('input', { type: 'text', readonly: true, dir: 'ltr', 'aria-label': t('embedCode'), 'data-focus': 'share-embed', onfocus: event => event.target.select() });
  embedBox.value = embedCode;
  const copyField = (input, label, text, done) => el('div', { class: 'copy-field' }, input,
    el('button', { type: 'button', class: 'copy-icon', 'aria-label': label, 'data-focus': text, onclick: () => copy(done.value, done.said) }, icon('copy', 14)));
  const email = shared.read?.email;
  // Trello's Share and more…: Print and Export JSON as rows, the link with Show QR Code, the embed and the card's email, and
  // the card's number at its foot (#2357).
  return shell(t('shareCard'),
    el('button', { type: 'button', class: 'card-share-row', 'data-focus': 'print', text: t('printCard'), onclick: () => { held.popover = null; drawCard(); document.body.classList.remove('printing-board'); window.print(); } }),
    el('a', { class: 'card-share-row', href: `api/cards/${card.id}`, download: `card-${number ?? card.id}.json`, 'data-focus': 'export', text: t('exportJson') }),
    el('hr', { class: 'pop-sep' }),
    el('div', { class: 'field' }, el('span', { class: 'field-name', text: t('cardLink') }), copyField(linkInput, t('copyLink'), 'copy-link', { value: link, said: 'linkCopied' })),
    el('button', { type: 'button', class: 'link-button', 'data-focus': 'qr-toggle', 'aria-expanded': String(Boolean(shared.qr)), text: t(shared.qr ? 'hideQr' : 'showQr'),
      onclick: () => { shared.qr = !shared.qr; drawCard(); cardWindow.querySelector('[data-focus="qr-toggle"]')?.focus(); } }),
    shared.qr && qrCode(link),
    shared.qr && el('p', { class: 'pop-note', text: t('scanQr') }),
    el('div', { class: 'field' }, el('span', { class: 'field-name', text: t('embedCode') }), copyField(embedBox, t('copyEmbed'), 'copy-embed', { value: embedCode, said: 'embedCopied' })),
    email && el('label', { class: 'field' }, t('cardEmail'), el('input', { type: 'text', readonly: true, value: email, dir: 'ltr', 'data-focus': 'share-email', onfocus: event => event.target.select() })),
    email && el('p', { class: 'pop-note', text: t('cardEmailSaid') }),
    el('hr', { class: 'pop-sep' }),
    // Trello's footer: the card's number, and when it was added (#2940), in the reader's language, read with the card.
    (number != null || shared.read?.added) && el('p', { class: 'card-foot' }, number != null ? el('span', { text: t('cardNumber', String(number)) }) : null,
      shared.read?.added ? el('span', { class: 'card-added', text: t('cardAdded', when(shared.read.added)) }) : null));
}

// ---------- a Plan card's attachments, cover and stickers (#1375) ----------
// A Member attaches files by choosing, dragging or pasting them, and links with display text and a preview; images and
// PDFs open in the viewer in place, any other file is saved; an attachment is renamed, deleted or made the cover. A
// cover is an image attachment, an uploaded image (attached first) or a colour, half or full size. Stickers, gtmworks's
// own or the person's uploads, are placed on the card's front, moved there by dragging and turned from here.
// ---------- the open card's checklists (#1374) ----------
// A card's checklists, in their order, each with its title, its progress bar and its items. A Member adds one (empty,
// or with a copy of the items of another checklist of the board), renames it, reorders it (dragging its title, or
// Alt+↑ and Alt+↓) and deletes it; adds items (Enter adds one and keeps the composer open for the next), ticks,
// renames, reorders (dragging, or Alt+↑ and Alt+↓, into another checklist of the card too) and deletes them, gives one
// its own member and due date, and turns one into a card at the end of the card's list. Hiding a checklist's ticked
// items is the person's own choice, kept on this browser.
