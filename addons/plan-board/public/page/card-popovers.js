import { api, between, boardPage, el, qrCode, say, t } from './shared.js';
import { drawLocationPopover } from './map.js';
import { listOf, write } from './board.js';
import { draw } from './lists.js';
import { cardOf, cardWindow, closeCard, colourBlindSwitch, datesOf, drawCard, drawPlace, initials, localDate, localTime, placeByPosition, reminderWords, repeatWords, saveCard, saveDates, toggleLabel, toggleMember, zone } from './card.js';
import { labelText } from './activity-words.js';
import { chip } from './front-parts.js';
import { labelForm } from './labels.js';
import { drawAttachmentPopover, drawAttachPopover, drawCoverPopover, drawStickersPopover } from './attachments.js';
import { drawChecklistPopover } from './checklists.js';
import { held } from './state.js';

// The open card's popovers (#1372, #1379, #1701): its members, labels, dates, moving, copying, mirroring and making a
// card from a template, merging another into it, deleting it, and sharing it.
export function drawPopover(card, list) {
  const close = () => {
    const was = held.popover, about = held.popoverFor;
    held.popover = null; held.popoverFor = null; held.editing = null; drawCard();
    cardWindow.querySelector(about ? `[data-anchor="${was}:${about}"]` : `[data-focus="${was}"], [data-focus="${was}-action"]`)?.focus();
  };
  const shell = (title, ...body) => el('div', { class: 'popover', role: 'dialog', 'aria-label': title,
    onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } } },
  el('div', { class: 'popover-head' }, el('h3', { text: title }), el('button', { type: 'button', class: 'close', 'aria-label': t('close'), text: '×', onclick: close })), ...body);
  const searchBox = placeholder => {
    const input = el('input', { type: 'search', value: held.search, placeholder, 'aria-label': placeholder, dir: 'auto' });
    input.addEventListener('input', () => { held.search = input.value; drawCard(); });
    return input;
  };
  const matches = text => text.toLocaleLowerCase().includes(held.search.trim().toLocaleLowerCase());
  // A card's location (#1389), in its own area.
  if (held.popover === 'location') return drawLocationPopover(card, shell);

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
        label.id.startsWith('pending-') ? null : el('button', { type: 'button', class: 'edit', 'aria-label': t('editLabel', labelText(label)), text: '✎', onclick: () => { held.editing = { id: label.id, name: label.name, colour: label.colour }; drawCard(); cardWindow.querySelector('.popover input')?.focus(); } })))) : el('p', { class: 'empty', text: t('noMatches') }),
      el('button', { type: 'button', class: 'wide', text: t('createLabel'), onclick: () => { held.editing = { id: null, name: held.search.trim(), colour: 'green' }; drawCard(); cardWindow.querySelector('.popover input')?.focus(); } }),
      colourBlindSwitch());
  }
  if (held.popover === 'labels' && held.editing) {
    const back = () => { held.editing = null; drawCard(); cardWindow.querySelector('.popover input')?.focus(); };
    return shell(held.editing.id ? t('editLabelTitle') : t('createLabelTitle'), ...labelForm(held.editing, {
      redraw: drawCard, root: () => cardWindow, back,
      // A label made here is put on the card as one of its changes, so an answer to an earlier change does not take
      // it off the page.
      made: label => { card.labels.push(label.id); saveCard(card, '/labels', 'POST', () => ({ label: label.id }), { draw: false }); } }));
  }
  if (held.popover === 'dates') return drawDatesPopover(card, close);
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
      const position = () => between(chosen.before?.position, chosen.after?.position);
      if (chosen.board !== held.board.id) {
        from.cards.splice(from.cards.indexOf(moving), 1);
        held.popover = null;
        closeCard();
        draw();
        write('PATCH', () => `cards/${moving.id}`, () => ({ board: chosen.board, list: chosen.list.id, position: position() }))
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
      write('PATCH', () => `cards/${moving.id}`, () => ({ list: target.id, position: position() }))
        .then(made => { if (made) moving.position = made.position; });
      cardWindow.querySelector('.card-list, [data-focus="move-action"]')?.focus();
    };
    return shell(t('moveCard'), ...place.fields, el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('move'), onclick: move })));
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
    const parts = [['checklists', t('keepChecklists', String((card.checklists ?? []).length))],
      ['labels', t('keepLabels', String(card.labels.length))], ['members', t('keepMembers', String(card.members.length))],
      ['attachments', t('keepAttachments', String((card.attachments ?? []).length))], ['comments', t('keepComments', String(card.comments ?? 0))],
      ['stickers', t('keepStickers', String((card.stickers ?? []).length))]]
      .map(([part, text]) => ({ part, box: el('input', { type: 'checkbox', checked: true, 'data-focus': `keep-${part}` }), text }));
    const place = drawPlace(card, list, 'copy');
    const go = () => {
      if (sending) return;
      const named = name.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
      if (!named) return name.focus();
      const chosen = place.chosen();
      if (!chosen) return;
      const keep = parts.filter(one => one.box.checked).map(one => one.part);
      sending = true;
      write('POST', () => `cards/${card.id}/copy`, () => ({ name: named, board: chosen.board, list: chosen.list.id, position: between(chosen.before?.position, chosen.after?.position), keep, ...(request ? { request } : {}) }))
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
      el('fieldset', {}, el('legend', { text: t('keep') }), parts.map(one => el('label', { class: 'switch' }, one.box, one.text))),
      el('p', { class: 'field-name', text: t('copyTo') }), ...place.fields,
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
      write('POST', () => `cards/${card.id}/mirror`, () => ({ board: chosen.board, list: chosen.list.id, position: between(chosen.before?.position, chosen.after?.position) }))
        .then(made => {
          if (!made) return;
          const into = chosen.board === held.board.id && listOf(chosen.list.id);
          if (into && !cardOf(made.id)) { const mirror = { ...made }; delete mirror.spreadOut; placeByPosition(into, mirror); draw(); }
          say(t('mirroredTo', chosen.boardName));
        });
    };
    return shell(t('mirrorCard'), el('p', { class: 'hint', text: t('mirrorSaid') }), ...place.fields,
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
  held.board.archivedCards = held.board.archivedCards.filter(one => one !== card);
  held.popover = null;
  closeCard();
  draw();
  write('DELETE', () => `cards/${card.id}`).then(made => { if (made) say(t('cardDeleted')); });
}

