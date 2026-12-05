// The Plan board's page script (#1366, #1368): the Company's boards and making one, a board's lists and Plan cards, every
// write of them through the Add-on's API (behind gtmworks's gate like every request of the Add-on), its live socket and
// its keyboard shortcut.
//
// Every change anyone makes reaches everyone on the board as it happens (#1369): the board's socket carries each one once
// it is saved and in the board's activity, and the page puts it on the board. The page reads the board after its socket
// says hello, so it holds the board up to a change and takes every later one from the socket. A socket that drops is
// opened again and the board read again, so nothing made meanwhile is missed; one the gate closed because the person's
// Role, membership or session ended stays closed, as the gate refuses another or tells another Role.
//
// The board, as a person uses it (spec #1365, lines 25, 26, 30, 31): a list is added at the end, renamed in place,
// dragged by its head into a new order, archived from its menu and restored from Archived items; a Plan card is added at
// the end of a list or, from the list's menu, at its top, Enter adding it and keeping the composer open for the next;
// a card is dragged within its list or to another, and lands at the position between its new neighbours; the board
// scrolls sideways with Shift and the wheel, and by dragging its background.
(() => {
  const words = JSON.parse(document.getElementById('words')?.textContent || '{}');
  const t = (name, ...values) => (words[name] ?? name).replace(/\{(\d+)\}/g, (_, index) => values[Number(index)] ?? '');
  const canChange = document.body.dataset.canChange === 'true';
  const rtl = document.documentElement.dir === 'rtl';
  // Where a list or a Plan card stands, as the Add-on's store puts it (store.mjs): the first at 2^47, one at the end 16384 on.
  const origin = 2 ** 47, step = 16384;
  const status = document.getElementById('status');
  const say = text => { if (status) status.textContent = text; };
  // This page's own name, chosen at random as it opens and sent with each write, so it knows its own changes when they
  // come back on its socket.
  const pageId = [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');

  /** How long to wait before trying again, after `tries` tries: at once nearly, then 1 s, 2 s, 4 s… up to 15 s. */
  const later = tries => tries === 0 ? 200 : Math.min(1000 * 2 ** (tries - 1), 15000);

  /** The Add-on's API, under the gate's address (the page's base). */
  async function api(method, path, body) {
    const answer = await fetch(new URL(`api/${path}`, document.baseURI), {
      method, headers: body ? { 'Content-Type': 'application/json', 'X-Plan-Board-Page': pageId } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin',
    });
    const read = await answer.json().catch(() => ({}));
    if (!answer.ok) throw Object.assign(new Error(read.error || String(answer.status)), { status: answer.status, reason: read.error });
    return read;
  }
  /** An element with its attributes and children; text is always set as text. */
  function el(tag, attributes = {}, ...children) {
    const made = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (value === undefined || value === null || value === false) continue;
      if (name === 'text') made.textContent = value;
      else if (name.startsWith('on')) made.addEventListener(name.slice(2), value);
      else made.setAttribute(name, value === true ? '' : value);
    }
    for (const child of children.flat()) if (child) made.append(child);
    return made;
  }
  /** The position between two neighbours' positions (either may be missing). */
  const between = (before, after) => before !== undefined && after !== undefined ? (before + after) / 2
    : before !== undefined ? before + step : after !== undefined ? after / 2 : origin;
  const failedWith = error => t(error?.reason === 'nameTooLong' ? 'nameTooLong' : error?.reason === 'nameMissing' ? 'nameMissing' : 'saveFailed');

  // ---------- one board ----------
  const boardPage = document.getElementById('board');
  const canvas = document.getElementById('canvas');
  if (boardPage && canvas) {
    const boardId = boardPage.dataset.board;
    /** @type {{id:string,name:string,lists:any[],archivedLists:any[]}|null} */
    let board = null;
    // What is open on the board: the card composer (its list and where it adds), the list composer, the list whose
    // name is being changed, the list whose menu is open, and Archived items.
    let composer = null, draft = '', addingList = false, listDraft = '', renaming = null, menu = null, archivedOpen = false;
    let dragged = false, dragging = false;
    const listOf = id => board.lists.find(list => list.id === id);

    /**
     * The board as the store holds it, up to its change `lastChange`; asked while a read is on its way, it is read again
     * once that one is back, as the first may have been read before something it must hold.
     */
    let loading = false, loadAgain = false, lastChange = 0;
    // A read that failed is tried again, at once and then less often; until one is back, others' changes wait (the board
    // shown may be missing some made before them).
    let readTries = 0, readAgain = 0, behind = false;
    const busy = () => dragging || renaming !== null;
    const load = () => {
      clearTimeout(readAgain);
      if (loading) { loadAgain = true; return; }
      // A drag or a rename under way keeps the board it started on: the board is read once it ends (idle). A write of
      // this page's waiting may be missing from a read now: the board is read once it is saved (write).
      if (busy() || waiting > 0) { stale = true; return; }
      loading = true;
      const writesBefore = writesMade;
      api('GET', `boards/${boardId}`).then(read => {
        if (busy()) { stale = true; return; }
        // A write made on the page while the board was read may be missing from what was read: the page keeps its own
        // board, and reads it again once that write is saved (its own change comes back marked as its own, not applied).
        if (writesMade !== writesBefore) { if (waiting > 0) stale = true; else loadAgain = true; return; }
        board = read;
        lastChange = read.lastChange ?? 0;
        // Every write of this page is saved and in what was read.
        ownOnItsWay = 0;
        readTries = 0;
        if (behind) { behind = false; say(canChange ? '' : t('readOnly')); }
        if (composer && !listOf(composer.list)) composer = null;
        draw();
      }, error => {
        // A board deleted, or no longer the person's to see, is not read again.
        if (error.status === 404 || error.status === 403) {
          board = null;
          canvas.replaceChildren(el('p', { class: 'empty', text: t(error.status === 404 ? 'boardMissing' : 'loadFailed') }));
          return;
        }
        // The board read last stays shown, and is read again.
        if (board) say(t('loadFailed'));
        else canvas.replaceChildren(el('p', { class: 'empty', text: t('loadFailed') }));
        behind = true;
        // Every change that came meanwhile was saved before the next read begins, which holds it.
        inbox.length = 0;
        readAgain = setTimeout(load, later(readTries++));
      }).finally(() => {
        loading = false;
        if (loadAgain) { loadAgain = false; load(); } else drain();
      });
    };
    /** The board read again: now, or once every write of this page waiting is saved, so none of them is dropped. */
    const refresh = () => { if (waiting === 0) load(); else stale = true; };
    /** A drag or a rename ended: the board read again if it was asked for meanwhile, and others' changes put on it. */
    const idle = () => { if (stale && waiting === 0) { stale = false; load(); } else drain(); };
    /**
     * A write: the board is drawn as it will be, then the API is asked, one write after another in the order they were
     * made, so a list or a Plan card just added has its id before the next write names it (its path and body are read
     * when its turn comes). When the store spread a list's neighbours out again, their new positions come with the answer
     * and are put on the page. After a refusal the board is read again, once no write waits any more, so nothing added
     * on the page meanwhile is dropped from it.
     */
    let writes = Promise.resolve(), waiting = 0, stale = false, writesMade = 0;
    // This page's writes saved whose change has not come back on its socket yet: a change of someone else's that comes
    // before it was made before it, and put on the page it could undo it there, so the board is read again instead.
    let ownOnItsWay = 0;
    /** The lists whose move is still waiting, and how many of their moves wait. */
    const moving = new Map();
    const write = (method, path, body) => {
      waiting++;
      writesMade++;
      const run = writes.then(async () => {
        try {
          const made = await api(method, typeof path === 'function' ? path() : path, typeof body === 'function' ? body() : body);
          ownOnItsWay++;
          if (made?.spreadOut) placed(made.spreadOut);
          return made;
        }
        catch (error) { say(failedWith(error)); stale = true; return null; }
        finally { if (--waiting === 0 && stale) { stale = false; await load(); } }
      });
      writes = run.then(() => {}, () => {});
      return run;
    };
    /** Where the store put each list or Plan card it spread out. */
    const placed = moved => {
      const at = new Map(moved.map(one => [one.id, one.position]));
      for (const list of [...board.lists, ...board.archivedLists]) {
        if (at.has(list.id)) list.position = at.get(list.id);
        for (const card of list.cards ?? []) if (at.has(card.id)) card.position = at.get(card.id);
      }
    };

    // ---------- everyone's changes, as they happen ----------
    /**
     * The changes the socket brought that are not on the page yet, in the order they were made. They are put on the
     * board while nothing of this page's own is under way: a write of its own waiting means the board is read again once
     * it is saved (so neither undoes the other on the page), and a drag or a rename in progress takes them when it ends.
     */
    const inbox = [], largestInbox = 1000;
    const received = message => {
      if (!(message.id > lastChange)) return;
      // Waiting to read the board again after a read failed: that read will hold this change.
      if (behind && !loading) return;
      // Too many waiting (behind a slow read, a drag, a rename or this page's own writes): they are let go, and the
      // board read again once nothing holds it, a read that holds them all.
      if (inbox.length >= largestInbox) {
        inbox.length = 0;
        if (loading) loadAgain = true; else if (busy() || waiting > 0) stale = true; else load();
        return;
      }
      inbox.push(message);
      drain();
    };
    function drain() {
      if (!board || loading || behind || busy()) return;
      let changed = false;
      while (inbox.length) {
        const message = inbox.shift();
        if (!(message.id > lastChange)) continue;
        lastChange = message.id;
        // This page's own change is on it already.
        if (message.own) { ownOnItsWay--; continue; }
        if (waiting > 0) { stale = true; continue; }
        if (ownOnItsWay > 0) { inbox.length = 0; refresh(); return; }
        if (!apply(message)) { inbox.length = 0; refresh(); return; }
        changed = true;
      }
      if (changed) draw();
    }
    const byPosition = (one, other) => one.position - other.position;
    /**
     * One change of someone else's put on the board, as the store made it; false when the page cannot (a list restored
     * comes back with Plan cards the page does not hold, or a change it does not know), and the board is read again.
     */
    function apply({ entry, spreadOut }) {
      const after = entry.after ?? {};
      const anyList = id => listOf(id) ?? board.archivedLists.find(list => list.id === id);
      const cardOf = id => {
        for (const list of board.lists) { const card = list.cards.find(one => one.id === id); if (card) return { list, card }; }
        return null;
      };
      switch (entry.kind) {
        case 'board.created': break;
        case 'list.created':
          if (!anyList(entry.list)) board.lists.push({ id: entry.list, name: after.name, position: after.position, archivedAt: null, cards: [] });
          break;
        case 'list.renamed': { const list = anyList(entry.list); if (!list) return false; list.name = after.name; break; }
        case 'list.moved': { const list = anyList(entry.list); if (!list) return false; list.position = after.position; break; }
        case 'list.archived': {
          const list = listOf(entry.list);
          if (!list) return false;
          board.lists.splice(board.lists.indexOf(list), 1);
          list.archivedAt = entry.at;
          board.archivedLists.push(list);
          if (composer?.list === list.id) composer = null;
          if (menu === list.id) menu = null;
          break;
        }
        case 'card.created': {
          const list = listOf(after.list);
          if (!list) return false;
          if (!cardOf(entry.card)) list.cards.push({ id: entry.card, list: list.id, name: after.name, position: after.position });
          break;
        }
        case 'card.moved': {
          const found = cardOf(entry.card), to = listOf(after.list);
          if (!found || !to) return false;
          found.list.cards.splice(found.list.cards.indexOf(found.card), 1);
          Object.assign(found.card, { list: to.id, position: after.position });
          to.cards.push(found.card);
          break;
        }
        case 'card.renamed': { const found = cardOf(entry.card); if (!found) return false; found.card.name = after.name; break; }
        // Who is on the board, its visibility, its invite link and requests to join (#1370): nothing of the canvas
        // changes; the visibility shown and an open Share dialog follow.
        case 'board.visibility': if (!savingVisibility) { visibility = after.visibility; drawVisibility(); } break;
        case 'member.added': case 'member.role': case 'member.removed': case 'member.left': case 'member.joined':
        case 'link.made': case 'link.deleted': case 'join.asked': case 'join.declined':
          if (shareOpen) readPeople();
          break;
        default: return false;
      }
      if (spreadOut) placed(spreadOut);
      board.lists.sort(byPosition);
      board.archivedLists.sort(byPosition);
      for (const list of board.lists) list.cards.sort(byPosition);
      // A composer below a Plan card that went to another list stays open at the end of its own.
      if (composer && composer.after !== 'end' && composer.after !== null && !listOf(composer.list)?.cards.some(card => card.id === composer.after)) composer.after = 'end';
      return true;
    }

    let pending = 0;
    /**
     * A list or a Plan card added on the page gets its id and its position once saved, here and on the page. Nothing
     * else: a change made to it meanwhile (a rename, an archive) is already on the page and queued after this, so the
     * answer must not undo it.
     *
     * The page keeps the order of lists and Plan cards by where they stand in its arrays; `position` is only ever what
     * the store saved. A write works out the number it sends from its neighbours' saved positions when its turn comes,
     * so a move made later on the page never shifts one queued before it.
     */
    const saved = (item, made, attribute) => {
      const was = item.id;
      item.id = made.id;
      item.position = made.position;
      for (const name of attribute === 'card' ? ['data-card'] : ['data-list', 'data-cards']) {
        for (const element of canvas.querySelectorAll(`[${name}="${was}"]`)) element.setAttribute(name, made.id);
      }
      if (composer?.after === was) composer.after = made.id;
      if (composer?.list === was) composer.list = made.id;
    };

    function draw(focus) {
      // Typing in a composer goes on in the one drawn in its place, where the caret was.
      const typing = focus === undefined && document.activeElement?.matches?.('.add-list input, .composer textarea') ? document.activeElement : null;
      focus ??= document.activeElement?.closest?.('.add-list input') ? '.add-list input' : document.activeElement?.closest?.('.composer textarea') ? '.composer textarea' : undefined;
      const kept = new Map([...canvas.querySelectorAll('[data-cards]')].map(cards => [cards.dataset.cards, cards.scrollTop]));
      const lists = el('ol', { class: 'lists', 'aria-label': t('lists') }, board.lists.map(drawList));
      if (canChange) lists.append(drawAddList());
      canvas.replaceChildren(lists);
      for (const cards of canvas.querySelectorAll('[data-cards]')) cards.scrollTop = kept.get(cards.dataset.cards) ?? 0;
      drawArchived();
      if (focus) canvas.querySelector(focus)?.focus();
      if (typing) canvas.querySelector(focus)?.setSelectionRange(typing.selectionStart, typing.selectionEnd, typing.selectionDirection);
    }

    function drawList(list) {
      const head = el('div', { class: 'list-head' });
      if (renaming === list.id) {
        const input = el('input', { type: 'text', class: 'list-name-input', value: list.name, maxlength: '512', 'aria-label': t('listName') });
        let done = false;
        const finish = keep => {
          if (done) return;
          done = true;
          renaming = null;
          const name = input.value.trim();
          if (keep && name && name !== list.name) {
            const before = list.name;
            list.name = name;
            write('PATCH', () => `lists/${list.id}`, { name }).then(changed => { if (!changed) list.name = before; });
          }
          // Others' changes held while the name was being changed.
          queueMicrotask(idle);
        };
        input.addEventListener('keydown', event => {
          if (event.key === 'Enter') { event.preventDefault(); finish(true); draw(`[data-list="${list.id}"] .list-name`); }
          else if (event.key === 'Escape') { event.preventDefault(); finish(false); draw(`[data-list="${list.id}"] .list-name`); }
        });
        // Leaving the name for another control puts the name back in place there and nothing else: the control pressed
        // stays, so its press still does what it does.
        input.addEventListener('blur', () => {
          if (done) return;
          finish(true);
          head.replaceChildren(...headOf(list));
          item.setAttribute('aria-label', list.name);
          cards.setAttribute('aria-label', t('cardsIn', list.name));
        });
        head.append(input);
        queueMicrotask(() => { input.focus(); input.select(); });
      } else head.append(...headOf(list));
      const item = el('li', { class: 'list', 'data-list': list.id, 'aria-label': list.name }, head);
      if (menu === list.id) {
        item.append(el('div', { class: 'list-menu', role: 'menu', 'aria-label': t('listActions', list.name), onkeydown: event => { if (event.key === 'Escape') { menu = null; draw(`[data-list="${list.id}"] .list-menu-button`); } } },
          el('button', { type: 'button', role: 'menuitem', text: t('menuAddCard'), onclick: () => { menu = null; openComposer(list.id, null); } }),
          el('button', { type: 'button', role: 'menuitem', text: t('archiveList'), onclick: () => archiveList(list, true) })));
      }
      // The board's names are the people's own words, each read in its own direction, whichever way the page reads.
      const cards = el('ol', { class: 'cards', 'data-cards': list.id, 'aria-label': t('cardsIn', list.name) });
      if (composer?.list === list.id && composer.after === null) cards.append(drawComposer(list));
      for (const card of list.cards) {
        cards.append(el('li', { class: 'card', 'data-card': card.id, dir: 'auto', text: card.name }));
        if (composer?.list === list.id && composer.after === card.id) cards.append(drawComposer(list));
      }
      item.append(cards);
      if (composer?.list === list.id && composer.after === 'end') item.append(drawComposer(list));
      else if (canChange) item.append(el('button', { type: 'button', class: 'add-card', text: `+ ${t('addCard')}`, onclick: () => openComposer(list.id, 'end') }));
      if (canChange) head.addEventListener('pointerdown', event => startDrag(event, item, 'list'));
      if (canChange) for (const card of cards.querySelectorAll('.card')) card.addEventListener('pointerdown', event => startDrag(event, card, 'card'));
      return item;
    }

    /** A list's head: its name, which a Member presses to rename it, and its menu's button. */
    function headOf(list) {
      const name = el('h2', { dir: 'auto' }, canChange
        ? el('button', { type: 'button', class: 'list-name', text: list.name, 'aria-label': t('renameList', list.name), onclick: () => { if (dragged) return; renaming = list.id; menu = null; draw(); } })
        : el('span', { class: 'list-name', text: list.name }));
      if (!canChange) return [name];
      return [name, el('button', { type: 'button', class: 'list-menu-button', 'aria-label': t('listActions', list.name), 'aria-expanded': menu === list.id ? 'true' : 'false', text: '⋯',
        onclick: () => { menu = menu === list.id ? null : list.id; draw(menu ? `[data-list="${list.id}"] .list-menu button` : `[data-list="${list.id}"] .list-menu-button`); } })];
    }

    function openComposer(listId, after) {
      composer = { list: listId, after };
      draft = '';
      addingList = false;
      draw('.composer textarea');
    }
    function drawComposer(list) {
      const text = el('textarea', { rows: '2', maxlength: '16384', 'aria-label': t('cardName'), placeholder: t('enterCardName') });
      text.value = draft;
      text.addEventListener('input', () => { draft = text.value; });
      // The card is on the board at once, where the API will put it, and the composer stays open below it for the next.
      const add = () => {
        const name = text.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
        if (!name) return text.focus();
        const at = composer.after;
        const index = at === 'end' ? list.cards.length : at === null ? 0 : list.cards.findIndex(card => card.id === at) + 1;
        const previous = list.cards[index - 1], next = list.cards[index];
        const card = { id: `pending-${++pending}`, list: list.id, name };
        list.cards.splice(index, 0, card);
        if (at !== 'end') composer.after = card.id;
        draft = '';
        draw('.composer textarea');
        write('POST', () => `lists/${list.id}/cards`, () => at === 'end' ? { name, at: 'end' } : at === null ? { name, at: 'top' } : { name, position: between(previous?.position, next?.position) })
          .then(made => { if (made) saved(card, made, 'card'); });
      };
      const close = () => { composer = null; draft = ''; draw(`[data-list="${list.id}"] .add-card`); };
      text.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); add(); }
        else if (event.key === 'Escape') { event.preventDefault(); close(); }
      });
      return el(composer.after === 'end' ? 'div' : 'li', { class: 'composer' }, text,
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('addCardButton'), onclick: add }),
          el('button', { type: 'button', class: 'close', 'aria-label': t('cancel'), text: '×', onclick: close })));
    }

    function drawAddList() {
      if (!addingList) return el('li', { class: 'add-list' }, el('button', { type: 'button', class: 'add-list-button', text: `+ ${t(board.lists.length ? 'addAnotherList' : 'addList')}`,
        onclick: () => { addingList = true; composer = null; draw('.add-list input'); } }));
      const input = el('input', { type: 'text', maxlength: '512', 'aria-label': t('listName'), placeholder: t('enterListName'), value: listDraft });
      input.addEventListener('input', () => { listDraft = input.value; });
      const add = () => {
        const name = input.value.trim();
        if (!name) return input.focus();
        listDraft = '';
        // The store puts it after every list of the board, and says where.
        const list = { id: `pending-${++pending}`, name, archivedAt: null, cards: [] };
        board.lists.push(list);
        draw('.add-list input');
        write('POST', `boards/${board.id}/lists`, { name }).then(made => { if (made) saved(list, { ...made, cards: list.cards }, 'list'); });
      };
      const close = () => { addingList = false; listDraft = ''; draw('.add-list-button'); };
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); add(); }
        else if (event.key === 'Escape') { event.preventDefault(); close(); }
      });
      return el('li', { class: 'add-list composer' }, input,
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('addListButton'), onclick: add }),
          el('button', { type: 'button', class: 'close', 'aria-label': t('cancel'), text: '×', onclick: close })));
    }

    async function archiveList(list, archived) {
      menu = null;
      const from = archived ? board.lists : board.archivedLists, to = archived ? board.archivedLists : board.lists;
      from.splice(from.indexOf(list), 1);
      // The same object moves, so a list still being saved gets its id in Archived items too.
      list.archivedAt = archived ? new Date().toISOString() : null;
      if (!archived) list.cards ??= [];
      to.push(list);
      // A restored list goes back where its saved position puts it among the lists whose own place is saved; a list
      // whose move still waits is left out, as its saved position is not yet where the page shows it. Its turn places it
      // again, once every move before it is saved.
      const restore = () => {
        const was = board.lists.indexOf(list);
        board.lists.splice(was, 1);
        const index = board.lists.findIndex(one => !moving.has(one) && one.position != null && one.position > list.position);
        board.lists.splice(index === -1 ? board.lists.length : index, 0, list);
        return board.lists.indexOf(list) !== was;
      };
      if (!archived) restore();
      draw();
      const changed = await write('PATCH', () => {
        if (!archived && board.lists.includes(list) && restore()) draw();
        return `lists/${list.id}`;
      }, { archived });
      // A restored list comes back with its Plan cards, read again once no write waits.
      if (changed && !archived) { if (waiting === 0) await load(); else stale = true; }
    }

    // Archived items: the board's archived lists, each restored to its place.
    const archivedButton = el('button', { type: 'button', class: 'archived-button', 'aria-expanded': 'false', 'aria-controls': 'archived', text: t('archivedItems'),
      onclick: () => { archivedOpen = !archivedOpen; drawArchived(); if (archivedOpen) document.querySelector('#archived button, #archived h2')?.focus(); } });
    const archived = el('aside', { class: 'archived', id: 'archived', 'aria-labelledby': 'archived-title', hidden: true });
    boardPage.querySelector('.board-head').append(archivedButton);
    boardPage.append(archived);
    function drawArchived() {
      archivedButton.setAttribute('aria-expanded', String(archivedOpen));
      archived.hidden = !archivedOpen;
      if (!archivedOpen || !board) return;
      const items = board.archivedLists.map(list => el('li', {}, el('span', { dir: 'auto', text: list.name }),
        canChange && el('button', { type: 'button', text: t('restore'), 'aria-label': t('restoreList', list.name), onclick: () => archiveList(list, false) })));
      archived.replaceChildren(el('h2', { id: 'archived-title', tabindex: '-1', text: t('archivedLists') }),
        items.length ? el('ul', {}, items) : el('p', { class: 'empty', text: t('noArchivedLists') }),
        el('button', { type: 'button', text: t('close'), onclick: () => { archivedOpen = false; drawArchived(); archivedButton.focus(); } }));
    }

    // ---------- dragging a list or a Plan card ----------
    function startDrag(event, source, kind) {
      if (event.button !== 0 || event.pointerType === 'touch') return;
      if (kind === 'list' && event.target.closest('input, .list-menu-button')) return;
      const startX = event.clientX, startY = event.clientY;
      let ghost = null, offsetX = 0, offsetY = 0;
      const begin = () => {
        const box = source.getBoundingClientRect();
        offsetX = startX - box.left; offsetY = startY - box.top;
        ghost = source.cloneNode(true);
        ghost.classList.add('ghost');
        ghost.removeAttribute('data-list'); ghost.removeAttribute('data-card');
        ghost.style.width = `${box.width}px`;
        if (kind === 'list') ghost.style.height = `${box.height}px`;
        document.body.append(ghost);
        source.classList.add('is-drag-src');
        document.body.classList.add('dragging');
        dragging = true;
      };
      const move = moved => {
        if (!ghost) {
          if (Math.hypot(moved.clientX - startX, moved.clientY - startY) < 5) return;
          // The board was drawn again since the press (someone else's change): the press drags nothing.
          if (!source.isConnected) return end(moved);
          begin();
        }
        ghost.style.transform = `translate(${moved.clientX - offsetX}px, ${moved.clientY - offsetY}px) rotate(2deg)`;
        if (kind === 'card') placeCard(moved.clientX, moved.clientY); else placeList(moved.clientX);
      };
      const placeCard = (x, y) => {
        const target = [...canvas.querySelectorAll('.list')].find(list => { const box = list.getBoundingClientRect(); return x >= box.left && x <= box.right; });
        const cards = target?.querySelector('[data-cards]');
        if (!cards) return;
        const next = [...cards.querySelectorAll('.card')].find(card => card !== source && card.getBoundingClientRect().top + card.offsetHeight / 2 > y);
        if (next) cards.insertBefore(source, next); else cards.append(source);
      };
      const placeList = x => {
        const lists = source.parentElement;
        const next = [...lists.querySelectorAll(':scope > .list')].find(list => {
          if (list === source) return false;
          const box = list.getBoundingClientRect(), middle = box.left + box.width / 2;
          return rtl ? x > middle : x < middle;
        });
        lists.insertBefore(source, next ?? lists.querySelector(':scope > .add-list'));
      };
      // Let go, the list or the card is saved where it was dropped; a drag the browser cancels saves nothing and puts it back.
      const end = ended => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        if (!ghost) return;
        ghost.remove();
        document.body.classList.remove('dragging');
        dragging = false;
        // Others' changes held while it was dragged, once the drop is on its way.
        queueMicrotask(idle);
        // The click that ends a drag on a list's name does not also start renaming it.
        dragged = true;
        setTimeout(() => { dragged = false; }, 0);
        if (ended.type === 'pointercancel') return draw();
        if (kind === 'card') dropCard(source); else dropList(source);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    }
    function dropCard(source) {
      const id = source.dataset.card, to = source.closest('[data-cards]').dataset.cards;
      const from = board.lists.find(list => list.cards.some(card => card.id === id));
      const card = from.cards.find(one => one.id === id);
      const order = [...source.parentElement.querySelectorAll('.card')].map(one => one.dataset.card);
      const index = order.indexOf(id);
      const target = listOf(to);
      const others = target.cards.filter(one => one.id !== id);
      const before = others.find(one => one.id === order[index - 1]), after = others.find(one => one.id === order[index + 1]);
      const unmoved = from.id === to && from.cards.indexOf(card) === index;
      if (unmoved) return draw();
      from.cards.splice(from.cards.indexOf(card), 1);
      card.list = to;
      target.cards.splice(index, 0, card);
      draw();
      // The position is worked out when the write's turn comes, from the neighbours' saved positions.
      write('PATCH', () => `cards/${card.id}`, () => ({ list: target.id, position: between(before?.position, after?.position) }))
        .then(made => { if (made) card.position = made.position; });
    }
    function dropList(source) {
      const id = source.dataset.list;
      const order = [...source.parentElement.querySelectorAll(':scope > .list')].map(one => one.dataset.list);
      const list = listOf(id);
      const index = order.indexOf(id);
      if (board.lists.indexOf(list) === index) return draw();
      const others = board.lists.filter(one => one !== list);
      const before = others.find(one => one.id === order[index - 1]), after = others.find(one => one.id === order[index + 1]);
      board.lists.splice(board.lists.indexOf(list), 1);
      board.lists.splice(index, 0, list);
      draw();
      moving.set(list, (moving.get(list) ?? 0) + 1);
      write('PATCH', () => `lists/${list.id}`, () => ({ position: between(before?.position, after?.position) }))
        .then(made => { if (made) list.position = made.position; })
        .finally(() => { if (moving.get(list) === 1) moving.delete(list); else moving.set(list, moving.get(list) - 1); });
    }

    // ---------- moving through a wide board ----------
    // Shift and the wheel move it sideways, the wheel's forward toward the board's end, whichever way the page reads.
    canvas.addEventListener('wheel', event => {
      if (!event.shiftKey) return;
      const amount = event.deltaY || event.deltaX;
      if (!amount) return;
      event.preventDefault();
      canvas.scrollBy({ left: rtl ? -amount : amount });
    }, { passive: false });
    // Dragging the board's background (not a list or a card) moves it the way the pointer goes.
    canvas.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.pointerType === 'touch') return;
      if (event.target !== canvas && !event.target.matches('.lists')) return;
      event.preventDefault();
      const startX = event.clientX, startLeft = canvas.scrollLeft;
      canvas.classList.add('panning');
      const move = moved => { canvas.scrollLeft = startLeft - (moved.clientX - startX); };
      const end = () => { canvas.classList.remove('panning'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    });
    // A press outside an open list menu closes it, and only it: the control pressed stays, so its press still works.
    document.addEventListener('pointerdown', event => {
      if (!menu || event.target.closest('.list-menu, .list-menu-button')) return;
      menu = null;
      canvas.querySelector('.list-menu')?.remove();
      for (const button of canvas.querySelectorAll('.list-menu-button')) button.setAttribute('aria-expanded', 'false');
    });

    // ---------- who is on the board, and who sees it (#1370) ----------
    // The board's visibility, beside its name: an Admin changes it from its menu, anyone else reads it. The Share dialog
    // lists the board's members with their role; an Admin invites a person of the Company by name or email with a role,
    // keeps the board's invite link, changes a member's role, removes one and answers requests to join; a member leaves
    // the board; someone who reads the board but is not on it asks to join.
    const role = boardPage.dataset.role || null;
    const isAdmin = role === 'admin';
    const visiting = boardPage.dataset.visitor === 'true';
    const me = { member: boardPage.dataset.member === 'true' };
    const tools = document.getElementById('board-tools');
    const roleWord = one => t({ admin: 'roleAdmin', member: 'roleMember', observer: 'roleObserver' }[one]);
    const visibilityWord = one => t({ private: 'visibilityPrivate', company: 'visibilityCompany', public: 'visibilityPublic' }[one]);
    const refusal = error => t(['lastAdmin', 'alreadyMember', 'noSuchPerson', 'viewerObserverOnly', 'adminOnly'].includes(error?.reason) ? error.reason : 'saveFailed');
    // What the board's visibility is as the server last said it; one change is sent at a time, the menu offering no other
    // choice until it is answered, and a refused one goes back to what the server said.
    // A members read that set out before a change was answered does not draw the visibility it read: a change starts a
    // new turn when it is sent and another when it is answered (visibilityTurn).
    let visibility = boardPage.dataset.visibility, savingVisibility = false, visibilityTurn = 0;
    /** The Share dialog's read: members, the asker's standing, and for an Admin the link and the requests. */
    let people = null, shareOpen = false, visibilityOpen = false, found = [], foundFor = '', typed = '', inviteRole = 'member', tab = 'members', shareSaid = '';
    let asking = 0;

    const visibilityButton = el('button', { type: 'button', class: 'visibility-button', id: 'visibility-button', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': 'visibility-menu',
      onclick: () => { visibilityOpen = !visibilityOpen; drawVisibility(); if (visibilityOpen) document.querySelector('#visibility-menu button')?.focus(); } });
    const visibilityMenu = el('div', { class: 'visibility-menu', id: 'visibility-menu', role: 'menu', 'aria-label': t('visibility'), hidden: true });
    const visibilityText = el('span', { class: 'visibility-text', id: 'visibility-text' });
    function drawVisibility() {
      visibilityButton.textContent = t('visibilityIs', visibilityWord(visibility));
      visibilityText.textContent = t('visibilityIs', visibilityWord(visibility));
      visibilityButton.setAttribute('aria-expanded', String(visibilityOpen));
      visibilityButton.setAttribute('aria-busy', String(savingVisibility));
      visibilityMenu.hidden = !visibilityOpen;
      if (!visibilityOpen) return;
      visibilityMenu.replaceChildren(...['private', 'company', 'public'].map(one => el('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(one === visibility), 'data-visibility': one,
        disabled: savingVisibility, onclick: () => changeVisibility(one) }, el('strong', { text: visibilityWord(one) }), el('span', { text: t(`visibility${one[0].toUpperCase()}${one.slice(1)}Said`) }))));
    }
    async function changeVisibility(one) {
      if (savingVisibility) return;
      visibilityOpen = false;
      const was = visibility;
      visibility = one;
      savingVisibility = one !== was;
      if (savingVisibility) visibilityTurn++;
      drawVisibility();
      visibilityButton.focus();
      if (one === was) return;
      try { visibility = (await api('PATCH', `boards/${boardId}`, { visibility: one })).visibility ?? one; }
      catch (error) { visibility = was; say(refusal(error)); }
      finally { savingVisibility = false; visibilityTurn++; drawVisibility(); }
    }

    const shareButton = el('button', { type: 'button', class: 'share-button primary', id: 'share-button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'share', text: t('share'),
      onclick: () => { if (shareOpen) closeShare(); else openShare(); } });
    const share = el('div', { class: 'share', id: 'share', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'share-title', hidden: true });
    const askButton = el('button', { type: 'button', class: 'ask-button', id: 'ask-button', text: t('askToJoin'), onclick: () => askToJoin() });
    if (!visiting) {
      tools.append(isAdmin ? visibilityButton : visibilityText, visibilityMenu, shareButton);
      if (!me.member) tools.append(askButton);
      boardPage.append(share);
    }
    drawVisibility();

    const readPeople = (turn = visibilityTurn) => api('GET', `boards/${boardId}/members`).then(read => { people = read; if (!savingVisibility && turn === visibilityTurn) visibility = read.visibility; drawVisibility(); drawShare(); drawAsk(); }, () => say(t('loadFailed')));
    function drawAsk() {
      if (me.member || !people) return;
      askButton.disabled = people.you.asked;
      askButton.textContent = t(people.you.asked ? 'askedToJoin' : 'askToJoin');
    }
    async function askToJoin() {
      askButton.disabled = true;
      try { await api('POST', `boards/${boardId}/requests`); if (people) people.you.asked = true; askButton.textContent = t('askedToJoin'); }
      catch (error) { askButton.disabled = false; say(refusal(error)); }
    }
    function openShare() { shareOpen = true; shareButton.setAttribute('aria-expanded', 'true'); share.hidden = false; drawShare(); readPeople().then(() => share.querySelector('#invite-who, #share-title')?.focus()); }
    function closeShare() { shareOpen = false; shareButton.setAttribute('aria-expanded', 'false'); share.hidden = true; shareSaid = ''; shareButton.focus(); }
    /** A role picker: Admin, Member and Observer, only Observer for a Viewer of the Company. */
    const rolePicker = (attributes, chosen, companyRole, roles = ['admin', 'member', 'observer']) => {
      const offered = companyRole === 'viewer' ? ['observer'] : roles;
      return el('select', attributes, offered.map(one => el('option', { value: one, selected: one === chosen, text: roleWord(one) })));
    };
    /** A change from the dialog: the API asked, the people read again, and a refusal said in the dialog. */
    async function shareWrite(method, path, body) {
      shareSaid = '';
      try { const made = await api(method, path, body); await readPeople(); return made; }
      catch (error) { shareSaid = refusal(error); drawShare(); return null; }
    }
    function drawShare() {
      if (!shareOpen) return;
      const focused = document.activeElement?.id;
      const parts = [el('div', { class: 'share-head' }, el('h2', { id: 'share-title', tabindex: '-1', text: t('shareTitle') }),
        el('button', { type: 'button', class: 'close', 'aria-label': t('close'), text: '×', onclick: closeShare }))];
      if (isAdmin) {
        // Inviting a person of the Company, by their name or email, with a role.
        const who = el('input', { type: 'text', id: 'invite-who', dir: 'auto', autocomplete: 'off', value: typed, placeholder: t('nameOrEmail'), 'aria-label': t('nameOrEmail'), 'aria-controls': 'invite-found' });
        let chosen = found.length === 1 && found[0].picked ? found[0] : null;
        // The role chosen for the invitation stays chosen as the dialog is drawn again; a Viewer of the Company is offered Observer alone.
        const picker = rolePicker({ id: 'invite-role', 'aria-label': t('role') }, inviteRole, chosen?.companyRole);
        picker.addEventListener('change', () => { inviteRole = picker.value; });
        // The people found for what is typed, drawn in the dialog as it stands when they come (it may have been drawn
        // again meanwhile); "no one" only once the search for exactly this text has answered.
        who.addEventListener('input', async () => {
          typed = who.value;
          // A person picked from the list is no longer the one meant once the text changes.
          if (chosen) { chosen = null; found = []; drawFound(); }
          const mine = ++asking, said = typed;
          const read = said.trim() ? await api('GET', `boards/${boardId}/people?q=${encodeURIComponent(said)}`).catch(() => []) : [];
          if (mine !== asking) return;
          found = read;
          foundFor = said;
          drawFound();
        });
        const list = el('ul', { class: 'found', id: 'invite-found', role: 'listbox', 'aria-label': t('nameOrEmail') });
        const drawFound = (shown = share.querySelector('#invite-found') ?? list) => {
          shown.replaceChildren(...found.filter(one => !one.picked).map(one => el('li', {}, el('button', { type: 'button', role: 'option', 'data-person': one.id,
            onclick: () => { found = [{ ...one, picked: true }]; typed = one.name; drawShare(); document.getElementById('invite-role')?.focus(); } },
          el('bdi', { text: one.name }), one.companyRole === 'viewer' ? el('span', { class: 'note', text: t('viewerObserverOnly') }) : null))));
          if (typed.trim() && foundFor === typed && !found.length) shown.replaceChildren(el('li', { class: 'empty', text: t('noOneFound') }));
        };
        drawFound(list);
        const invite = el('form', { class: 'invite', onsubmit: async event => {
          event.preventDefault();
          const target = chosen ? { person: chosen.id } : typed.includes('@') ? { email: typed.trim() } : foundFor === typed && found.length === 1 ? { person: found[0].id } : null;
          if (!target) { shareSaid = t('noSuchPerson'); drawShare(); return; }
          const made = await shareWrite('POST', `boards/${boardId}/members`, { ...target, role: picker.value });
          if (made) { typed = ''; found = []; inviteRole = 'member'; drawShare(); document.getElementById('invite-who')?.focus(); }
        } }, el('div', { class: 'row' }, who, picker, el('button', { type: 'submit', class: 'primary', id: 'invite-button', text: t('invite') })), list);
        parts.push(invite);
        // The invite link: made with the role it gives, copied, deleted.
        const link = people?.link;
        const linkRole = rolePicker({ id: 'link-role', 'aria-label': t('inviteLinkSaid') }, link?.role ?? 'member', undefined, ['member', 'observer']);
        linkRole.addEventListener('change', () => { if (link) shareWrite('PUT', `boards/${boardId}/link`, { role: linkRole.value }); });
        const address = link ? new URL(`${location.pathname.replace(/\/b\/[^/]+$/, '')}/join/${link.token}`, location.origin).href.replace('/plan/addon/', '/plan/') : '';
        parts.push(el('section', { class: 'link', 'aria-labelledby': 'link-title' }, el('h3', { id: 'link-title', text: t('inviteLink') }),
          el('div', { class: 'row' }, el('label', { for: 'link-role', text: t('inviteLinkSaid') }), linkRole),
          link ? el('div', { class: 'row' }, el('input', { type: 'text', id: 'link-address', readonly: true, dir: 'ltr', value: address, 'aria-label': t('inviteLink') }),
            el('button', { type: 'button', id: 'copy-link', text: t('copyLink'), onclick: async () => { try { await navigator.clipboard.writeText(address); shareSaid = t('linkCopied'); } catch { document.getElementById('link-address')?.select(); } drawShare(); } }),
            el('button', { type: 'button', id: 'delete-link', text: t('deleteLink'), onclick: () => shareWrite('DELETE', `boards/${boardId}/link`) }))
            : el('button', { type: 'button', id: 'make-link', text: t('makeLink'), onclick: () => shareWrite('PUT', `boards/${boardId}/link`, { role: linkRole.value }) })));
      }
      if (shareSaid) parts.push(el('p', { class: 'share-said', role: 'status', text: shareSaid }));
      // Members, and for an Admin the requests to join, in two tabs.
      const requests = people?.requests ?? [];
      if (isAdmin) {
        parts.push(el('div', { class: 'tabs', role: 'tablist' }, ['members', 'requests'].map(one => el('button', { type: 'button', role: 'tab', id: `tab-${one}`, 'aria-selected': String(tab === one), 'aria-controls': 'share-panel',
          text: one === 'members' ? `${t('boardMembers')} (${people?.members.length ?? 0})` : `${t('joinRequests')} (${requests.length})`, onclick: () => { tab = one; drawShare(); document.getElementById(`tab-${one}`)?.focus(); } }))));
      } else parts.push(el('h3', { text: t('boardMembers') }));
      const panel = el('div', { id: 'share-panel', role: isAdmin ? 'tabpanel' : null, 'aria-labelledby': isAdmin ? `tab-${tab}` : null });
      if (!people) panel.append(el('p', { class: 'empty', text: '…' }));
      else if (isAdmin && tab === 'requests') {
        panel.append(requests.length ? el('ul', { class: 'people' }, requests.map(one => {
          const picker = rolePicker({ 'aria-label': t('approveAs', one.name), 'data-approve-role': one.id }, 'member', one.companyRole);
          return el('li', { 'data-request': one.id }, el('bdi', { class: 'who', text: one.name }), picker,
            el('button', { type: 'button', class: 'primary', text: t('approve'), onclick: () => shareWrite('PUT', `boards/${boardId}/requests/${one.id}`, { role: picker.value }) }),
            el('button', { type: 'button', text: t('decline'), onclick: () => shareWrite('DELETE', `boards/${boardId}/requests/${one.id}`) }));
        })) : el('p', { class: 'empty', text: t('noJoinRequests') }));
      } else {
        panel.append(el('ul', { class: 'people' }, people.members.map(one => {
          const mine = one.id === people.you.id;
          const name = el('bdi', { class: 'who', text: one.name });
          const row = el('li', { 'data-member': one.id }, el('span', {}, mine ? el('bdi', { class: 'who', text: t('you', one.name) }) : name, one.companyRole === 'owner' ? el('span', { class: 'note', text: ` · ${t('companyAdmin')}` }) : null));
          if (isAdmin) {
            const picker = rolePicker({ 'aria-label': t('roleOf', one.name) }, one.role, one.companyRole);
            // One's own role changed, the board is drawn again for what it now lets them do.
            picker.addEventListener('change', () => shareWrite('PATCH', `boards/${boardId}/members/${one.id}`, { role: picker.value }).then(made => { if (made && mine) location.reload(); }));
            if (!mine) row.append(picker, el('button', { type: 'button', 'aria-label': t('removeMember', one.name), text: t('removeFromBoard'), onclick: () => shareWrite('DELETE', `boards/${boardId}/members/${one.id}`) }));
            else row.append(picker);
          } else row.append(el('span', { class: 'member-role', text: roleWord(one.role) }));
          return row;
        })), el('p', { class: 'note', text: t('companyAdminsNote') }));
      }
      parts.push(panel);
      if (people?.you.member) parts.push(el('button', { type: 'button', id: 'leave-board', class: 'leave', text: t('leaveBoard'), onclick: async () => {
        shareSaid = '';
        try { await api('DELETE', `boards/${boardId}/members/${people.you.id}`); location.reload(); }
        catch (error) { shareSaid = refusal(error); drawShare(); }
      } }));
      share.replaceChildren(...parts);
      if (focused) document.getElementById(focused)?.focus();
    }
    // A press outside the visibility menu closes it; Escape closes the menu or the Share dialog.
    document.addEventListener('pointerdown', event => {
      if (visibilityOpen && !event.target.closest('.visibility-menu, .visibility-button')) { visibilityOpen = false; drawVisibility(); }
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      if (visibilityOpen) { event.preventDefault(); visibilityOpen = false; drawVisibility(); visibilityButton.focus(); }
      else if (shareOpen && share.contains(document.activeElement) && document.activeElement?.tagName !== 'SELECT') { event.preventDefault(); closeShare(); }
    });
    if (!visiting && !me.member) readPeople();

    if (!canChange) say(t('readOnly'));

    // ---------- the board's live socket ----------
    // Opened for this board; once it says hello the board is read, and every change after that comes on it. A socket
    // that went silent past its beats is taken as dropped.
    const live = document.getElementById('live');
    // The person's Role in the Company, as the page was drawn for it (`role` is their role on this board).
    const companyRole = document.body.dataset.role;
    const show = state => { live.dataset.live = state; live.textContent = live.dataset[state] ?? ''; };
    let tries = 0, over = false, silenceAfter = 40000;
    // The board is still shown as it was last read, or read once, so the page is never left empty.
    const stayClosed = () => { over = true; show('closed'); if (!board && !loading) load(); };
    function connect() {
      const url = new URL(`live?board=${encodeURIComponent(boardId)}&page=${pageId}`, document.baseURI);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(url.href);
      let silence = 0;
      const heard = () => { clearTimeout(silence); silence = setTimeout(() => socket.close(), silenceAfter); };
      // A socket that never says hello is taken as dropped too, and the board read without it.
      heard();
      socket.addEventListener('message', event => {
        heard();
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message.kind === 'hello') {
          // Told another Role than the page was drawn for: what the page offers is no longer what the person may do.
          if (message.role !== companyRole) { over = true; socket.close(); return; }
          // Told another role on this board than the page was drawn for (#1370): the same.
          if ('boardRole' in message && (message.boardRole ?? null) !== role) { over = true; socket.close(); return; }
          tries = 0;
          // Two beats missed, and a little more, is a connection gone.
          if (message.beat > 0) silenceAfter = message.beat * 2 + 10000;
          heard();
          show('open');
          refresh();
        } else if (message.kind === 'change') received(message);
      });
      socket.addEventListener('close', () => { clearTimeout(silence); void dropped(); });
    }
    /**
     * The socket closed. The gate closes it when the person's Role, membership or session ends, and then says so when
     * asked who they are (the missing page, or another Role): the page stays as it is, its socket closed. Otherwise it
     * was dropped, and another is opened, at once and then less often while none opens.
     */
    async function dropped() {
      if (over) return stayClosed();
      show('reconnecting');
      if (!board && !loading) load();
      let me = null;
      try { me = await api('GET', 'me'); } catch (error) { if (error.status === 404 || error.status === 403) return stayClosed(); }
      if (me && me.role !== companyRole) return stayClosed();
      // A board deleted meanwhile has no socket to open again.
      if (me) {
        try { await api('GET', `boards/${boardId}/activity?before=1`); } catch (error) {
          if (error.status === 404) { say(t('boardMissing')); return stayClosed(); }
        }
      }
      setTimeout(connect, later(tries++));
    }
    // A visitor to a public board has no socket (lib/plan-board-gate.mjs): the board is read once, as it is.
    if (visiting) { show('off'); load(); } else connect();
  }

  // ---------- keyboard shortcuts ----------
  const shortcuts = document.getElementById('shortcuts');
  const toggle = open => { shortcuts.hidden = !open; if (open) document.getElementById('shortcuts-close').focus(); };
  document.getElementById('shortcuts-close').addEventListener('click', () => toggle(false));
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
    if (event.key === '?') { event.preventDefault(); toggle(shortcuts.hidden); }
    else if (event.key === 'Escape' && !shortcuts.hidden) { event.preventDefault(); toggle(false); }
  });
})();