// What Share shows (#1379): the card's number and, once the install receives email, its own address, read from its
// export when Share opens; its link, and a QR code of it drawn by the Add-on (qr.mjs).
let shared = null;
const frameAt = boardPage.dataset.frame;
function drawCardShare(card, shell) {
  const link = new URL(`${frameAt}/c/${card.id}`, location.origin).href;
  if (shared?.id !== card.id) {
    shared = { id: card.id, read: null };
    api('GET', `cards/${card.id}`).then(read => { if (shared?.id === card.id) { shared.read = read; if (held.popover === 'share' && held.opened === card.id) drawCard(); } }, () => {});
  }
  const number = card.number ?? shared.read?.number;
  const copy = (value, done) => navigator.clipboard?.writeText(value).then(() => say(t(done)), () => {});
  const linkInput = el('input', { type: 'text', readonly: true, value: link, dir: 'ltr', 'aria-label': t('cardLink'), 'data-focus': 'share-link', onfocus: event => event.target.select() });
  // The card's embed (#1789): a frame of its read-only view, a page of the Add-on served through the gate like every
  // other, at a fixed size, which a person pastes into another page.
  const embedLink = new URL(`${frameAt}/addon/c/${card.id}?embed`, location.origin).href;
  const embedCode = `<iframe src="${embedLink}" width="400" height="300" title="${String(card.name ?? '').replace(/[&<>"]/g, mark => `&#${mark.charCodeAt(0)};`)}"></iframe>`;
  const embedBox = el('textarea', { rows: '3', readonly: true, dir: 'ltr', 'aria-label': t('embedCode'), 'data-focus': 'share-embed', onfocus: event => event.target.select() });
  embedBox.value = embedCode;
  const qr = qrCode(link);
  const email = shared.read?.email;
  return shell(t('shareCard'),
    el('div', { class: 'row' },
      el('button', { type: 'button', 'data-focus': 'print', text: t('printCard'), onclick: () => { held.popover = null; drawCard(); document.body.classList.remove('printing-board'); window.print(); } }),
      el('a', { class: 'button secondary', href: `api/cards/${card.id}`, download: `card-${number ?? card.id}.json`, 'data-focus': 'export', text: t('exportJson') })),
    el('label', { class: 'field' }, t('cardLink'), linkInput),
    el('button', { type: 'button', 'data-focus': 'copy-link', text: t('copyLink'), onclick: () => copy(link, 'linkCopied') }),
    el('label', { class: 'field' }, t('embedCode'), embedBox),
    el('button', { type: 'button', 'data-focus': 'copy-embed', text: t('copyEmbed'), onclick: () => copy(embedCode, 'embedCopied') }),
    qr,
    number != null && el('p', { class: 'card-number', text: t('cardNumber', String(number)) }),
    email && el('label', { class: 'field' }, t('cardEmail'), el('input', { type: 'text', readonly: true, value: email, dir: 'ltr', 'data-focus': 'share-email', onfocus: event => event.target.select() })),
    email && el('p', { class: 'hint', text: t('cardEmailSaid') }));
}

// ---------- a Plan card's attachments, cover and stickers (#1375) ----------
// A Member attaches files by choosing, dragging or pasting them, and links with display text and a preview; images and
// PDFs open in the viewer in place, any other file is saved; an attachment is renamed, deleted or made the cover. A
// cover is an image attachment, an uploaded image (attached first) or a colour, half or full size. Stickers, gtmworks's
// own or the person's uploads, are placed on the card's front, moved there by dragging and turned from here.
function drawDatesPopover(card, close) {
  const shownCard = card;
  // The due date the form shows: the occurrence a save is made for (#1881).
  const seenDue = card.due;
  held.datesShown = datesOf(card);
  const now = new Date();
  const due = card.due ? new Date(card.due) : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12, 0);
  const start = card.start ? new Date(card.start) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOn = el('input', { type: 'checkbox', checked: Boolean(card.start), 'aria-label': t('startDate') });
  const startDay = el('input', { type: 'date', value: localDate(start), 'aria-label': t('startDateDay'), disabled: !card.start });
  const dueOn = el('input', { type: 'checkbox', checked: Boolean(card.due), 'aria-label': t('dueDate') });
  const dueDay = el('input', { type: 'date', value: localDate(due), 'aria-label': t('dueDateDay'), disabled: !card.due });
  const dueTime = el('input', { type: 'time', value: localTime(due), 'aria-label': t('dueDateTime'), disabled: !card.due });
  const repeat = el('select', { 'aria-label': t('repeat'), disabled: !card.due }, el('option', { value: '', text: t('repeatNever') }),
    Object.entries(repeatWords).map(([value, text]) => el('option', { value, text, selected: card.repeat === value })));
  const reminder = el('select', { 'aria-label': t('setReminder'), disabled: !card.due }, el('option', { value: '', text: t('reminderNone') }),
    Object.entries(reminderWords).map(([value, text]) => el('option', { value, text, selected: card.reminder === Number(value) })));
  startOn.addEventListener('change', () => { startDay.disabled = !startOn.checked; });
  dueOn.addEventListener('change', () => { for (const field of [dueDay, dueTime, repeat, reminder]) field.disabled = !dueOn.checked; });
  const error = el('p', { class: 'error', role: 'alert' });
  const save = (dates) => {
    if (dates.start && dates.due && dates.start > dates.due) { error.textContent = t('startAfterDue'); return; }
    // The card as the page has it now: a board read again while the form was open has a new one in its place.
    const card = cardOf(shownCard.id)?.card;
    if (!card) return close();
    Object.assign(card, { start: dates.start, due: dates.due, repeat: dates.repeat, reminder: dates.reminder });
    if (!dates.due) card.complete = false;
    held.popover = null;
    saveDates(card, { ...dates, zone }, seenDue);
    cardWindow.querySelector('[data-focus="dates-action"]')?.focus();
  };
  // A date whose controls were left as they were keeps the instant it has, so saving from another time zone (or in
  // the hour a clock reads twice) moves nothing; one set or changed is read on this browser's clock.
  const shown = { startDay: startDay.value, dueDay: dueDay.value, dueTime: dueTime.value };
  const asked = () => {
    const dueAt = !dueOn.checked || !dueDay.value ? null
      : card.due && dueDay.value === shown.dueDay && dueTime.value === shown.dueTime ? card.due
        : new Date(`${dueDay.value}T${dueTime.value || '12:00'}`).toISOString();
    return {
      start: !startOn.checked || !startDay.value ? null
        : card.start && startDay.value === shown.startDay ? card.start : new Date(`${startDay.value}T00:00`).toISOString(),
      due: dueAt,
      repeat: dueAt && repeat.value ? repeat.value : null,
      reminder: dueAt && reminder.value !== '' ? Number(reminder.value) : null,
    };
  };
  return el('div', { class: 'popover', role: 'dialog', 'aria-label': t('dates'),
    onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } } },
  el('div', { class: 'popover-head' }, el('h3', { text: t('dates') }), el('button', { type: 'button', class: 'close', 'aria-label': t('close'), text: '×', onclick: close })),
  el('fieldset', {}, el('legend', { text: t('startDate') }), el('div', { class: 'row' }, startOn, startDay)),
  el('fieldset', {}, el('legend', { text: t('dueDate') }), el('div', { class: 'row' }, dueOn, dueDay, dueTime)),
  el('label', { class: 'field' }, t('repeat'), repeat),
  el('label', { class: 'field' }, t('setReminder'), reminder),
  el('p', { class: 'hint', text: t('reminderHint') }),
  error,
  el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('save'), onclick: () => save(asked()) }),
    el('button', { type: 'button', text: t('remove'), onclick: () => save({ start: null, due: null, repeat: null, reminder: null }) })));
}

// ---------- the open card's checklists (#1374) ----------
// A card's checklists, in their order, each with its title, its progress bar and its items. A Member adds one (empty,
// or with a copy of the items of another checklist of the board), renames it, reorders it (dragging its title, or
// Alt+↑ and Alt+↓) and deletes it; adds items (Enter adds one and keeps the composer open for the next), ticks,
// renames, reorders (dragging, or Alt+↑ and Alt+↓, into another checklist of the card too) and deletes them, gives one
// its own member and due date, and turns one into a card at the end of the card's list. Hiding a checklist's ticked
// items is the person's own choice, kept on this browser.
