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
//
// A list's menu (#1380, spec #1365 stories 27 and 28) acts on the whole list: add card, copy it, move it on its board or
// to another, move all its cards, sort them, archive all or the completed ones, watch it, pin it (pinned lists come
// first and stay in view while the board scrolls), collapse it to a strip, give it a colour and set a card limit, past
// which the list warns.
(() => {
  const words = JSON.parse(document.getElementById('words')?.textContent || '{}');
  const t = (name, ...values) => (words[name] ?? name).replace(/\{(\d+)\}/g, (_, index) => values[Number(index)] ?? '');
  const canChange = document.body.dataset.canChange === 'true';
  // A visitor to a public board reads it alone: no Share, whose routes are not a visitor's (lib/plan-board-gate.mjs).
  const visitor = document.getElementById('board')?.dataset.visitor === 'true';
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
  /**
   * One call of the Add-on's API. A write of the board's queue (`own`) names this page, so its change comes back on the
   * socket marked as the page's own and counted as one on its way; any other write's change comes back as anyone's would.
   * A file goes as its own bytes, its type as the request's: an image put in a description (#1373), or a file attached,
   * a cover or a sticker uploaded, its name in the `headers` given (#1375). Anything else goes as JSON.
   */
  async function api(method, path, body, own = false, headers = {}) {
    const file = body instanceof Blob;
    const answer = await fetch(new URL(`api/${path}`, document.baseURI), {
      method, headers: method === 'GET' ? {} : { ...(body ? { 'Content-Type': file ? body.type || 'application/octet-stream' : 'application/json' } : {}), ...(own ? { 'X-Plan-Board-Page': pageId } : {}), ...headers },
      body: file ? body : body ? JSON.stringify(body) : undefined, credentials: 'same-origin',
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
  const failures = { nameTooLong: 'nameTooLong', nameMissing: 'nameMissing', descriptionTooLong: 'descriptionTooLong', fileTooLarge: 'imageTooLarge', imageOnly: 'imageOnly',
    commentTooLong: 'commentTooLong', commentRefused: 'commentRefused', mentionInvalid: 'mentionInvalid', notYourComment: 'notYourComment',
    linkInvalid: 'linkInvalid', notImage: 'notImage', tooManyStickers: 'tooManyStickers', erasing: 'erasing' };
  const failedWith = error => t(failures[error?.reason] ?? 'saveFailed');

  // ---------- one board ----------
  const boardPage = document.getElementById('board');
  const canvas = document.getElementById('canvas');
  if (boardPage && canvas) {
    const boardId = boardPage.dataset.board;
    /** @type {{id:string,name:string,lists:any[],archivedLists:any[]}|null} */
    let board = null;
    // What is open on the board: the card composer (its list and where it adds), the list composer, the list whose
    // name is being changed, and the list whose menu is open. The board menu's own state is with it, below.
    let composer = null, draft = '', addingList = false, listDraft = '', renaming = null, menu = null;
    // Which panel of the open list menu shows (#1380): its acts, or one act's own panel; and the collapsed lists a Viewer
    // opened on this page for themselves.
    let panel = 'menu';
    const openedHere = new Set();
    let dragged = false, dragging = false;
    const listOf = id => board.lists.find(list => list.id === id);

    // A card's own address opens the board with that card open on it (#1372).
    let startCard = boardPage.dataset.card;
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
        // Closed or reopened while this page missed it (its socket was down): the page is drawn again for what it is now.
        if (Boolean(read.closed) !== closed) { location.reload(); return; }
        board = read;
        lastChange = read.lastChange ?? 0;
        // Every write of this page is saved and in what was read.
        ownOnItsWay = 0;
        readTries = 0;
        if (behind) { behind = false; say(canChange ? '' : t('readOnly')); }
        if (composer && !listOf(composer.list)) composer = null;
        draw();
        if (menuPanel === 'archived') readArchived();
        if (startCard) { openCard(startCard, { push: false }); startCard = undefined; }
        else if (opened && !foundOf(opened)) closeCard(false);
        else if (opened) readHistory();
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
    /** @param gone the message said when the store answers that what was written to is gone (404), instead of saveFailed;
     * @param headers go with a file sent as it is (#1375) */
    const write = (method, path, body, { gone, headers } = {}) => {
      waiting++;
      writesMade++;
      const run = writes.then(async () => {
        try {
          const made = await api(method, typeof path === 'function' ? path() : path, typeof body === 'function' ? body() : body, true, headers);
          ownOnItsWay++;
          if (made?.spreadOut) placed(made.spreadOut);
          return made;
        }
        catch (error) { say(gone && error?.status === 404 ? t(gone) : failedWith(error)); stale = true; return null; }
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
        for (const card of list.cards ?? []) {
          if (at.has(card.id)) card.position = at.get(card.id);
          // A card's checklists and their items (#1374).
          for (const checklist of card.checklists ?? []) {
            if (at.has(checklist.id)) checklist.position = at.get(checklist.id);
            for (const item of checklist.items) if (at.has(item.id)) item.position = at.get(item.id);
          }
        }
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
      let changed = false, ownChanged = false;
      // A change of the open card, anyone's, is in its history: read again once the changes waiting are taken (#1376).
      if (opened && inbox.some(message => message.entry?.card === opened)) queueMicrotask(readHistory);
      while (inbox.length) {
        const message = inbox.shift();
        if (!(message.id > lastChange)) continue;
        lastChange = message.id;
        // A Plan card changed is no longer old, for card aging (#1381), whoever changed it.
        const aged = message.entry?.card ? touch(message.entry.card, message.entry.at) : false;
        // This page's own change is on it already: the board is drawn again only when a card it changed looks younger.
        if (message.own) { ownOnItsWay--; changed ||= aged; ownChanged = true; continue; }
        if (waiting > 0) { stale = true; continue; }
        if (ownOnItsWay > 0) { inbox.length = 0; refresh(); return; }
        if (!apply(message)) { inbox.length = 0; refresh(); return; }
        // The board was deleted: nothing more is put on it.
        if (!board) { inbox.length = 0; return; }
        changed = true;
      }
      // This page's own change is in the open Activity panel too.
      if (ownChanged && menuOpen && menuPanel === 'activity') readActivity();
      if (changed) {
        draw();
        // The open card's list went to another board.
        if (opened && !foundOf(opened)) closeCard(false);
      }
    }
    /** When a Plan card the page holds was last changed; true when that changes how old its front looks. */
    const touch = (id, at) => {
      const aging = board.settings?.cardAging && board.settings.cardAging !== 'off';
      for (const list of board.lists) {
        const card = list.cards.find(one => one.id === id);
        if (card) { const before = ageOf(card.touched); card.touched = at; return Boolean(aging) && ageOf(at) !== before; }
      }
      return false;
    };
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
      const anyCard = id => cardOf(id)?.card ?? board.archivedCards.find(one => one.id === id);
      switch (entry.kind) {
        case 'board.created': break;
        case 'list.created':
          if (!anyList(entry.list)) board.lists.push({ id: entry.list, name: after.name, position: after.position, archivedAt: null, colour: null, collapsed: false, pinned: false, cardLimit: null, watching: false, cards: [] });
          break;
        case 'list.renamed': { const list = anyList(entry.list); if (!list) return false; list.name = after.name; break; }
        case 'list.moved': {
          const list = anyList(entry.list);
          // To another board (#1380): it leaves this one; one that came here with its Plan cards is read with them.
          if (after.board && after.board !== boardId) {
            if (!list) break;
            const from = list.archivedAt ? board.archivedLists : board.lists;
            from.splice(from.indexOf(list), 1);
            if (composer?.list === list.id) composer = null;
            if (menu === list.id) menu = null;
            break;
          }
          if (!list) return false;
          list.position = after.position;
          break;
        }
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
          // A mirror (#1379) is read with the card it shows, as the person may see it.
          if (!list || after.mirrorOf) return false;
          // A copy of a card (#1380) has its dates, members and labels (#1372), or the parts of them chosen (#1379); a copy
          // of a card of another board is read. A copy with checklists has items whose ids the page does not hold: the
          // board is read again (#1374).
          const source = after.copiedFrom ? cardOf(after.copiedFrom)?.card ?? board.archivedCards.find(one => one.id === after.copiedFrom) : null;
          if (after.copiedFrom && !source) return false;
          const kept = part => source && (after.kept ?? ['labels', 'members', 'dates', 'checklists']).includes(part);
          if (kept('checklists') && source.checklists?.length) return false;
          // A copy's images are its own files, which the page does not know of: it reads the board again (#1373).
          if (source?.description?.includes('](files/')) return false;
          // Its number comes with the board read next; until then the card's Share reads it. A card made from a checklist
          // item (#1374) has the item's member and due date.
          if (!cardOf(entry.card)) list.cards.push({ start: null, due: after.due ?? null, complete: false, repeat: null, reminder: null, number: null, voters: [], mirrorOf: null, checklists: [], description: source?.description ?? '', watching: false, attachments: [], cover: null, stickers: [],
            ...(kept('dates') && { start: source.start, due: source.due, complete: source.complete, repeat: source.repeat, reminder: source.reminder }),
            template: Boolean(source && !after.kept && source.template),
            members: kept('members') ? [...source.members] : source ? [] : [...(after.members ?? [])], labels: kept('labels') ? [...source.labels] : [],
            id: entry.card, list: list.id, name: after.name, position: after.position });
          break;
        }
        case 'card.moved': {
          // To another board (#1379): it leaves this one; one that came here from another is read with all it holds.
          if (after.board && after.board !== boardId) {
            const found = cardOf(entry.card);
            if (found) found.list.cards.splice(found.list.cards.indexOf(found.card), 1);
            break;
          }
          if (entry.before?.board && entry.before.board !== boardId) return false;
          const found = cardOf(entry.card), to = listOf(after.list);
          if (!found || !to) return false;
          found.list.cards.splice(found.list.cards.indexOf(found.card), 1);
          Object.assign(found.card, { list: to.id, position: after.position });
          to.cards.push(found.card);
          break;
        }
        case 'card.renamed': { const found = cardOf(entry.card); if (!found) return false; found.card.name = after.name; break; }
        // The open card's changes (#1372): its members, its labels, its dates, and the board's labels.
        case 'card.member_added': case 'card.member_removed': case 'card.label_added': case 'card.label_removed': {
          const found = cardOf(entry.card);
          const [field, id] = entry.kind.includes('member') ? ['members', (entry.after ?? entry.before).person] : ['labels', (entry.after ?? entry.before).label];
          if (!found || (field === 'members' && !board.people.some(person => person.id === id)) || (field === 'labels' && !board.labels.some(label => label.id === id))) return false;
          const others = found.card[field].filter(one => one !== id);
          // A card's labels stand in the order the board's were made, as the store reads them.
          found.card[field] = !entry.kind.endsWith('_added') ? others
            : field === 'members' ? [...others, id] : board.labels.filter(label => label.id === id || others.includes(label.id)).map(label => label.id);
          break;
        }
        case 'card.start_changed': case 'card.due_changed': case 'card.repeat_changed': case 'card.reminder_changed': {
          const found = cardOf(entry.card);
          if (!found) return false;
          const field = entry.kind.slice(5, -8);
          found.card[field] = entry.after?.[field] ?? null;
          // A due date changed is not done.
          if (field === 'due') found.card.complete = false;
          break;
        }
        case 'card.completed': { const found = cardOf(entry.card); if (!found) return false; found.card.complete = after.complete; break; }
        // The open card's actions (#1379): archived, sent back, deleted, a template or not, voted on.
        case 'card.archived': {
          const found = cardOf(entry.card);
          if (!found) return false;
          found.list.cards.splice(found.list.cards.indexOf(found.card), 1);
          board.archivedCards.unshift(Object.assign(found.card, { archivedAt: entry.at }));
          break;
        }
        case 'card.restored': {
          const card = board.archivedCards.find(one => one.id === entry.card), list = card && listOf(card.list);
          if (!list) return false;
          board.archivedCards.splice(board.archivedCards.indexOf(card), 1);
          card.archivedAt = null;
          list.cards.push(card);
          break;
        }
        case 'card.deleted': {
          board.archivedCards = board.archivedCards.filter(one => one.id !== entry.card);
          for (const list of board.lists) list.cards = list.cards.filter(one => one.id !== entry.card);
          break;
        }
        case 'card.template': { const found = anyCard(entry.card); if (!found) return false; found.template = after.template; break; }
        case 'card.voted': case 'card.unvoted': {
          const found = anyCard(entry.card);
          if (!found) return false;
          const person = (entry.after ?? entry.before).person;
          found.voters = entry.kind === 'card.voted' ? [...found.voters.filter(one => one !== person), person] : found.voters.filter(one => one !== person);
          break;
        }
        case 'card.repeated': { const found = cardOf(entry.card); if (!found) return false; Object.assign(found.card, { start: after.start, due: after.due, complete: false }); break; }
        // Its description (#1373); an image put on it is in the description once that is saved.
        case 'card.described': { const found = cardOf(entry.card); if (!found) return false; found.card.description = after.description; break; }
        case 'card.file_added': break;
        // A card's checklists and their items (#1374).
        case 'checklist.added': case 'checklist.renamed': case 'checklist.moved': case 'checklist.deleted':
        case 'item.added': case 'item.renamed': case 'item.checked': case 'item.unchecked': case 'item.moved': case 'item.deleted':
        case 'item.member_changed': case 'item.due_changed': case 'item.converted':
          if (!applyChecklist(entry)) return false;
          break;
        // A card's attachments, its cover and its stickers (#1375).
        case 'card.attachment_added': {
          const found = cardOf(entry.card);
          if (!found) return false;
          if (!found.card.attachments.some(one => one.id === after.attachment.id)) found.card.attachments.unshift(after.attachment);
          break;
        }
        case 'card.attachment_renamed': {
          const attachment = cardOf(entry.card)?.card.attachments.find(one => one.id === after.attachment);
          if (!attachment) return false;
          attachment.name = after.name;
          break;
        }
        case 'card.attachment_deleted': {
          const found = cardOf(entry.card);
          if (!found) return false;
          found.card.attachments = found.card.attachments.filter(one => one.id !== entry.before.attachment);
          if (found.card.cover?.attachment === entry.before.attachment) found.card.cover = null;
          if (viewing?.attachment === entry.before.attachment) viewing = null;
          break;
        }
        case 'card.cover_changed': { const found = cardOf(entry.card); if (!found) return false; found.card.cover = after.cover ?? null; break; }
        case 'card.sticker_placed': {
          const found = cardOf(entry.card);
          if (!found) return false;
          if (!found.card.stickers.some(one => one.id === after.sticker.id)) found.card.stickers.push(after.sticker);
          break;
        }
        case 'card.sticker_moved': {
          const sticker = cardOf(entry.card)?.card.stickers.find(one => one.id === after.sticker);
          if (!sticker) return false;
          Object.assign(sticker, { x: after.x, y: after.y, rotate: after.rotate });
          break;
        }
        case 'card.sticker_removed': {
          const found = cardOf(entry.card);
          if (!found) return false;
          found.card.stickers = found.card.stickers.filter(one => one.id !== entry.before.sticker);
          break;
        }
        case 'label.created':
          if (!board.labels.some(label => label.id === after.label)) board.labels.push({ id: after.label, name: after.name, colour: after.colour });
          break;
        case 'label.changed': { const label = board.labels.find(one => one.id === after.label); if (!label) return false; Object.assign(label, { name: after.name, colour: after.colour }); break; }
        case 'label.deleted': {
          const gone = entry.before.label;
          board.labels = board.labels.filter(label => label.id !== gone);
          for (const list of board.lists) for (const card of list.cards) card.labels = card.labels.filter(one => one !== gone);
          break;
        }
        // Who is on the board, its visibility, its invite link and requests to join (#1370): nothing of the canvas
        // changes; the visibility shown and an open Share dialog follow.
        case 'board.visibility': if (!savingVisibility) { visibility = after.visibility; drawVisibility(); } break;
        case 'member.added': case 'member.role': case 'member.removed': case 'member.left': case 'member.joined':
        case 'link.made': case 'link.deleted': case 'join.asked': case 'join.declined': {
          // The board's members are the people a comment mentions (#1376).
          const person = (entry.after ?? entry.before)?.person;
          if (['member.added', 'member.joined'].includes(entry.kind) && person && !board.members.includes(person)) {
            // A person the page has no name for (a private board reads only its own people) is read with the board.
            if (!board.people.some(one => one.id === person)) return false;
            board.members.push(person);
          }
          if (['member.removed', 'member.left'].includes(entry.kind)) board.members = board.members.filter(one => one !== person);
          if (shareOpen) readPeople();
          break;
        }
        // The board menu (#1381): its name, description and settings follow; a board closed or reopened, or whose
        // Company editing changed, is drawn again for what it now lets the person do; one deleted is gone.
        case 'board.renamed': board.name = after.name; break;
        case 'board.described': board.description = after.description; break;
        case 'board.setting':
          if ('companyEditing' in after || 'addingMembers' in after) { location.reload(); return true; }
          board.settings = { ...board.settings, ...after };
          break;
        case 'board.closed': case 'board.reopened': location.reload(); return true;
        case 'board.deleted': gone(); return true;
        // Someone's own watch of the board is theirs.
        case 'board.watched': case 'board.unwatched': if (entry.person.id === myself) board.you.watching = after.watching; break;
        // A card's comments and their reactions are in its history, read again when one comes (drain); who watches a card
        // or a list is each person's own, so only their own pages follow it (#1376).
        case 'comment.added': case 'comment.edited': case 'comment.deleted': case 'comment.reacted': case 'comment.unreacted': break;
        case 'card.watched': case 'card.unwatched': {
          const found = cardOf(entry.card);
          if (!found) return false;
          if (entry.person.id === myself) found.card.watching = after.watching;
          break;
        }
        case 'list.watched': case 'list.unwatched': {
          const list = anyList(entry.list);
          if (!list) return false;
          if (entry.person.id === myself) list.watching = after.watching;
          break;
        }
        default: return false;
      }
      if (spreadOut) placed(spreadOut);
      // The pinned lists first (#1380), each group in its order.
      board.lists.sort((one, other) => Number(other.pinned) - Number(one.pinned) || byPosition(one, other));
      board.archivedLists.sort(byPosition);
      for (const list of board.lists) list.cards.sort(byPosition);
      if (menuPanel === 'activity') readActivity();
      if (menuPanel === 'archived') readArchived();
      // A composer below a Plan card that went to another list stays open at the end of its own.
      if (composer && composer.after !== 'end' && composer.after !== null && !listOf(composer.list)?.cards.some(card => card.id === composer.after)) composer.after = 'end';
      return true;
    }

    /** One change of a card's checklists (#1374) put on the board as the store made it; false when the page cannot. */
    function applyChecklist({ kind, card: cardId, before, after }) {
      const found = cardOf(cardId);
      if (!found) return false;
      const card = found.card;
      const checklistOf = id => card.checklists.find(one => one.id === id);
      const itemOf = id => { for (const checklist of card.checklists) { const item = checklist.items.find(one => one.id === id); if (item) return { checklist, item }; } return null; };
      const newItem = (id, name, position) => ({ id, name, position, checked: false, member: null, due: null });
      if (kind === 'checklist.added') {
        if (!checklistOf(after.checklist)) card.checklists.push({ id: after.checklist, name: after.name, position: after.position, items: after.items.map(one => newItem(one.item, one.name, one.position)) });
      } else if (kind.startsWith('checklist.')) {
        const checklist = checklistOf((after ?? before).checklist);
        if (!checklist) return false;
        if (kind === 'checklist.deleted') card.checklists.splice(card.checklists.indexOf(checklist), 1);
        else Object.assign(checklist, kind === 'checklist.renamed' ? { name: after.name } : { position: after.position });
      } else if (kind === 'item.added') {
        const checklist = checklistOf(after.checklist);
        if (!checklist) return false;
        if (!itemOf(after.item)) checklist.items.push(newItem(after.item, after.name, after.position));
      } else {
        const at = itemOf((after ?? before).item ?? before.item);
        if (!at) return false;
        if (kind === 'item.deleted' || kind === 'item.converted') at.checklist.items.splice(at.checklist.items.indexOf(at.item), 1);
        else if (kind === 'item.moved') {
          const to = checklistOf(after.checklist);
          if (!to) return false;
          at.checklist.items.splice(at.checklist.items.indexOf(at.item), 1);
          at.item.position = after.position;
          to.items.push(at.item);
        } else {
          const field = { 'item.renamed': 'name', 'item.checked': 'checked', 'item.unchecked': 'checked', 'item.member_changed': 'member', 'item.due_changed': 'due' }[kind];
          at.item[field] = after[field];
        }
      }
      card.checklists.sort(byPosition);
      for (const checklist of card.checklists) checklist.items.sort(byPosition);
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
      holdPinned();
      drawHead();
      redraw();
      if (focus) canvas.querySelector(focus)?.focus();
      if (typing) canvas.querySelector(focus)?.setSelectionRange(typing.selectionStart, typing.selectionEnd, typing.selectionDirection);
    }

    /** A pinned list stays in view at the board's start while the board scrolls (#1380): each after the pinned before it, as wide as they are drawn. */
    function holdPinned() {
      const lists = canvas.querySelector('.lists');
      if (!lists) return;
      const gap = parseFloat(getComputedStyle(lists).columnGap) || 0;
      let offset = 0;
      for (const pinned of lists.querySelectorAll(':scope > .list.pinned')) {
        pinned.style.insetInlineStart = `${offset}px`;
        offset += pinned.getBoundingClientRect().width + gap;
      }
    }

    function drawList(list) {
      const over = list.cardLimit != null && list.cards.length > list.cardLimit;
      const folded = list.collapsed && !openedHere.has(list.id);
      const look = { class: `list${list.pinned ? ' pinned' : ''}${folded ? ' collapsed' : ''}${over ? ' over-limit' : ''}`, 'data-list': list.id, 'data-colour': list.colour ?? undefined, 'aria-label': list.name };
      // A collapsed list is a narrow strip with its name and how many cards it holds; pressing it opens it again. A
      // Viewer, who changes nothing on the board, opens it for themselves alone.
      if (folded) {
        const strip = el('li', look,
          el('button', { type: 'button', class: 'expand', 'aria-label': t('expandList', list.name),
            onclick: () => { if (dragged) return; if (canChange) setList(list, 'collapsed', false); else { openedHere.add(list.id); draw(); } } },
          el('span', { class: 'expand-name', dir: 'auto', text: list.name }), countOf(list)));
        if (canChange) strip.firstChild.addEventListener('pointerdown', event => startDrag(event, strip, 'list'));
        return strip;
      }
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
      const item = el('li', look, head);
      if (over) item.append(el('p', { class: 'limit-note', text: t('overLimit') }));
      if (menu === list.id) item.append(drawMenu(list));
      // The board's names are the people's own words, each read in its own direction, whichever way the page reads.
      const cards = el('ol', { class: 'cards', 'data-cards': list.id, 'aria-label': t('cardsIn', list.name) });
      if (composer?.list === list.id && composer.after === null) cards.append(drawComposer(list));
      for (const card of list.cards) {
        // A card front opens the card at its own address on a press, or Enter once it has focus (#1372); a mirror's front
        // opens the card it shows (#1379).
        cards.append(drawFront(card));
        if (composer?.list === list.id && composer.after === card.id) cards.append(drawComposer(list));
      }
      item.append(cards);
      if (composer?.list === list.id && composer.after === 'end') item.append(drawComposer(list));
      else if (canChange) item.append(el('button', { type: 'button', class: 'add-card', text: `+ ${t('addCard')}`, onclick: () => openComposer(list.id, 'end') }));
      if (canChange) head.addEventListener('pointerdown', event => startDrag(event, item, 'list'));
      if (canChange) for (const card of cards.querySelectorAll('.card')) card.addEventListener('pointerdown', event => startDrag(event, card, 'card'));
      return item;
    }

    /**
     * A Plan card's front on its list (#1372): it opens the card at its own address on a press, or Enter once it has focus.
     * As the board's settings say (#1381): its cover, half (a band above its name) or full (the whole front, its name over
     * it), unless the board turns covers off (#1375); its name; whether it is complete, when the board shows that; and, with
     * card aging on, how long nobody has changed it (a week, two, four or more), which fades or wears it. Its badges follow
     * its name (badgesOf). The stickers placed on it (#1375) sit over it, and a Member drags one to move it. A mirror
     * (#1379) shows the card it shows and that card's board, or that it shows a card the person may not see.
     */
    function drawFront(card) {
      const mirror = card.mirrorOf ? card.mirror ?? { hidden: true } : null;
      const name = mirror ? (mirror.hidden ? t('mirrorHidden') : mirror.name) : card.name;
      const open = () => {
        if (!mirror) return openCard(card.id);
        if (mirror.hidden) return;
        // The card it shows opens at its own address: on this board in place, on another as its page.
        if (cardOf(mirror.id)) openCard(mirror.id); else location.assign(new URL(`c/${mirror.id}`, document.baseURI));
      };
      // As the board's settings say (#1381): with card aging on, how long nobody has changed it fades or wears it, and a
      // complete card says so when the board shows that. A mirror's age and completeness are its card's, which it does not hold.
      const settings = board.settings ?? {};
      const age = !mirror && settings.cardAging && settings.cardAging !== 'off' ? ageOf(card.touched) : 0;
      const cover = mirror || settings.covers === false ? null : coverOf(card);
      const front = el('li', { class: `card${cover ? ` has-cover cover-${card.cover.size}` : ''}${mirror ? ' mirror' : ''}${mirror?.hidden ? ' hidden-mirror' : ''}`, 'data-card': card.id, dir: 'auto', 'data-age': age || undefined, tabindex: '0',
        'aria-label': mirror?.hidden ? t('mirrorHidden') : t('openCard', name ?? ''), 'data-cover-colour': cover ? card.cover?.colour ?? undefined : undefined,
        onclick: () => { if (!dragged) open(); },
        onkeydown: event => { if (event.key === 'Enter' && event.target === event.currentTarget) { event.preventDefault(); open(); } } },
      cover && el('span', { class: 'card-cover', 'aria-hidden': 'true' }, cover.image ? el('img', { src: cover.image, alt: '', draggable: 'false' }) : null),
      el('span', { class: 'card-name', text: name }), badgesOf(card, mirror));
      if (!mirror && card.complete && settings.showComplete !== false) {
        front.classList.add('complete');
        front.append(el('span', { class: 'badge complete-badge', role: 'img', 'aria-label': t('cardComplete'), title: t('cardComplete') }));
      }
      if (card.stickers?.length) {
        front.append(el('span', { class: 'stickers', 'aria-hidden': 'true' }, card.stickers.map(sticker => {
          const image = el('img', { class: 'sticker', src: stickerImage(sticker), alt: '', draggable: 'false', 'data-sticker': sticker.id,
            style: `left: ${sticker.x}%; top: ${sticker.y}%; transform: translate(-50%, -50%) rotate(${sticker.rotate}deg)` });
          if (canChange) image.addEventListener('pointerdown', event => moveSticker(event, card, sticker, front, image));
          return image;
        })));
      }
      return front;
    }
    /** How old a Plan card is for card aging: 0 under a week since it was last changed, then 1, 2 (two weeks) and 3 (four). */
    const ageOf = touched => {
      const days = touched ? (Date.now() - Date.parse(touched)) / 86400000 : 0;
      return days >= 28 ? 3 : days >= 14 ? 2 : days >= 7 ? 1 : 0;
    };
    /** A paperclip, drawn for gtmworks. */
    function clip() {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('width', '14'); svg.setAttribute('height', '14'); svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M10.5 4.5 5.2 9.8a1.5 1.5 0 0 0 2.1 2.1l5.6-5.6a3 3 0 0 0-4.2-4.2L3.1 7.7a4.5 4.5 0 0 0 6.4 6.4l4-4');
      path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '1.5'); path.setAttribute('stroke-linecap', 'round');
      svg.append(path);
      return svg;
    }
    /** A file's address, behind the gate: shown in place, or saved. */
    const fileAddress = (file, save = false) => `api/files/${file}${save ? '?download' : ''}`;
    /** A sticker's image: gtmworks's own by its name, or one a person uploaded. */
    const stickerImage = sticker => sticker.file ? fileAddress(sticker.file) : `stickers/${sticker.sticker}.svg`;
    /** A card's cover: its image's address, or its colour alone; null when it has none. */
    function coverOf(card) {
      if (!card.cover) return null;
      if (card.cover.colour) return { colour: card.cover.colour, image: null };
      const attachment = card.attachments?.find(one => one.id === card.cover.attachment);
      return attachment?.file ? { colour: null, image: fileAddress(attachment.file) } : null;
    }
    /**
     * A sticker moved on a card front (#1375): carried under the pointer, and saved where it is let go, in hundredths of
     * the front across from its left edge and down. A sticker is stuck on the front as on a picture, so it stands where it
     * was put for everyone, whichever way their page or the card's name reads.
     */
    function moveSticker(event, card, sticker, front, image) {
      if (event.button !== 0 || sticker.id.startsWith('pending-')) return;
      event.stopPropagation();
      event.preventDefault();
      const box = front.getBoundingClientRect();
      const startX = event.clientX, startY = event.clientY;
      let moved = false, x = sticker.x, y = sticker.y;
      dragging = true;
      image.setPointerCapture?.(event.pointerId);
      const follow = move => {
        if (!moved && Math.hypot(move.clientX - startX, move.clientY - startY) < 3) return;
        moved = true;
        x = Math.round(Math.min(100, Math.max(0, (move.clientX - box.left) / box.width * 100)) * 10) / 10;
        y = Math.round(Math.min(100, Math.max(0, (move.clientY - box.top) / box.height * 100)) * 10) / 10;
        image.style.left = `${x}%`;
        image.style.top = `${y}%`;
      };
      const end = () => {
        image.removeEventListener('pointermove', follow);
        dragging = false;
        if (moved) {
          dragged = true;
          setTimeout(() => { dragged = false; });
          Object.assign(sticker, { x, y });
          saveCard(card, '', 'PATCH', { x, y }, { draw: false, path: () => `stickers/${sticker.id}` });
        }
        queueMicrotask(idle);
      };
      image.addEventListener('pointermove', follow);
      image.addEventListener('pointerup', end, { once: true });
      image.addEventListener('pointercancel', end, { once: true });
    }

    /** A card's checklist items, ticked and in all (#1374). */
    const progressOf = card => { const items = (card.checklists ?? []).flatMap(checklist => checklist.items); return { done: items.filter(item => item.checked).length, total: items.length }; };
    /** How many votes a card has, in the words of the page's language for that number (#1379). */
    const votesSaid = count => t({ one: 'votesOne', two: 'votesTwo', few: 'votesFew' }[new Intl.PluralRules(document.documentElement.lang).select(count)] ?? 'votesCount', String(count));
    /**
     * A card front's badges: a mark when the card has a description, read out as such (#1373), how many files and links
     * are attached (#1375), how many of its checklist items are ticked of all of them, marked once all are (#1374), the
     * eye of a card the person watches (#1376); and the template badge, its votes, and for a mirror the board of the card
     * it shows (#1379).
     */
    function badgesOf(card, mirror = null) {
      const badges = [];
      if (!mirror && card.description) badges.push(el('span', { class: 'badge-description', role: 'img', 'aria-label': t('hasDescription'), title: t('hasDescription') }));
      const { done, total } = progressOf(card);
      const count = card.attachments?.length ?? 0;
      if (count) badges.push(el('span', { class: 'badge-attachments', role: 'img', 'aria-label': t('attachmentsBadge', count), title: t('attachmentsBadge', count) },
        clip(), el('span', { 'aria-hidden': 'true', text: String(count) })));
      if (total) badges.push(el('span', { class: `badge checklist-badge${done === total ? ' all-done' : ''}`, role: 'img', 'aria-label': t('checklistBadge', done, total), title: t('checklistBadge', done, total) },
        el('span', { 'aria-hidden': 'true', text: '☑ ' }), el('bdi', { dir: 'ltr', text: t('cardCount', done, total) })));
      if (card.watching) badges.push(el('span', { class: 'mark watching-mark', role: 'img', title: t('watchingCard'), 'aria-label': t('watchingCard'), text: '◉' }));
      if (card.template) badges.push(el('span', { class: 'badge template', text: t('templateBadge') }));
      if (mirror) badges.push(el('span', { class: 'badge mirror', title: t('mirrorOf'), text: mirror.hidden ? t('mirrorBadge') : t('mirrorFrom', mirror.boardName) }));
      if (card.voters?.length > 0) badges.push(el('span', { class: 'badge votes', 'aria-label': votesSaid(card.voters.length), text: `▲ ${card.voters.length}` }));
      return badges.length ? el('div', { class: 'badges' }, badges) : null;
    }

    /** A card that takes a list past its card limit says so, besides the list's own mark (#1380). */
    const warnPast = list => { if (list.cardLimit != null && list.cards.length > list.cardLimit) say(t('passedLimit', list.name)); };
    /** How many cards a list holds against its card limit, when it has one. */
    function countOf(list) {
      // A list's head says how many cards it holds when it is collapsed, or when the board shows card counts (#1381).
      if (list.cardLimit == null) return list.collapsed || board.settings?.cardCounts ? el('span', { class: 'count', 'aria-label': t('cardsCounted', list.cards.length), text: String(list.cards.length) }) : null;
      return el('span', { class: 'count limit', 'aria-label': t('cardCountLabel', list.cards.length, list.cardLimit), text: t('cardCount', list.cards.length, list.cardLimit) });
    }

    /** A list's head: its name, which a Member presses to rename it, what is set on it, and its menu's button. */
    function headOf(list) {
      const name = el('h2', { dir: 'auto' }, canChange
        ? el('button', { type: 'button', class: 'list-name', text: list.name, 'aria-label': t('renameList', list.name), onclick: () => { if (dragged) return; renaming = list.id; menu = null; draw(); } })
        : el('span', { class: 'list-name', text: list.name }));
      const marks = [
        list.pinned && el('span', { class: 'mark pinned-mark', title: t('pinned'), 'aria-label': t('pinned'), role: 'img', text: '⊤' }),
        list.watching && el('span', { class: 'mark watching-mark', title: t('watching'), 'aria-label': t('watching'), role: 'img', text: '◉' }),
        countOf(list),
      ].filter(Boolean);
      if (!canChange) return [name, ...marks];
      return [name, ...marks, el('button', { type: 'button', class: 'list-menu-button', 'aria-label': t('listActions', list.name), 'aria-expanded': menu === list.id ? 'true' : 'false', text: '⋯',
        onclick: () => { menu = menu === list.id ? null : list.id; panel = 'menu'; draw(menu ? `[data-list="${list.id}"] .list-menu button` : `[data-list="${list.id}"] .list-menu-button`); } })];
    }

    // ---------- the list menu (#1380) ----------
    const listColours = ['green', 'amber', 'red', 'violet', 'blue', 'sky', 'teal', 'rose', 'indigo', 'slate'];
    const colourWord = colour => t(`colour${colour[0].toUpperCase()}${colour.slice(1)}`);
    /** Closes the menu and puts the focus back on its button. */
    const closeMenu = list => { menu = null; panel = 'menu'; draw(`[data-list="${list.id}"] .list-menu-button`); };
    /** Another panel of the menu, its first control focused. */
    const openPanel = (list, name) => { panel = name; draw(`[data-list="${list.id}"] .list-menu input, [data-list="${list.id}"] .list-menu select, [data-list="${list.id}"] .list-menu .panel-body button`); };

    function drawMenu(list) {
      const onkeydown = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(list); } };
      if (panel === 'menu') {
        const item = (text, onclick, extra = {}) => el('button', { type: 'button', role: 'menuitem', text, onclick, ...extra });
        const check = (text, on, onclick) => el('button', { type: 'button', role: 'menuitemcheckbox', 'aria-checked': on ? 'true' : 'false', class: 'check', text, onclick });
        const swatch = colour => el('button', { type: 'button', role: 'menuitemradio', class: 'swatch', 'data-colour': colour ?? 'none', 'aria-checked': list.colour === colour ? 'true' : 'false',
          'aria-label': colour ? colourWord(colour) : t('noColour'), title: colour ? colourWord(colour) : t('noColour'), onclick: () => { menu = null; setList(list, 'colour', colour); } });
        return el('div', { class: 'list-menu', role: 'menu', 'aria-label': t('listActions', list.name), onkeydown },
          el('p', { class: 'menu-title', 'aria-hidden': 'true', text: t('listMenuTitle') }),
          item(t('menuAddCard'), () => { menu = null; openComposer(list.id, null); }),
          item(t('copyList'), () => openPanel(list, 'copy')),
          item(t('moveList'), () => openPanel(list, 'move')),
          item(t('moveAllCards'), () => openPanel(list, 'moveCards')),
          item(t('sortBy'), () => openPanel(list, 'sort')),
          el('hr', { role: 'separator' }),
          check(t('watchList'), list.watching, () => { menu = null; setList(list, 'watching', !list.watching); }),
          check(t('pinList'), list.pinned, () => { menu = null; setList(list, 'pinned', !list.pinned); }),
          item(t('collapseList'), () => { menu = null; setList(list, 'collapsed', true); }),
          item(t('setCardLimit'), () => openPanel(list, 'limit')),
          el('div', { role: 'group', class: 'swatches', 'aria-label': t('listColour') }, el('p', { class: 'menu-title', 'aria-hidden': 'true', text: t('listColour') }), swatch(null), listColours.map(swatch)),
          el('hr', { role: 'separator' }),
          item(t('archiveList'), () => archiveList(list, true)),
          item(t('archiveAllCards'), () => openPanel(list, 'archiveAll')),
          item(t('archiveCompleteCards'), () => openPanel(list, 'archiveComplete')));
      }
      const titles = { copy: 'copyList', move: 'moveList', moveCards: 'moveAllCards', sort: 'sortBy', limit: 'setCardLimit', archiveAll: 'archiveAllCards', archiveComplete: 'archiveCompleteCards' };
      const title = t(titles[panel]).replace(/…$/, '');
      const body = el('div', { class: 'panel-body' });
      const box = el('div', { class: 'list-menu panel', role: 'dialog', 'aria-label': title, onkeydown },
        el('div', { class: 'panel-head' }, el('button', { type: 'button', class: 'back', text: `${rtl ? '›' : '‹'} ${t('back')}`, onclick: () => openPanel(list, 'menu') }), el('p', { class: 'menu-title', text: title })), body);
      if (panel === 'copy') {
        const name = el('input', { type: 'text', id: 'copy-name', maxlength: '512', value: list.name });
        const go = () => { const named = name.value.trim(); if (!named) return name.focus(); menu = null; copyList(list, named); };
        name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); go(); } });
        body.append(el('label', { for: 'copy-name', text: t('listName') }), name, el('button', { type: 'button', class: 'primary', text: t('copyListButton'), onclick: go }));
        queueMicrotask(() => name.select());
      } else if (panel === 'move') body.append(...drawMovePanel(list));
      else if (panel === 'moveCards') {
        const others = board.lists.filter(one => one !== list);
        body.append(others.length
          ? el('div', { role: 'group', class: 'choices', 'aria-label': t('moveAllCardsTo') }, others.map(one => el('button', { type: 'button', dir: 'auto', text: one.name, onclick: () => { menu = null; moveAllCards(list, one); } })))
          : el('p', { class: 'empty', text: t('noOtherList') }));
      } else if (panel === 'sort') {
        body.append(el('div', { role: 'group', class: 'choices', 'aria-label': title },
          [['newest', 'sortNewest'], ['oldest', 'sortOldest'], ['name', 'sortName'], ['due', 'sortDue']].map(([by, word]) => el('button', { type: 'button', text: t(word), onclick: () => { menu = null; sortCards(list, by); } }))));
      } else if (panel === 'limit') {
        const limit = el('input', { type: 'number', id: 'card-limit', min: '1', max: '5000', step: '1', inputmode: 'numeric', value: list.cardLimit ?? '', 'aria-describedby': 'card-limit-hint' });
        const go = () => {
          const value = Number(limit.value);
          if (!Number.isInteger(value) || value < 1 || value > 5000) { limit.setCustomValidity(t('cardLimitHint')); limit.reportValidity(); return; }
          menu = null; setList(list, 'cardLimit', value);
        };
        limit.addEventListener('input', () => limit.setCustomValidity(''));
        limit.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); go(); } });
        body.append(el('label', { for: 'card-limit', text: t('cardLimit') }), limit, el('p', { class: 'hint-line', id: 'card-limit-hint', text: t('cardLimitHint') }),
          el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('save'), onclick: go }),
            list.cardLimit != null && el('button', { type: 'button', text: t('removeLimit'), onclick: () => { menu = null; setList(list, 'cardLimit', null); } })));
      } else {
        const which = panel === 'archiveAll' ? 'all' : 'complete';
        body.append(el('p', { text: t(which === 'all' ? 'archiveAllSure' : 'archiveCompleteSure') }),
          el('button', { type: 'button', class: 'danger', text: t('archiveCardsButton'), onclick: () => { menu = null; archiveCards(list, which); } }));
      }
      return box;
    }

    /** One change to what is set on a list, on the page at once and then saved. */
    function setList(list, field, value) {
      const before = list[field];
      list[field] = value;
      // A list pinned or unpinned goes to its place among the pinned ones or the others, as the board reads them.
      if (field === 'pinned') arrange(list);
      draw(`[data-list="${list.id}"] .list-menu-button, [data-list="${list.id}"] .expand`);
      write('PATCH', () => `lists/${list.id}`, { [field]: value }).then(changed => { if (!changed) list[field] = before; });
    }
    /** Puts a list where its group (pinned or not) and its saved position place it. */
    function arrange(list) {
      board.lists.splice(board.lists.indexOf(list), 1);
      const index = board.lists.findIndex(one => list.pinned ? !one.pinned || (one.position != null && one.position > list.position) : !one.pinned && one.position != null && one.position > list.position);
      board.lists.splice(index === -1 ? board.lists.length : index, 0, list);
    }

    /** The list's place among the lists of its group (pinned or not): this board's, or another's it may move to. */
    function drawMovePanel(list) {
      const boardSelect = el('select', { id: 'move-board' }, el('option', { value: board.id, text: t('currentBoard', board.name) }));
      const positionSelect = el('select', { id: 'move-position' });
      let target = { id: board.id, lists: board.lists };
      const fillPositions = () => {
        const group = target.lists.filter(one => one.pinned === list.pinned);
        const here = target.id === board.id ? group.indexOf(list) : -1;
        const count = here === -1 ? group.length + 1 : group.length;
        positionSelect.replaceChildren(...Array.from({ length: count }, (_, index) => el('option', { value: String(index), selected: index === (here === -1 ? count - 1 : here),
          text: index === here ? t('currentPosition', String(index + 1)) : String(index + 1) })));
      };
      fillPositions();
      // The Company's other boards the person may change lists on (a Member or Admin of it), read when the panel opens;
      // another board's lists when it is chosen. A board they only read or observe would refuse the move (#1642).
      api('GET', 'boards').then(boards => {
        for (const one of boards) if (one.id !== board.id && (one.role === 'admin' || one.role === 'member')) boardSelect.append(el('option', { value: one.id, dir: 'auto', text: one.name }));
      }, () => {});
      // Until the chosen board's lists are read, there is nothing to move to: Move waits for them.
      boardSelect.addEventListener('change', async () => {
        const chosen = boardSelect.value;
        target = null;
        move.disabled = true;
        positionSelect.replaceChildren();
        if (chosen === board.id) target = { id: board.id, lists: board.lists };
        else {
          try { const read = await api('GET', `boards/${chosen}`); if (boardSelect.value === chosen) target = { id: chosen, lists: read.lists }; }
          catch { if (boardSelect.value === chosen) say(t('loadFailed')); return; }
        }
        if (target?.id !== boardSelect.value) return;
        fillPositions();
        move.disabled = false;
      });
      const go = () => {
        if (target?.id !== boardSelect.value) return;
        const index = Number(positionSelect.value);
        menu = null;
        if (target.id === board.id) placeListAt(list, index);
        else moveListAway(list, target, index);
      };
      const move = el('button', { type: 'button', class: 'primary', text: t('moveListButton'), onclick: go });
      return [el('label', { for: 'move-board', text: t('boardLabel') }), boardSelect, el('label', { for: 'move-position', text: t('positionLabel') }), positionSelect, move];
    }

    /** A list moved on its board to a place among the lists of its group (pinned or not), saved between its new neighbours. */
    function placeListAt(list, index, focus = `[data-list="${list.id}"] .list-menu-button`) {
      if (board.lists.filter(one => one.pinned === list.pinned).indexOf(list) === index) return draw(focus);
      const group = board.lists.filter(one => one !== list && one.pinned === list.pinned);
      const before = group[index - 1], after = group[index];
      board.lists.splice(board.lists.indexOf(list), 1);
      board.lists.splice(after ? board.lists.indexOf(after) : before ? board.lists.indexOf(before) + 1 : list.pinned ? 0 : board.lists.filter(one => one.pinned).length, 0, list);
      draw(focus);
      moving.set(list, (moving.get(list) ?? 0) + 1);
      write('PATCH', () => `lists/${list.id}`, () => ({ position: between(before?.position, after?.position) }))
        .then(made => { if (made) list.position = made.position; })
        .finally(() => { if (moving.get(list) === 1) moving.delete(list); else moving.set(list, moving.get(list) - 1); });
    }
    /** A list moved to another board of the Company, with its cards, at a place among that board's lists. */
    function moveListAway(list, target, index) {
      const group = target.lists.filter(one => one.pinned === list.pinned);
      const position = between(group[index - 1]?.position, group[index]?.position);
      board.lists.splice(board.lists.indexOf(list), 1);
      if (composer?.list === list.id) composer = null;
      draw();
      write('PATCH', () => `lists/${list.id}`, { board: target.id, position });
    }
    /** A copy of a list, by the name given, right after it, with its cards; it is on the page once saved. */
    function copyList(list, name) {
      draw(`[data-list="${list.id}"] .list-menu-button`);
      write('POST', () => `lists/${list.id}/copy`, { name, board: boardId }).then(made => {
        if (!made) return;
        const copy = { ...made };
        delete copy.spreadOut;
        // After its list among the lists that are not pinned: right after it, or where its position puts it.
        const index = list.pinned ? board.lists.findIndex(one => !one.pinned && one.position != null && one.position > copy.position) : board.lists.indexOf(list) + 1;
        board.lists.splice(index === -1 ? board.lists.length : index, 0, copy);
        draw();
      });
    }
    /** Every card of a list to the end of another list of the board, in the order they were in. */
    function moveAllCards(list, target) {
      const cards = list.cards.splice(0);
      for (const card of cards) card.list = target.id;
      target.cards.push(...cards);
      draw(`[data-list="${target.id}"] .list-menu-button`);
      warnPast(target);
      write('POST', () => `lists/${list.id}/move-cards`, () => ({ list: target.id, board: boardId })).then(made => {
        if (!made) return;
        inSavedOrder(target, made.cards);
      });
    }
    /**
     * The cards a write answered with, given their saved positions and put in that order among the places they hold on
     * the page; a card added or moved there meanwhile keeps its own place. A card moved out of the list meanwhile is left
     * where it went: its later move, not this answer, says where it is.
     */
    function inSavedOrder(list, answered) {
      const at = new Map(answered.map(one => [one.id, one.position]));
      const slots = list.cards.flatMap((card, index) => at.has(card.id) ? [index] : []);
      for (const index of slots) list.cards[index].position = at.get(list.cards[index].id);
      const sorted = slots.map(index => list.cards[index]).sort((a, b) => a.position - b.position);
      slots.forEach((index, n) => { list.cards[index] = sorted[n]; });
      draw();
    }
    /** A list's cards sorted by the store, then put on the page in its order. */
    function sortCards(list, by) {
      draw(`[data-list="${list.id}"] .list-menu-button`);
      write('POST', () => `lists/${list.id}/sort`, { by, board: boardId }).then(made => {
        if (made?.cards.length) inSavedOrder(list, made.cards);
      });
    }
    /** A list's cards archived: all of them, or the complete ones. */
    function archiveCards(list, which) {
      const gone = card => which === 'all' || card.complete;
      // Among the board's archived cards (#1379), to be opened from Archived items.
      board.archivedCards.unshift(...list.cards.filter(gone).map(card => Object.assign(card, { archivedAt: new Date().toISOString() })));
      list.cards.splice(0, list.cards.length, ...list.cards.filter(card => !gone(card)));
      draw(`[data-list="${list.id}"] .list-menu-button`);
      write('POST', () => `lists/${list.id}/archive-cards`, { which, board: boardId }).then(made => {
        if (!made) return;
        const archived = new Set(made.cards);
        if (list.cards.some(card => archived.has(card.id))) { list.cards.splice(0, list.cards.length, ...list.cards.filter(card => !archived.has(card.id))); draw(); }
      });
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
        // A card has the whole shape of one the board reads (#1372), so it opens and is joined before a reload.
        const card = { id: `pending-${++pending}`, list: list.id, name, start: null, due: null, complete: false, repeat: null, reminder: null, description: '', members: [], labels: [],
          checklists: [], attachments: [], cover: null, stickers: [], number: null, template: false, mirrorOf: null, voters: [] };
        list.cards.splice(index, 0, card);
        warnPast(list);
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
        const list = { id: `pending-${++pending}`, name, archivedAt: null, colour: null, collapsed: false, pinned: false, cardLimit: null, watching: false, cards: [] };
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
        // Among its group: a pinned list before the first list that is not pinned at the latest (#1380).
        const later = one => !moving.has(one) && one.position != null && one.position > list.position;
        const index = board.lists.findIndex(one => one !== list && (list.pinned ? !one.pinned || later(one) : !one.pinned && later(one)));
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

    // ---------- the open card (#1372) ----------
    // A Plan card opens over its board at its own address (c/<card>), so a shared link opens it, and back closes it. In
    // it a Member edits the title in place, moves the card by pressing its list's name, adds and removes members (Space
    // joins or leaves), picks, searches, makes and edits labels in thirty colours (with a colour-blind mode, which is the
    // person's own), and sets a start date, a due date and time, a repeating rule and a reminder. The arrow keys go to the
    // previous or next card of its list. Every change goes through the same queue of writes as the board's.
    const myself = boardPage.dataset.person;
    const colours = JSON.parse(document.getElementById('colours')?.textContent || '[]');
    const colourOf = name => colours.find(colour => colour.name === name) ?? colours[0];
    const hueWords = { green: t('hueGreen'), yellow: t('hueYellow'), orange: t('hueOrange'), red: t('hueRed'), purple: t('huePurple'),
      blue: t('hueBlue'), sky: t('hueSky'), lime: t('hueLime'), pink: t('huePink'), black: t('hueBlack') };
    const colourWords = name => { const colour = colourOf(name); const hue = hueWords[colour.hue];
      return colour.shade === 'subtle' ? t('shadeSubtle', hue) : colour.shade === 'bold' ? t('shadeBold', hue) : hue; };
    const repeatWords = { daily: t('repeatDaily'), weekly: t('repeatWeekly'), monthly: t('repeatMonthly'), yearly: t('repeatYearly') };
    const reminderWords = { 0: t('reminderAtDue'), 5: t('reminderMinutes', '5'), 10: t('reminderMinutes', '10'), 15: t('reminderMinutes', '15'),
      60: t('reminderHour'), 120: t('reminderHours', '2'), 1440: t('reminderDay'), 2880: t('reminderDays', '2') };
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const language = document.documentElement.lang === 'ar' ? 'ar-EG' : 'en';
    const when = iso => new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
    const day = iso => new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(new Date(iso));
    const pad = number => String(number).padStart(2, '0');
    const localDate = at => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
    const localTime = at => `${pad(at.getHours())}:${pad(at.getMinutes())}`;
    const personOf = id => board.people.find(person => person.id === id) ?? { id, name: '?' };
    const initials = name => [...name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0] ?? '')].join('').toUpperCase() || '?';
    const labelText = label => label.name || colourWords(label.colour);

    /** The open card: its id, the popover open in it, and what the popovers hold while they are open. */
    let opened = null, popover = null, editing = null, search = '', windowKept = null;
    // The attachment shown in the viewer (#1375), the files of each card being sent, and whether files are dragged over.
    let viewing = null, droppingOver = false;
    // The link being typed in the Attach popover, kept while the board is drawn again under it (a change by someone else).
    let linkDraft = { url: '', text: '' };
    const attaching = new Map();
    const ownStickers = JSON.parse(document.getElementById('stickers')?.textContent || '[]');
    const stickerWords = name => t(`sticker${name[0].toUpperCase()}${name.slice(1)}`);
    /** The person's own uploaded stickers, read when the Stickers popover first opens. */
    let myStickers = null;
    // Its checklists (#1374): the item composer open (its checklist and what is typed), the item and the checklist title
    // being edited, and the item or checklist a popover is about.
    let addingItem = null, editingItem = null, renamingChecklist = null, popoverFor = null;
    /** The id each checklist or item added on the page was saved with, by the one it had until then (focus follows it). */
    const savedAs = new Map();
    /** Clears what the card's checklists hold open, when another card opens or this one closes. */
    const forgetChecklists = () => { addingItem = null; editingItem = null; renamingChecklist = null; popoverFor = null; };
    let colourBlind = boardPage.classList.contains('colour-blind');
    const cardOf = id => { for (const list of board?.lists ?? []) { const card = list.cards.find(one => one.id === id); if (card) return { card, list }; } return null; };
    /** A card on the board, or one of its archived cards (#1379), which opens saying it is archived. */
    const foundOf = id => {
      const found = cardOf(id);
      if (found) return found;
      const card = board?.archivedCards?.find(one => one.id === id);
      return card && listOf(card.list) ? { card, list: listOf(card.list), archived: true } : null;
    };
    const address = (path, replace = false) => {
      history[replace ? 'replaceState' : 'pushState']({ planBoard: true }, '', new URL(path, document.baseURI));
      dispatchEvent(new Event('planboard:address'));
    };

    /** Opens a card at its address: a new entry in the history, or in place of the one open (the arrows), so Back closes it. */
    function openCard(id, { push = true, replace = false } = {}) {
      if (!foundOf(id) || id.startsWith('pending-')) return;
      if (!opened) windowKept = document.activeElement;
      const another = opened !== id;
      opened = id; popover = null; editing = null; search = ''; viewing = null;
      if (another) startHistory(id);
      forgetChecklists();
      if (push) address(`c/${id}`, replace);
      drawCard();
      cardWindow.querySelector('.card-window').focus();
    }
    function closeCard(push = true) {
      if (!opened) return;
      const was = opened;
      opened = null; popover = null; editing = null; viewing = null; describing = null;
      startHistory(null);
      forgetChecklists();
      if (push) address(`b/${boardId}`);
      drawCard();
      const front = canvas.querySelector(`[data-card="${was}"]`);
      (front ?? (windowKept?.isConnected ? windowKept : null))?.focus();
    }
    // Back and forward walk the cards opened from the board and the board between them; the arrows walk in place.
    addEventListener('popstate', () => {
      const at = /\/c\/([0-9a-f-]{36})$/i.exec(location.pathname);
      if (at) openCard(at[1].toLowerCase(), { push: false }); else closeCard(false);
      dispatchEvent(new Event('planboard:address'));
    });

    /**
     * A change to the open card: drawn at once, then saved. The card's fields are put back as the store has them only from
     * the answer to its last change still waiting: an earlier answer does not know of the changes made after it, and
     * would undo them on the page. A form open in a popover (the dates, the move, a label being made or edited) is not
     * drawn again under the person's hands; the card behind it is, once the form closes.
     */
    const changing = new Map();
    // The Dates form is drawn again only when the card's stored dates are no longer those it shows (a repeating card
    // moved on by a mark of done saved meanwhile): it never shows dates the card does not have.
    let datesShown = null;
    const datesOf = card => card ? [card.start, card.due, card.repeat, card.reminder].join('|') : null;
    // The forms of the card's actions (#1379) and a form being filled in a checklist's popover (#1374: adding a checklist,
    // an item's due date) are not drawn again either: their choices are the person's.
    const forms = new Set(['move', 'copy', 'fromTemplate', 'mirror', 'checklist', 'item-due']);
    const redraw = () => {
      if (popover === 'dates' ? datesShown !== datesOf(cardOf(opened)?.card) : !forms.has(popover) && !editing) drawCard();
    };
    /**
     * @param path the path after the card's (from '' or '/'), or another path of the API, or a function giving it when the
     * write's turn comes
     * @param options `draw`: false saves without drawing the card again; `front`: the card front is drawn again too (a
     * checklist's change moves its badge); `saved`: given the answer as soon as it comes, before the card's fields are put
     * back (the ids and positions of what the change made); `path`: a function giving a whole path of its own (an
     * attachment's or a sticker's, which answer the card all the same); `headers`: go with a file sent as it is (#1375)
     */
    function saveCard(card, path, method, body, { draw: now = true, front = false, saved, path: at, headers } = {}) {
      if (now) { if (front) draw(); else drawCard(); }
      changing.set(card, (changing.get(card) ?? 0) + 1);
      const where = () => { if (at) return at(); const asked = typeof path === 'function' ? path() : path; return asked === '' || asked.startsWith('/') ? `cards/${card.id}${asked}` : asked; };
      return write(method, where, body, { headers }).then(made => {
        const left = changing.get(card) - 1;
        if (left) changing.set(card, left); else changing.delete(card);
        if (made) { saved?.(made); keepPositions(card, made); }
        if (!made || left) { if (!made) redrawFront(card); return made; }
        const badge = progressOf(card);
        for (const field of ['name', 'start', 'due', 'complete', 'repeat', 'reminder', 'members', 'labels', 'checklists', 'description', 'attachments', 'cover', 'stickers', 'number', 'template', 'voters']) card[field] = made[field];
        const answered = progressOf(card);
        if (answered.done !== badge.done || answered.total !== badge.total) draw(); else { redrawFront(card); redraw(); }
        return made;
      });
    }
    /** The saved positions of a card's checklists and items, from an answer: a later move works its number out from them. */
    function keepPositions(card, made) {
      const at = new Map((made.checklists ?? []).flatMap(checklist => [[checklist.id, checklist.position], ...checklist.items.map(item => [item.id, item.position])]));
      for (const checklist of card.checklists) {
        if (at.has(checklist.id)) checklist.position = at.get(checklist.id);
        for (const item of checklist.items) if (at.has(item.id)) item.position = at.get(item.id);
      }
    }
    /** A card front drawn again in its place, as its card now is (its cover, badges and stickers). */
    function redrawFront(card) {
      const was = canvas.querySelector(`[data-card="${card.id}"]`);
      if (!was || dragging) return;
      const front = drawFront(card);
      if (canChange) front.addEventListener('pointerdown', event => startDrag(event, front, 'card'));
      was.replaceWith(front);
    }
    function toggleMember(card, person) {
      const on = card.members.includes(person);
      card.members = on ? card.members.filter(one => one !== person) : [...card.members, person];
      return saveCard(card, on ? `/members/${person}` : '/members', on ? 'DELETE' : 'POST', on ? undefined : { person });
    }
    function toggleLabel(card, label) {
      const on = card.labels.includes(label.id);
      card.labels = on ? card.labels.filter(one => one !== label.id) : board.labels.filter(one => one.id === label.id || card.labels.includes(one.id)).map(one => one.id);
      // The label's id is read when the write's turn comes: one made a moment ago has its saved id by then.
      return saveCard(card, () => on ? `/labels/${label.id}` : '/labels', on ? 'DELETE' : 'POST', on ? undefined : () => ({ label: label.id }));
    }
    /** Space joins the card or leaves it: the open card, else the card front with focus or under the pointer. */
    let hovered = null;
    canvas.addEventListener('pointerover', event => { hovered = event.target.closest?.('[data-card]')?.dataset.card ?? null; });
    canvas.addEventListener('pointerleave', () => { hovered = null; });

    const cardWindow = el('div', { class: 'card-backdrop', hidden: true, onpointerdown: event => { if (event.target === cardWindow) closeCard(); } });
    boardPage.append(cardWindow);

    /** While a card is open the board behind it is inert: no pointer, focus or reader reaches it. */
    const boardInert = on => { for (const child of boardPage.children) if (child !== cardWindow) child.inert = on; };
    function drawCard() {
      if (!opened || !board) { cardWindow.hidden = true; cardWindow.replaceChildren(); boardInert(false); return; }
      const found = foundOf(opened);
      if (!found) { cardWindow.hidden = true; boardInert(false); return; }
      const { card, list } = found;
      // Focus inside the card stays on the control drawn in its place, or else on the card itself.
      const hadFocus = cardWindow.contains(document.activeElement);
      // A checklist or an item saved meanwhile has its id in place of the one it had on the page.
      const focused = hadFocus ? (document.activeElement.dataset.focus?.replace(/pending-\d+/g, id => savedAs.get(id) ?? id) ?? null) : null;
      const kept = cardWindow.querySelector('.popover input[type="search"]');
      const keptAt = kept ? [kept.selectionStart, kept.selectionEnd] : null;
      // The description being written keeps its place and its caret (#1373).
      const writing = describing && document.activeElement === describing.area ? [describing.area.selectionStart, describing.area.selectionEnd, describing.area.scrollTop] : null;
      // Text being typed in the card (an item, a checklist's title) keeps its caret where it was.
      const typing = hadFocus && document.activeElement.matches('textarea[data-focus], input[type="text"][data-focus]') ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
      // `typingIn`, what was being typed in the card's comments and activity (#1376), keeps its caret.
      const put = (box, typingIn = null, typedAt = null) => {
        cardWindow.replaceChildren(box);
        cardWindow.hidden = false;
        boardInert(true);
        // A popover about one checklist or item opens below what opened it.
        const anchor = popoverFor && box.querySelector(`[data-anchor="${popover}:${popoverFor}"]`);
        const shown = box.querySelector('.popover');
        if (anchor && shown) shown.style.insetBlockStart = `${anchor.offsetTop + anchor.offsetHeight + 4}px`;
        if (typingIn?.isConnected) { typingIn.focus(); if (typedAt) typingIn.setSelectionRange(...typedAt); }
        else {
          if (hadFocus) (focused && box.querySelector(`[data-focus="${focused}"]`) || box).focus();
          if (typing && document.activeElement.matches('textarea, input[type="text"]')) document.activeElement.setSelectionRange(...typing);
        }
        const searchInput = box.querySelector('.popover input[type="search"]');
        if (searchInput && keptAt) { searchInput.focus(); searchInput.setSelectionRange(...keptAt); }
        if (writing && describing?.area.isConnected) { describing.area.focus(); describing.area.setSelectionRange(writing[0], writing[1]); describing.area.scrollTop = writing[2]; }
      };
      if (card.mirrorOf) return put(drawMirror(card, list, found.archived));
      // An archived card is changed by nothing but being sent back to its board or deleted (#1379).
      const live = canChange && !found.archived;

      const head = el('header', { class: 'card-head' },
        live
          ? el('button', { type: 'button', class: 'card-list', 'data-focus': 'list', 'aria-haspopup': 'dialog', 'aria-expanded': String(popover === 'move'),
            'aria-label': t('moveFromList', list.name), onclick: () => { popover = popover === 'move' ? null : 'move'; drawCard(); } },
            t('inList'), el('bdi', { text: list.name }))
          : el('p', { class: 'card-list' }, t('inList'), el('bdi', { text: list.name })),
        el('button', { type: 'button', class: 'card-close', 'data-focus': 'close', 'aria-label': t('closeCard'), text: '×', onclick: () => closeCard() }));
      const title = live ? drawTitle(card) : el('h2', { id: 'card-title', class: 'card-title', dir: 'auto', text: card.name });

      const members = el('section', { class: 'card-field', 'aria-labelledby': 'card-members' }, el('h3', { id: 'card-members', text: t('members') }),
        el('ul', { class: 'faces' }, card.members.map(id => { const person = personOf(id);
          return el('li', {}, live
            ? el('button', { type: 'button', class: 'face', title: person.name, 'aria-label': t('removeCardMember', person.name), onclick: () => toggleMember(card, id) }, initials(person.name))
            : el('span', { class: 'face', title: person.name, 'aria-label': person.name, role: 'img' }, initials(person.name))); }),
          live && el('li', {}, el('button', { type: 'button', class: 'face add', 'data-focus': 'members', 'aria-label': t('addMembers'), text: '+', onclick: () => openPopover('members') }))));
      const labels = el('section', { class: 'card-field', 'aria-labelledby': 'card-labels' }, el('h3', { id: 'card-labels', text: t('labels') }),
        el('ul', { class: 'chips' }, board.labels.filter(label => card.labels.includes(label.id)).map(label => el('li', {}, chip(label))),
          live && el('li', {}, el('button', { type: 'button', class: 'chip add', 'data-focus': 'labels', 'aria-label': t('addLabels'), text: '+', onclick: () => openPopover('labels') }))),
        !canChange && colourBlindSwitch());
      const dates = el('section', { class: 'card-field', 'aria-labelledby': 'card-dates' }, el('h3', { id: 'card-dates', text: t('dates') }), drawDates(card, live));
      const cover = coverOf(card);
      const coverBand = cover && el('div', { class: `card-window-cover${cover.image ? ' image' : ''}`, 'data-cover-colour': cover.colour ?? undefined },
        cover.image ? el('img', { src: cover.image, alt: '' }) : null,
        live ? el('button', { type: 'button', class: 'cover-button', 'data-focus': 'cover', 'aria-haspopup': 'dialog', text: t('cover'), onclick: () => openPopover('cover') }) : null);

      // Votes (#1379): who voted, when the board has Voting on or the card has votes.
      const voted = card.voters.includes(myself);
      const votes = (board.voting || card.voters.length > 0) && el('section', { class: 'card-field', 'aria-labelledby': 'card-votes' }, el('h3', { id: 'card-votes', text: t('votes') }),
        el('p', { class: 'vote-count', text: votesSaid(card.voters.length) }),
        el('ul', { class: 'faces' }, card.voters.map(id => { const person = personOf(id); return el('li', {}, el('span', { class: 'face', title: person.name, 'aria-label': person.name, role: 'img' }, initials(person.name))); })));
      // Watching the card is the person's own, so anyone signed in who reads the board watches it (#1376).
      const watch = !visiting && !found.archived && el('button', { type: 'button', class: 'watch', 'data-focus': 'watch', 'aria-pressed': String(Boolean(card.watching)),
        text: card.watching ? `◉ ${t('watchingButton')}` : t('watch'), onclick: () => watchCard(card) });
      const actions = live ? el('div', { class: 'card-actions', role: 'group', 'aria-label': t('addToCard') },
        el('button', { type: 'button', 'data-focus': 'join', text: card.members.includes(myself) ? t('leave') : t('join'), onclick: () => toggleMember(card, myself) }),
        el('button', { type: 'button', 'data-focus': 'members-action', 'aria-haspopup': 'dialog', text: t('members'), onclick: () => openPopover('members') }),
        el('button', { type: 'button', 'data-focus': 'labels-action', 'aria-haspopup': 'dialog', text: t('labels'), onclick: () => openPopover('labels') }),
        el('button', { type: 'button', 'data-focus': 'dates-action', 'aria-haspopup': 'dialog', text: t('dates'), onclick: () => openPopover('dates') }),
        el('button', { type: 'button', 'data-focus': 'attach-action', 'aria-haspopup': 'dialog', text: t('attachmentAction'), onclick: () => openPopover('attach') }),
        el('button', { type: 'button', 'data-focus': 'cover-action', 'aria-haspopup': 'dialog', text: t('cover'), onclick: () => openPopover('cover') }),
        el('button', { type: 'button', 'data-focus': 'checklist-action', 'aria-haspopup': 'dialog', text: t('checklist'), onclick: () => openPopover('checklist') }),
        el('button', { type: 'button', 'data-focus': 'stickers-action', 'aria-haspopup': 'dialog', text: t('stickers'), onclick: () => { readMyStickers(); openPopover('stickers'); } }),
        board.voting && el('button', { type: 'button', 'data-focus': 'vote', 'aria-pressed': String(voted), text: voted ? t('unvote') : t('vote'), onclick: () => vote(card) }), watch)
        : watch && el('div', { class: 'card-actions', role: 'group', 'aria-label': t('cardActions') }, watch);
      const watchingMark = card.watching ? el('p', { class: 'watching-note' }, el('span', { class: 'mark watching-mark', 'aria-hidden': 'true', text: '◉' }), t('watchingCard')) : null;
      // The card's actions menu (#1379, story 53): move, copy, mirror, make template, merge, share and archive; an archived
      // card says so and is sent back to the board or deleted.
      const action = (focus, name, text) => el('button', { type: 'button', 'data-focus': focus, 'aria-haspopup': 'dialog', 'aria-expanded': String(popover === name), text, onclick: () => openPopover(name) });
      const cardMenu = el('div', { class: 'card-menu', role: 'group', 'aria-label': t('actions') },
        live && action('move-action', 'move', t('moveAction')),
        live && card.template && action('fromTemplate-action', 'fromTemplate', t('createFromTemplate')),
        live && action('copy-action', 'copy', t('copyAction')),
        live && action('mirror-action', 'mirror', t('mirrorAction')),
        live && el('button', { type: 'button', 'data-focus': 'template', 'aria-pressed': String(card.template), text: t('makeTemplate'), onclick: () => setTemplate(card) }),
        live && action('merge-action', 'merge', t('mergeAction')),
        !visitor && action('share-action', 'share', t('shareAction')),
        live && el('button', { type: 'button', 'data-focus': 'archive', text: t('archiveCard'), onclick: () => archiveCard(card) }));
      const archivedNote = found.archived && el('div', { class: 'archived-note', role: 'note' }, el('p', { text: t('cardArchived') }),
        canChange && el('div', { class: 'row' },
          el('button', { type: 'button', 'data-focus': 'restore', text: t('sendToBoard'), onclick: () => restoreCard(card) }),
          el('button', { type: 'button', class: 'danger', 'data-focus': 'delete-action', 'aria-haspopup': 'dialog', text: t('delete'), onclick: () => openPopover('delete') })));
      const badge = card.template && el('p', { class: 'template-note' }, el('span', { class: 'badge template', text: t('templateBadge') }), ' ', t('templateSaid'));

      // The card's comments and activity keep what is typed in them while the card is drawn again (drawHistory).
      const typingIn = historyBox.contains(document.activeElement) ? document.activeElement : null;
      const typedAt = typingIn && typeof typingIn.selectionStart === 'number' ? [typingIn.selectionStart, typingIn.selectionEnd, typingIn.selectionDirection] : null;
      const box = el('section', { class: 'card-window', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'card-title', tabindex: '-1', 'data-open-card': card.id,
        onkeydown: event => cardKeys(event, card, list, found.archived) },
        coverBand, head, archivedNote, badge, title, watchingMark, el('div', { class: 'card-fields' }, members, labels, dates, votes), drawDescription(card, live), drawChecklists(card),
        drawAttachments(card), actions, cardMenu, popover && drawPopover(card, list), historyBox,
        viewing && drawViewer(card), droppingOver && live ? el('div', { class: 'drop-here', text: t('dropFiles') }) : null);
      if (live) {
        // Files dragged onto the open card are attached to it, and so is a file pasted while it is open (#1375); one its
        // description's editor took as an image (#1373) is that editor's alone.
        box.addEventListener('dragover', event => {
          if (event.defaultPrevented || ![...(event.dataTransfer?.types ?? [])].includes('Files')) return;
          event.preventDefault();
          if (!droppingOver) { droppingOver = true; drawCard(); }
        });
        box.addEventListener('dragleave', event => { if (droppingOver && !box.contains(event.relatedTarget)) { droppingOver = false; drawCard(); } });
        box.addEventListener('drop', event => {
          if (event.defaultPrevented || !event.dataTransfer?.files?.length) return;
          event.preventDefault();
          droppingOver = false;
          for (const file of event.dataTransfer.files) upload(card, file);
          drawCard();
        });
        box.addEventListener('paste', event => {
          const pasted = [...(event.clipboardData?.files ?? [])];
          if (event.defaultPrevented || !pasted.length) return;
          event.preventDefault();
          for (const file of pasted) upload(card, file);
        });
      }
      // The viewer is modal: the card behind it is out of reach of the keyboard and of screen readers while it is open.
      if (viewing) for (const part of box.children) if (!part.classList.contains('viewer')) part.inert = true;
      put(box, typingIn, typedAt);
    }

    /**
     * A mirror card open (#1379): the card it shows, as the person may see it, a link to it, and the mirror's own acts,
     * Move, Share and Archive (or Send to board and Delete once archived).
     */
    function drawMirror(card, list, archived) {
      const mirror = card.mirror ?? { hidden: true };
      const live = canChange && !archived;
      const action = (focus, name, text) => el('button', { type: 'button', 'data-focus': focus, 'aria-haspopup': 'dialog', 'aria-expanded': String(popover === name), text, onclick: () => openPopover(name) });
      return el('section', { class: 'card-window', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'card-title', tabindex: '-1', 'data-open-card': card.id,
        onkeydown: event => cardKeys(event, card, list, archived) },
      el('header', { class: 'card-head' }, el('p', { class: 'card-list' }, t('inList'), el('bdi', { text: list.name })),
        el('button', { type: 'button', class: 'card-close', 'data-focus': 'close', 'aria-label': t('closeCard'), text: '×', onclick: () => closeCard() })),
      archived && el('div', { class: 'archived-note', role: 'note' }, el('p', { text: t('cardArchived') }),
        canChange && el('div', { class: 'row' },
          el('button', { type: 'button', 'data-focus': 'restore', text: t('sendToBoard'), onclick: () => restoreCard(card) }),
          el('button', { type: 'button', class: 'danger', 'data-focus': 'delete-action', 'aria-haspopup': 'dialog', text: t('delete'), onclick: () => openPopover('delete') }))),
      el('p', { class: 'mirror-note' }, el('span', { class: 'badge mirror', text: t('mirrorBadge') }), ' ', mirror.hidden ? t('mirrorHiddenSaid') : t('mirrorFrom', mirror.boardName)),
      el('h2', { id: 'card-title', class: 'card-title', dir: 'auto', text: mirror.hidden ? t('mirrorHidden') : mirror.name }),
      !mirror.hidden && el('div', { class: 'card-fields' },
        mirror.labels.length > 0 && el('ul', { class: 'chips', 'aria-label': t('labels') }, mirror.labels.map(label => el('li', {}, chip(label)))),
        mirror.due && el('p', {}, el('span', { class: 'muted', text: `${t('dueDate')} ` }), when(mirror.due), mirror.complete ? el('span', { class: 'badge done', text: t('complete') }) : null)),
      !mirror.hidden && el('p', {}, el('a', { href: `c/${mirror.id}`, 'data-focus': 'source', text: t('openMirrored') })),
      el('div', { class: 'card-menu', role: 'group', 'aria-label': t('actions') },
        live && action('move-action', 'move', t('moveAction')),
        !visitor && action('share-action', 'share', t('shareAction')),
        live && el('button', { type: 'button', 'data-focus': 'archive', text: t('archiveCard'), onclick: () => archiveCard(card) })),
      popover && drawPopover(card, list));
    }

    /** A card put among a list's cards where its saved position places it. */
    function placeByPosition(list, card) {
      const index = list.cards.findIndex(one => one.position != null && one.position > card.position);
      list.cards.splice(index === -1 ? list.cards.length : index, 0, card);
    }
    /** The open card archived (#1379): off its list, among the board's archived cards, and still open, saying so. */
    function archiveCard(card) {
      const found = cardOf(card.id);
      if (!found) return;
      found.list.cards.splice(found.list.cards.indexOf(found.card), 1);
      card.archivedAt = new Date().toISOString();
      board.archivedCards.unshift(card);
      popover = null;
      draw();
      saveCard(card, '', 'PATCH', { archived: true });
      cardWindow.querySelector('[data-focus="restore"]')?.focus();
    }
    /** An archived card sent back to its list, where its position places it. */
    function restoreCard(card) {
      const list = listOf(card.list);
      if (!list || !board.archivedCards.includes(card)) return;
      board.archivedCards.splice(board.archivedCards.indexOf(card), 1);
      card.archivedAt = null;
      placeByPosition(list, card);
      popover = null;
      draw();
      saveCard(card, '', 'PATCH', { archived: false });
      if (opened === card.id) cardWindow.querySelector('[data-focus="archive"]')?.focus();
    }
    /** The card made a template, or no longer one. */
    function setTemplate(card) {
      card.template = !card.template;
      draw();
      saveCard(card, '', 'PATCH', { template: card.template });
    }
    /** The person's vote on the card, given or taken back. */
    function vote(card) {
      const on = !card.voters.includes(myself);
      card.voters = on ? [...card.voters, myself] : card.voters.filter(one => one !== myself);
      draw();
      saveCard(card, '/vote', on ? 'PUT' : 'DELETE');
    }

    /**
     * Where a card goes (#1379): a board the person may change (this one first), one of its open lists and a position
     * in it. Another board's lists are read when it is chosen; until then there is nowhere to go.
     */
    function drawPlace(card, list, mode) {
      const boardSelect = el('select', { 'data-focus': `${mode}-board`, 'aria-label': t('boardLabel') }, el('option', { value: board.id, text: t('currentBoard', board.name) }));
      const listSelect = el('select', { 'data-focus': `${mode}-list`, 'aria-label': t('list') });
      const placeSelect = el('select', { 'data-focus': `${mode}-position`, 'aria-label': t('position') });
      let target = { id: board.id, name: board.name, lists: board.lists };
      // The card and its list are looked up when used: a board read again while the form is open has new ones.
      const now = () => cardOf(card.id) ?? { card, list };
      // This board's lists are read from the board as it is now: a reconnect reads it again while the form stays open.
      const into = () => (target?.id === board.id ? board.lists : target?.lists)?.find(one => one.id === listSelect.value);
      const others = chosen => mode === 'move' ? chosen.cards.filter(one => one.id !== card.id) : chosen.cards;
      const fillPlaces = () => {
        const chosen = into();
        if (!chosen) { placeSelect.replaceChildren(); return; }
        const here = now(), count = others(chosen).length + 1;
        const at = target.id === board.id && chosen.id === here.list.id ? here.list.cards.indexOf(here.card) + (mode === 'move' ? 0 : 1) : count - 1;
        placeSelect.replaceChildren(...Array.from({ length: count }, (_, index) => el('option', { value: String(index), selected: index === at,
          text: mode === 'move' && target.id === board.id && chosen.id === here.list.id && index === at ? t('currentPosition', String(index + 1)) : String(index + 1) })));
      };
      const fillLists = () => {
        const here = now().list.id;
        const first = target.id === board.id && target.lists.some(one => one.id === here) ? here : target.lists[0]?.id;
        listSelect.replaceChildren(...target.lists.map(one => el('option', { value: one.id, dir: 'auto', selected: one.id === first, text: one.name })));
        fillPlaces();
      };
      fillLists();
      api('GET', 'boards').then(boards => {
        for (const one of boards) if (one.id !== board.id && (one.role === 'admin' || one.role === 'member')) boardSelect.append(el('option', { value: one.id, dir: 'auto', text: one.name }));
      }, () => {});
      boardSelect.addEventListener('change', async () => {
        const chosen = boardSelect.value;
        target = null;
        listSelect.replaceChildren();
        placeSelect.replaceChildren();
        if (chosen === board.id) target = { id: board.id, name: board.name, lists: board.lists };
        else {
          try { const read = await api('GET', `boards/${chosen}`); if (boardSelect.value === chosen) target = { id: chosen, name: read.name, lists: read.lists }; }
          catch { if (boardSelect.value === chosen) say(t('loadFailed')); return; }
        }
        if (target?.id === boardSelect.value) fillLists();
      });
      listSelect.addEventListener('change', fillPlaces);
      return {
        fields: [el('label', { class: 'field' }, t('boardLabel'), boardSelect), el('label', { class: 'field' }, t('list'), listSelect), el('label', { class: 'field' }, t('position'), placeSelect)],
        /** The place chosen, or null while another board's lists are still being read. */
        chosen: () => {
          const chosen = into();
          if (!target || target.id !== boardSelect.value || !chosen) return null;
          const index = Number(placeSelect.value), rest = others(chosen);
          return { board: target.id, boardName: target.name, list: chosen, index, before: rest[index - 1], after: rest[index] };
        },
      };
    }
    function openPopover(name, about = null) {
      popover = popover === name && popoverFor === about ? null : name; popoverFor = popover ? about : null; editing = null; search = ''; linkDraft = { url: '', text: '' };
      drawCard(); cardWindow.querySelector('.popover input, .popover select, .popover button')?.focus();
    }

    /** A label as a chip: its colour, its name, and in colour-blind mode its hue's pattern. */
    function chip(label, extra = {}) {
      const colour = colourOf(label.colour);
      return el('span', { class: `chip label pattern-${colour.hue}`, dir: 'auto', style: `--label: ${colour.value}; --ink: ${colour.ink}`, title: labelText(label), ...extra }, label.name || el('span', { class: 'visually-hidden', text: colourWords(label.colour) }));
    }
    // The person's settings are saved one after another, in the order they were changed, so the last change is the one kept.
    let settingsSaved = Promise.resolve();
    function colourBlindSwitch() {
      return el('label', { class: 'switch' }, el('input', { type: 'checkbox', checked: colourBlind, 'data-focus': 'colour-blind', onchange: event => {
        colourBlind = event.target.checked;
        boardPage.classList.toggle('colour-blind', colourBlind);
        const value = colourBlind;
        settingsSaved = settingsSaved.then(() => api('PUT', 'me/settings', { colourBlind: value })).catch(() => say(t('saveFailed')));
      } }), t('colourBlind'));
    }

    // ---------- a board's labels (#1372, #1646) ----------
    // Made, edited and deleted from the open card's labels and from the board menu's (#1646), the same way: the page
    // has the change at once, and it is saved through the board's queue of writes, an activity entry each, which the
    // store sends to everyone on the board.
    /** Shown again wherever the board's labels are drawn, once a label made has the store's id. */
    function labelsShown() { redraw(); if (menuOpen && menuPanel === 'labels' && !labelEditing) drawBoardMenu(); }
    function makeLabel(fields) {
      const label = { id: `pending-${++pending}`, ...fields };
      board.labels.push(label);
      write('POST', `boards/${board.id}/labels`, fields).then(made => {
        if (!made) return;
        for (const one of board.lists.flatMap(each => each.cards)) one.labels = one.labels.map(id => id === label.id ? made.id : id);
        label.id = made.id;
        labelsShown();
      });
      return label;
    }
    function changeLabel(label, fields) {
      Object.assign(label, fields);
      write('PATCH', () => `labels/${label.id}`, fields, { gone: 'labelGone' });
    }
    function deleteLabel(label) {
      board.labels.splice(board.labels.indexOf(label), 1);
      for (const one of board.lists.flatMap(each => each.cards)) one.labels = one.labels.filter(id => id !== label.id);
      write('DELETE', () => `labels/${label.id}`, undefined, { gone: 'labelGone' });
    }
    /**
     * The form a label is made or edited in: how it will look, its title, its thirty colours, and Create or Save, Back and
     * Delete. `editing` holds what is typed ({id, name, colour}, id null for a new label); `redraw` draws the form again,
     * and `root` is what it is drawn in; `back` leaves it; `made` is told of a label made.
     */
    function labelForm(editing, { redraw: again, root, back, made = () => {} }) {
      const name = el('input', { type: 'text', value: editing.name, maxlength: '100', dir: 'auto', 'aria-label': t('labelTitle'), 'data-focus': 'label-title' });
      name.addEventListener('input', () => { editing.name = name.value; preview.replaceWith(preview = chip({ name: editing.name.trim(), colour: editing.colour }, { 'aria-hidden': 'true' })); });
      let preview = chip({ name: editing.name.trim(), colour: editing.colour }, { 'aria-hidden': 'true' });
      const grid = el('div', { class: 'colours', role: 'radiogroup', 'aria-label': t('selectColour') }, colours.map(colour => el('button', { type: 'button', role: 'radio',
        class: `swatch pattern-${colour.hue}`, style: `--label: ${colour.value}; --ink: ${colour.ink}`, 'aria-checked': String(editing.colour === colour.name), 'aria-label': colourWords(colour.name), title: colourWords(colour.name),
        onclick: () => { editing.colour = colour.name; again(); root().querySelector('.colours [aria-checked="true"]')?.focus(); } })));
      const save = () => {
        // Its name as the store keeps it, its spaces folded, so the page searches the name that was saved.
        const fields = { name: editing.name.replace(/\s+/g, ' ').trim(), colour: editing.colour };
        const label = editing.id && board.labels.find(one => one.id === editing.id);
        if (label) changeLabel(label, fields);
        else if (!editing.id) made(makeLabel(fields));
        // Deleted by someone else while it was being edited: nothing is saved, and the person is told.
        else say(t('labelGone'));
        back();
      };
      const remove = () => {
        const label = board.labels.find(one => one.id === editing.id);
        if (label) deleteLabel(label);
        else say(t('labelGone'));
        back();
      };
      return [el('div', { class: 'preview' }, preview),
        el('label', { class: 'field' }, t('labelTitle'), name),
        el('p', { class: 'field-name', text: t('selectColour') }), grid,
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: editing.id ? t('save') : t('create'), onclick: save }),
          el('button', { type: 'button', text: t('back'), onclick: back }),
          editing.id ? el('button', { type: 'button', class: 'danger', text: t('deleteLabel'), onclick: remove }) : null)];
    }

    function drawTitle(card) {
      const text = el('textarea', { id: 'card-title', class: 'card-title', rows: '1', dir: 'auto', maxlength: '16384', 'aria-label': t('cardTitle'), 'data-focus': 'title' });
      text.value = card.name;
      const fit = () => { text.style.height = 'auto'; text.style.height = `${text.scrollHeight}px`; };
      queueMicrotask(fit);
      text.addEventListener('input', fit);
      const finish = keep => {
        const name = text.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
        if (keep && name && name !== card.name) {
          card.name = name;
          const front = canvas.querySelector(`[data-card="${card.id}"]`);
          if (front) { front.querySelector('.card-name').textContent = name; front.setAttribute('aria-label', t('openCard', name)); }
          // Saved without drawing the card again now: the control the person pressed to leave the title still gets the press.
          saveCard(card, '', 'PATCH', { name }, { draw: false });
        } else text.value = card.name;
      };
      text.addEventListener('keydown', event => {
        // Enter or Escape leaves the title, and the keys go on to the card: the arrows, Space and Escape work at once.
        if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); text.blur(); cardWindow.querySelector('.card-window')?.focus(); }
        else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); text.value = card.name; text.blur(); cardWindow.querySelector('.card-window')?.focus(); }
      });
      text.addEventListener('blur', () => finish(true));
      return text;
    }

    /** A card's dates; its mark of done changed here when `editable`. */
    function drawDates(card, editable) {
      if (!card.start && !card.due) return el('p', { class: 'empty', text: t('noDates') });
      const parts = [];
      if (card.start) parts.push(el('p', {}, el('span', { class: 'muted', text: `${t('startDate')} ` }), day(card.start)));
      if (card.due) {
        parts.push(el('p', { class: 'due' },
          editable ? el('input', { type: 'checkbox', checked: card.complete, 'data-focus': 'due-complete', 'aria-label': t('markDueComplete'),
            onchange: event => { const due = card.due; card.complete = event.target.checked; saveCard(card, '', 'PATCH', { complete: card.complete, due }); } }) : null,
          el('span', { class: 'muted', text: `${t('dueDate')} ` }), when(card.due),
          card.complete ? el('span', { class: 'badge done', text: t('complete') }) : new Date(card.due) < new Date() ? el('span', { class: 'badge overdue', text: t('overdue') }) : null));
        if (card.repeat) parts.push(el('p', {}, el('span', { class: 'muted', text: `${t('repeat')} ` }), repeatWords[card.repeat]));
        if (card.reminder !== null) parts.push(el('p', {}, el('span', { class: 'muted', text: `${t('reminder')} ` }), reminderWords[card.reminder]));
      }
      return el('div', { class: 'dates' }, parts);
    }

    // ---------- a card's description (#1373, spec #1365 story 42) ----------
    // The description is the Markdown a person writes, kept as written and drawn from it (markdown.js) as elements, never
    // as HTML. Pressing it, or "Add a more detailed description", opens its editor: a toolbar, `/` for its commands
    // (headings, lists, a quote, a code block, a divider, a link, a mention, an emoji, an image), `@` for the board's
    // people, `:` and two letters for emoji, and images pasted, dropped or chosen, each saved as the card's file and
    // written into the text where it was put. Save (or Ctrl+Enter) saves it as one change; Cancel (or Escape) leaves it
    // as it was. What is being written is kept while the page is open, through the card closing and others' changes, until
    // it is saved or cancelled.
    const { read: readMarkdown, emoji } = globalThis.planBoardMarkdown;
    /** What is being written in each card's description, by the card's id. */
    const drafts = new Map();
    // The images on their way to each card, so a card closed and opened again still waits for them before it saves.
    const uploading = new Map();
    // Each card's latest description sent, so a save that fails after a later one was sent brings back nothing.
    const sent = new Map();
    let uploaded = 0;
    /** The open card's description editor while it is open: kept whole across the card being drawn again. */
    let describing = null;
    const largestImage = 10 * 1024 * 1024;
    const imageTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

    /** A description's Markdown drawn as elements. */
    /** Markdown drawn as elements: a description, or a comment with the people it mentions as the Add-on read them (#1376). */
    function drawMarkdown(markdown, known = []) {
      const inline = (pieces, linked = false) => pieces.map(piece => {
        switch (piece.kind) {
          case 'text': return piece.text;
          case 'break': return el('br');
          case 'strong': return el('strong', {}, inline(piece.inline, linked));
          case 'em': return el('em', {}, inline(piece.inline, linked));
          case 'del': return el('del', {}, inline(piece.inline, linked));
          case 'code': return el('code', { text: piece.text });
          case 'link': return el('a', { href: piece.href, target: '_blank', rel: 'noopener noreferrer' }, inline(piece.inline, true));
          // An image opens whole from its own link, but inside a link, which it is then part of.
          case 'image': { const image = el('img', { src: piece.src, alt: piece.alt, loading: 'lazy' });
            return linked ? image : el('a', { href: piece.src, target: '_blank', rel: 'noopener noreferrer', class: 'image' }, image); }
          // A mention names one of the board's people as the board knows them now.
          case 'mention': { const person = board.people.find(one => one.id === piece.person) ?? known.find(one => one.id === piece.person);
            // Only one of the board's people is a mention; any other reads as the Markdown it is.
            return person ? el('bdi', { class: 'mention', 'data-person': piece.person, text: `@${person.name}` }) : `[@${piece.name}](mention:${piece.person})`; }
          default: return null;
        }
      });
      const block = part => {
        switch (part.kind) {
          case 'heading': return el('p', { class: `heading h${part.level}`, role: 'heading', 'aria-level': String(3 + part.level), dir: 'auto' }, inline(part.inline));
          case 'paragraph': return el('p', { dir: 'auto' }, inline(part.inline));
          // A list reads in the direction of its own words, its marks on the side it starts from.
          case 'list': return el(part.ordered ? 'ol' : 'ul', { dir: 'auto', start: part.ordered && part.start !== 1 ? String(part.start) : undefined }, part.items.map(item => el('li', {}, item.map(block))));
          case 'quote': return el('blockquote', {}, part.blocks.map(block));
          case 'code': return el('pre', { dir: 'ltr' }, el('code', { text: part.text }));
          case 'rule': return el('hr');
          default: return null;
        }
      };
      return readMarkdown(markdown).map(block);
    }

    /** A card's description (#1373), written in its editor only where the card may be changed: never once archived (#1379). */
    function drawDescription(card, editable) {
      const section = el('section', { class: 'card-description', 'aria-labelledby': 'card-description' });
      const head = el('div', { class: 'description-head' }, el('h3', { id: 'card-description', text: t('description') }));
      section.append(head);
      if (editable && drafts.has(card.id)) { section.append(editorFor(card).root); return section; }
      if (card.description) {
        if (editable) head.append(el('button', { type: 'button', class: 'edit-description', 'data-focus': 'description-edit', text: t('edit'), onclick: () => startDescribing(card) }));
        // Pressing the description opens it for writing, but for a link or an image in it, or text being selected.
        section.append(el('div', { class: 'markdown', onclick: event => {
          if (editable && !event.target.closest('a') && !String(getSelection()).trim()) startDescribing(card);
        } }, drawMarkdown(card.description)));
      } else if (editable) section.append(el('button', { type: 'button', class: 'add-description', 'data-focus': 'description-edit', text: t('addDescription'), onclick: () => startDescribing(card) }));
      else section.append(el('p', { class: 'empty', text: t('noDescription') }));
      return section;
    }
    function startDescribing(card) {
      if (!drafts.has(card.id)) drafts.set(card.id, card.description);
      drawCard();
      const area = describing?.area;
      if (area) { area.focus(); area.setSelectionRange(area.value.length, area.value.length); }
    }
    /** Leaves the editor: its text saved as the card's description, or let go. */
    function stopDescribing(save) {
      if (!describing) return;
      const { card: id, area } = describing;
      if (save && uploading.get(id) > 0) { say(t('imagesUploading')); return; }
      drafts.delete(id);
      describing = null;
      const found = cardOf(id);
      if (save && found) {
        const description = area.value.trim() ? area.value.replace(/\r\n?/g, '\n') : '';
        const before = found.card.description;
        if (description !== before) {
          found.card.description = description;
          // The card front's badge follows at once.
          draw();
          // Not saved, the text written is kept as the card's draft again, unless it was sent again or a new draft was
          // started meanwhile.
          const mine = (sent.get(id) ?? 0) + 1;
          sent.set(id, mine);
          saveCard(found.card, '', 'PATCH', { description }, { draw: false }).then(made => {
            if (made || sent.get(id) !== mine || drafts.has(id)) return;
            if (found.card.description === description) found.card.description = before;
            drafts.set(id, area.value);
            draw();
            if (opened === id) drawCard();
          });
        }
      }
      drawCard();
      cardWindow.querySelector('[data-focus="description-edit"]')?.focus();
    }

    /** The commands `/` offers, in the order they are listed. */
    const commands = [
      ['heading1', 'commandHeading1'], ['heading2', 'commandHeading2'], ['heading3', 'commandHeading3'], ['bulleted', 'commandBulleted'],
      ['numbered', 'commandNumbered'], ['quote', 'commandQuote'], ['code', 'commandCode'], ['divider', 'commandDivider'],
      ['link', 'commandLink'], ['mention', 'commandMention'], ['emoji', 'commandEmoji'], ['image', 'commandImage'],
    ].map(([name, word]) => ({ name, word: t(word) }));

    /** The open card's description editor, made once and kept while it is open. */
    function editorFor(card) {
      if (describing?.card === card.id) return describing;
      const id = card.id;
      const restored = drafts.get(id) !== card.description;
      const area = el('textarea', { class: 'description-input', dir: 'auto', rows: '8', maxlength: '16384', 'data-focus': 'description', 'aria-label': t('description'),
        placeholder: t('descriptionPlaceholder'), 'aria-autocomplete': 'list', 'aria-controls': 'description-suggestions' });
      area.value = drafts.get(id) ?? '';
      const suggestions = el('ul', { id: 'description-suggestions', class: 'suggestions', role: 'listbox', hidden: true });
      const chooser = el('input', { type: 'file', accept: imageTypes.join(','), multiple: true, hidden: true, tabindex: '-1',
        onchange: () => { upload([...chooser.files]); chooser.value = ''; } });
      const save = el('button', { type: 'button', class: 'primary', 'data-focus': 'description-save', text: t('save'), onclick: () => stopDescribing(true) });
      const tool = (word, text, act) => el('button', { type: 'button', 'aria-label': t(word), title: t(word), text,
        // The press leaves the caret where it was in the text.
        onpointerdown: event => event.preventDefault(), onclick: act });
      const toolbar = el('div', { class: 'toolbar', role: 'toolbar', 'aria-label': t('formatting') },
        tool('bold', 'B', () => wrap('**', t('boldText'))), tool('italic', 'I', () => wrap('_', t('italicText'))),
        tool('commandHeading2', 'H', () => run('heading2')), tool('commandBulleted', '•', () => run('bulleted')), tool('commandNumbered', '1.', () => run('numbered')),
        tool('commandLink', '🔗', () => run('link')), tool('commandMention', '@', () => run('mention')), tool('commandEmoji', '☺', () => run('emoji')),
        tool('commandImage', '🖼', () => run('image')));
      const root = el('div', { class: 'description-editor' }, toolbar, el('div', { class: 'suggest-at' }, area, suggestions), chooser,
        restored ? el('p', { class: 'hint draft', text: t('draftKept') }) : null,
        el('p', { class: 'hint', text: t('descriptionHint') }),
        el('div', { class: 'row' }, save, el('button', { type: 'button', text: t('cancel'), onclick: () => stopDescribing(false) })));
      const editor = { card: id, area, root, suggest: null, settle: null };
      save.disabled = uploading.get(id) > 0;
      describing = editor;

      /** What is typed is kept, and what is typed before the caret may open a list of suggestions. */
      const changed = () => { drafts.set(id, area.value); lookup(); };
      /** The text from `from` to `to` replaced, as typing it would (so Undo takes it back), and what to select after. */
      const put = (from, to, text, selectFrom = from + text.length, selectTo = selectFrom) => {
        area.focus();
        area.setSelectionRange(from, to);
        if (!(text ? document.execCommand('insertText', false, text) : from === to || document.execCommand('delete'))) area.setRangeText(text, from, to, 'end');
        area.setSelectionRange(selectFrom, selectTo);
        changed();
      };
      const wrap = (mark, placeholder) => {
        const { selectionStart: from, selectionEnd: to } = area;
        const inner = area.value.slice(from, to) || placeholder;
        put(from, to, `${mark}${inner}${mark}`, from + mark.length, from + mark.length + inner.length);
      };
      /** The caret's line begun with `mark` in place of the mark it had (a heading's, a list's, a quote's). */
      const prefix = mark => {
        const caret = area.selectionStart;
        const start = area.value.lastIndexOf('\n', caret - 1) + 1;
        const had = /^(?:#{1,6} |[-*+] |\d{1,9}[.)] |> )?/.exec(area.value.slice(start))[0];
        put(start, start + had.length, mark, Math.max(start + mark.length, caret - had.length + mark.length));
      };
      /** A block on lines of its own, a blank line before it. */
      const block = (text, inside = text.length) => {
        const { selectionStart: from, selectionEnd: to, value } = area;
        const before = from === 0 ? '' : value.slice(0, from).endsWith('\n\n') ? '' : value[from - 1] === '\n' ? '\n' : '\n\n';
        const after = to === value.length || value[to] === '\n' ? '' : '\n';
        put(from, to, `${before}${text}${after}`, from + before.length + inside);
      };
      let emojiAsked = -1;
      const run = name => {
        const { selectionStart: from, selectionEnd: to, value } = area;
        const selected = value.slice(from, to);
        switch (name) {
          case 'heading1': return prefix('# ');
          case 'heading2': return prefix('## ');
          case 'heading3': return prefix('### ');
          case 'bulleted': return prefix('- ');
          case 'numbered': return prefix('1. ');
          case 'quote': return prefix('> ');
          case 'code': return block(`\`\`\`\n${selected}\n\`\`\``, 4 + selected.length);
          case 'divider': return block('---\n');
          case 'link': { const text = selected || t('linkText'); return put(from, to, `[${text}](https://)`, from + text.length + 3, from + text.length + 11); }
          // A mention or an emoji begins as its mark, and the list of people or emoji opens on it.
          case 'mention': return put(from, to, `${from > 0 && !/\s/.test(value[from - 1]) ? ' ' : ''}@`);
          case 'emoji': { const space = from > 0 && !/\s/.test(value[from - 1]) ? ' ' : ''; emojiAsked = from + space.length; return put(from, to, `${space}:`); }
          case 'image': return chooser.click();
        }
      };

      // ---------- the list `/`, `@` and `:` open ----------
      const shown = () => editor.suggest && editor.suggest.items.length > 0;
      function lookup() {
        const caret = area.selectionStart;
        const before = area.value.slice(0, caret);
        let found;
        if (caret !== area.selectionEnd) editor.suggest = null;
        else if ((found = /(?:^|\s)\/([\p{L}\p{N}]{0,20})$/u.exec(before))) {
          const query = found[1].toLocaleLowerCase();
          editor.suggest = { kind: 'command', from: caret - found[1].length - 1, items: commands.filter(one => one.word.toLocaleLowerCase().includes(query) || one.name.startsWith(query)) };
        } else if ((found = /(?:^|\s)@([^\s@[\]()]{0,40})$/u.exec(before))) {
          const query = found[1].toLocaleLowerCase();
          editor.suggest = { kind: 'mention', from: caret - found[1].length - 1, items: board.people.filter(one => one.name.toLocaleLowerCase().includes(query)).slice(0, 8) };
        } else if ((found = /(?:^|\s):([a-z0-9_+-]{0,30})$/i.exec(before)) && (found[1].length >= 2 || emojiAsked === caret - found[1].length - 1)) {
          const query = found[1].toLowerCase();
          editor.suggest = { kind: 'emoji', from: caret - found[1].length - 1, items: [...emoji.filter(one => one.name.startsWith(query)), ...emoji.filter(one => !one.name.startsWith(query) && one.name.includes(query))].slice(0, 8) };
        } else editor.suggest = null;
        if (editor.suggest) editor.suggest.index = 0;
        showSuggestions();
      }
      function showSuggestions() {
        const open = shown();
        suggestions.hidden = !open;
        if (!open) { area.removeAttribute('aria-activedescendant'); suggestions.replaceChildren(); return; }
        const { kind, items, index } = editor.suggest;
        suggestions.setAttribute('aria-label', t(kind === 'command' ? 'commands' : kind === 'mention' ? 'boardMembers' : 'commandEmoji'));
        suggestions.replaceChildren(...items.map((item, at) => el('li', { id: `suggestion-${at}`, role: 'option', 'aria-selected': String(at === index),
          onpointerdown: event => event.preventDefault(), onclick: () => { editor.suggest.index = at; pick(); } },
        kind === 'command' ? item.word
          : kind === 'mention' ? [el('span', { class: 'face', 'aria-hidden': 'true' }, initials(item.name)), el('bdi', { text: item.name })]
            : [el('span', { class: 'emoji', 'aria-hidden': 'true', text: item.character }), el('span', { dir: 'ltr', text: `:${item.name}:` })])));
        area.setAttribute('aria-activedescendant', `suggestion-${index}`);
      }
      function pick() {
        const { kind, from, items, index } = editor.suggest;
        const item = items[index];
        const caret = area.selectionStart;
        editor.suggest = null;
        emojiAsked = -1;
        if (kind === 'command') { put(from, caret, ''); run(item.name); return; }
        // A mention keeps the person's id with the name they had, so it still names them if they change it.
        if (kind === 'mention') { put(from, caret, `[@${item.name.replace(/[[\]]/g, '')}](mention:${item.id}) `); return; }
        put(from, caret, item.character);
      }

      // ---------- images: pasted, dropped or chosen ----------
      /** Puts an image's address, or nothing if it was not saved, where the line saying it was on its way is. */
      editor.settle = (waiting, now) => {
        save.disabled = uploading.get(id) > 0;
        const at = area.value.indexOf(waiting);
        if (at === -1) return;
        // Written where the person is not, it takes nothing of theirs: not the focus, nor what they are typing elsewhere.
        if (document.activeElement !== area) { area.setRangeText(now, at, at + waiting.length, 'preserve'); drafts.set(id, area.value); return; }
        const caret = [area.selectionStart, area.selectionEnd];
        put(at, at + waiting.length, now);
        const moved = position => position >= at + waiting.length ? position - waiting.length + now.length : position;
        area.setSelectionRange(moved(caret[0]), moved(caret[1]));
      };
      function upload(files) {
        for (const file of files) {
          if (!imageTypes.includes(file.type)) { say(t('imageOnly')); continue; }
          if (file.size > largestImage) { say(t('imageTooLarge')); continue; }
          // Where it goes is held by a line saying it is on its way, which its address replaces once it is saved.
          const name = (file.name || 'image').replace(/[[\]\r\n]/g, ' ');
          const waiting = `![${t('uploadingImage', name)}](uploading-${++uploaded})`;
          const { selectionStart: from, selectionEnd: to } = area;
          put(from, to, waiting);
          uploading.set(id, (uploading.get(id) ?? 0) + 1);
          save.disabled = true;
          write('POST', `cards/${id}/files?name=${encodeURIComponent(file.name || 'image')}`, file).then(made => {
            uploading.set(id, uploading.get(id) - 1);
            const now = made ? `![${name}](${made.address})` : '';
            // In the card's editor if it is open, else in the draft kept while the card was closed; text that was
            // saved or let go meanwhile is left as it is.
            if (describing?.card === id) describing.settle(waiting, now);
            else if (drafts.has(id)) drafts.set(id, drafts.get(id).replace(waiting, () => now));
          });
        }
      }
      area.addEventListener('paste', event => {
        const files = [...(event.clipboardData?.files ?? [])].filter(file => file.type.startsWith('image/'));
        if (!files.length) return;
        event.preventDefault();
        upload(files);
      });
      area.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
      area.addEventListener('drop', event => {
        const files = [...(event.dataTransfer?.files ?? [])];
        if (!files.length) return;
        event.preventDefault();
        upload(files);
      });

      area.addEventListener('input', changed);
      area.addEventListener('click', lookup);
      area.addEventListener('keyup', event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) lookup(); });
      area.addEventListener('blur', () => { editor.suggest = null; showSuggestions(); });
      area.addEventListener('keydown', event => {
        if (event.isComposing) return;
        const mod = event.ctrlKey || event.metaKey;
        if (shown()) {
          const { items } = editor.suggest;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            editor.suggest.index = (editor.suggest.index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
            showSuggestions();
            return;
          }
          if ((event.key === 'Enter' && !mod) || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); pick(); return; }
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); editor.suggest = null; emojiAsked = -1; showSuggestions(); return; }
        }
        // Escape leaves the description as it was, and the card stays open.
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); stopDescribing(false); return; }
        if (mod && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); stopDescribing(true); return; }
        if (mod && !event.shiftKey && !event.altKey && (event.key === 'b' || event.key === 'i')) { event.preventDefault(); if (event.key === 'b') wrap('**', t('boldText')); else wrap('_', t('italicText')); }
      });
      return editor;
    }

    function drawPopover(card, list) {
      const close = () => {
        const was = popover, about = popoverFor;
        popover = null; popoverFor = null; editing = null; drawCard();
        cardWindow.querySelector(about ? `[data-anchor="${was}:${about}"]` : `[data-focus="${was}"], [data-focus="${was}-action"]`)?.focus();
      };
      const shell = (title, ...body) => el('div', { class: 'popover', role: 'dialog', 'aria-label': title,
        onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } } },
      el('div', { class: 'popover-head' }, el('h3', { text: title }), el('button', { type: 'button', class: 'close', 'aria-label': t('close'), text: '×', onclick: close })), ...body);
      const searchBox = placeholder => {
        const input = el('input', { type: 'search', value: search, placeholder, 'aria-label': placeholder, dir: 'auto' });
        input.addEventListener('input', () => { search = input.value; drawCard(); });
        return input;
      };
      const matches = text => text.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());

      if (popover === 'members') {
        const people = board.people.filter(person => matches(person.name));
        return shell(t('members'), searchBox(t('searchMembers')),
          el('h4', { text: t('boardMembers') }),
          people.length ? el('ul', { class: 'picks' }, people.map(person => el('li', {}, el('button', { type: 'button', 'data-focus': `person-${person.id}`, 'aria-pressed': String(card.members.includes(person.id)),
            onclick: () => toggleMember(card, person.id) }, el('span', { class: 'face', 'aria-hidden': 'true' }, initials(person.name)), el('bdi', { text: person.name }),
            card.members.includes(person.id) ? el('span', { class: 'tick', 'aria-hidden': 'true', text: '✓' }) : null)))) : el('p', { class: 'empty', text: t('noMatches') }));
      }
      if (popover === 'labels' && !editing) {
        const shown = board.labels.filter(label => matches(labelText(label)));
        return shell(t('labels'), searchBox(t('searchLabels')),
          shown.length ? el('ul', { class: 'picks labels' }, shown.map(label => el('li', {},
            el('label', {}, el('input', { type: 'checkbox', 'data-focus': `label-${label.id}`, checked: card.labels.includes(label.id), onchange: () => toggleLabel(card, label) }), chip(label, { 'aria-hidden': 'true' }),
              el('span', { class: 'visually-hidden', text: labelText(label) })),
            label.id.startsWith('pending-') ? null : el('button', { type: 'button', class: 'edit', 'aria-label': t('editLabel', labelText(label)), text: '✎', onclick: () => { editing = { id: label.id, name: label.name, colour: label.colour }; drawCard(); cardWindow.querySelector('.popover input')?.focus(); } })))) : el('p', { class: 'empty', text: t('noMatches') }),
          el('button', { type: 'button', class: 'wide', text: t('createLabel'), onclick: () => { editing = { id: null, name: search.trim(), colour: 'green' }; drawCard(); cardWindow.querySelector('.popover input')?.focus(); } }),
          colourBlindSwitch());
      }
      if (popover === 'labels' && editing) {
        const back = () => { editing = null; drawCard(); cardWindow.querySelector('.popover input')?.focus(); };
        return shell(editing.id ? t('editLabelTitle') : t('createLabelTitle'), ...labelForm(editing, {
          redraw: drawCard, root: () => cardWindow, back,
          // A label made here is put on the card as one of its changes, so an answer to an earlier change does not take
          // it off the page.
          made: label => { card.labels.push(label.id); saveCard(card, '/labels', 'POST', () => ({ label: label.id }), { draw: false }); } }));
      }
      if (popover === 'dates') return drawDatesPopover(card, close);
      if (popover === 'attach') return drawAttachPopover(card, shell);
      if (popover === 'cover') return drawCoverPopover(card, shell);
      if (popover === 'stickers') return drawStickersPopover(card, shell);
      if (popover === 'attachment' && editing) return drawAttachmentPopover(card, shell, close);
      const checklistPopover = drawChecklistPopover(card, list, shell, close, searchBox, matches);
      if (checklistPopover) return checklistPopover;
      if (popover === 'move') {
        // This board's lists, or another board's the person may change (#1379); the form is kept as it was chosen when a
        // board read again replaces the card and its list.
        const place = drawPlace(card, list, 'move');
        const move = () => {
          const found = cardOf(card.id), chosen = place.chosen();
          if (!found || !chosen) return found ? undefined : close();
          const { card: moving, list: from } = found;
          const position = () => between(chosen.before?.position, chosen.after?.position);
          if (chosen.board !== board.id) {
            from.cards.splice(from.cards.indexOf(moving), 1);
            popover = null;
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
          popover = null;
          draw();
          write('PATCH', () => `cards/${moving.id}`, () => ({ list: target.id, position: position() }))
            .then(made => { if (made) moving.position = made.position; });
          cardWindow.querySelector('.card-list, [data-focus="move-action"]')?.focus();
        };
        return shell(t('moveCard'), ...place.fields, el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('move'), onclick: move })));
      }
      if (popover === 'copy' || popover === 'fromTemplate') {
        // A copy, or a card made from a template: its name, the parts it keeps, and where it goes.
        const fromTemplate = popover === 'fromTemplate';
        const name = el('textarea', { rows: '2', maxlength: '16384', dir: 'auto', 'data-focus': 'copy-name' });
        name.value = fromTemplate ? '' : card.name;
        const parts = [['labels', t('keepLabels', String(card.labels.length))], ['members', t('keepMembers', String(card.members.length))], ['dates', t('keepDates')],
          ['checklists', t('keepChecklists', String((card.checklists ?? []).length))]]
          .map(([part, text]) => ({ part, box: el('input', { type: 'checkbox', checked: true, 'data-focus': `keep-${part}` }), text }));
        const place = drawPlace(card, list, 'copy');
        const go = () => {
          const named = name.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
          if (!named) return name.focus();
          const chosen = place.chosen();
          if (!chosen) return;
          const keep = parts.filter(one => one.box.checked).map(one => one.part);
          popover = null;
          drawCard();
          cardWindow.querySelector(`[data-focus="${fromTemplate ? 'fromTemplate' : 'copy'}-action"]`)?.focus();
          write('POST', () => `cards/${card.id}/copy`, () => ({ name: named, board: chosen.board, list: chosen.list.id, position: between(chosen.before?.position, chosen.after?.position), keep }))
            .then(made => {
              if (!made) return;
              const into = chosen.board === board.id && listOf(chosen.list.id);
              if (into && !cardOf(made.id)) { const copy = { ...made }; delete copy.spreadOut; placeByPosition(into, copy); draw(); }
              say(chosen.board === board.id ? t(fromTemplate ? 'madeFromTemplate' : 'cardCopied') : t('copiedTo', chosen.boardName));
            });
        };
        name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); go(); } });
        queueMicrotask(() => { if (!fromTemplate) name.select(); });
        return shell(t(fromTemplate ? 'createFromTemplate' : 'copyCard'), el('label', { class: 'field' }, t('cardTitle'), name),
          el('fieldset', {}, el('legend', { text: t('keep') }), parts.map(one => el('label', { class: 'switch' }, one.box, one.text))),
          el('p', { class: 'field-name', text: t('copyTo') }), ...place.fields,
          el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t(fromTemplate ? 'createCard' : 'copyCardButton'), onclick: go })));
      }
      if (popover === 'mirror') {
        const place = drawPlace(card, list, 'mirror');
        const go = () => {
          const chosen = place.chosen();
          if (!chosen) return;
          popover = null;
          drawCard();
          cardWindow.querySelector('[data-focus="mirror-action"]')?.focus();
          write('POST', () => `cards/${card.id}/mirror`, () => ({ board: chosen.board, list: chosen.list.id, position: between(chosen.before?.position, chosen.after?.position) }))
            .then(made => {
              if (!made) return;
              const into = chosen.board === board.id && listOf(chosen.list.id);
              if (into && !cardOf(made.id)) { const mirror = { ...made }; delete mirror.spreadOut; placeByPosition(into, mirror); draw(); }
              say(t('mirroredTo', chosen.boardName));
            });
        };
        return shell(t('mirrorCard'), el('p', { class: 'hint', text: t('mirrorSaid') }), ...place.fields,
          el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('mirrorButton'), onclick: go })));
      }
      if (popover === 'merge') {
        // Another card of this board, found by its name or number, merged into this one.
        const typed = search.trim().replace(/^#/, '');
        const candidates = board.lists.flatMap(one => one.cards).filter(one => one.id !== card.id && !one.mirrorOf && !one.id.startsWith('pending-')
          && (matches(one.name) || (typed && String(one.number) === typed)));
        return shell(t('mergeCards'), el('p', { class: 'hint', text: t('mergeSaid') }), searchBox(t('searchCards')),
          candidates.length ? el('ul', { class: 'picks' }, candidates.map(one => el('li', {}, el('button', { type: 'button', 'data-focus': `merge-${one.id}`,
            onclick: () => merge(card, one) }, one.number != null && el('span', { class: 'muted', text: `#${one.number}` }), el('bdi', { text: one.name })))))
            : el('p', { class: 'empty', text: t('noMatches') }));
      }
      if (popover === 'share') return drawCardShare(card, shell);
      if (popover === 'delete') {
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
      board.archivedCards.unshift(other);
      popover = null;
      search = '';
      draw();
      saveCard(card, '/merge', 'POST', { card: other.id });
      cardWindow.querySelector('[data-focus="merge-action"]')?.focus();
      say(t('merged', other.name));
    }
    /** An archived card deleted for good: it leaves the board and the card closes. */
    function deleteCard(card) {
      board.archivedCards = board.archivedCards.filter(one => one !== card);
      popover = null;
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
        api('GET', `cards/${card.id}`).then(read => { if (shared?.id === card.id) { shared.read = read; if (popover === 'share' && opened === card.id) drawCard(); } }, () => {});
      }
      const number = card.number ?? shared.read?.number;
      const copy = (value, done) => navigator.clipboard?.writeText(value).then(() => say(t(done)), () => {});
      const linkInput = el('input', { type: 'text', readonly: true, value: link, dir: 'ltr', 'aria-label': t('cardLink'), 'data-focus': 'share-link', onfocus: event => event.target.select() });
      const qr = el('div', { class: 'qr', role: 'img', 'aria-label': t('qrCode') });
      import(new URL('qr.mjs', document.baseURI).href).then(({ qrModules, qrPath }) => {
        const modules = qrModules(link), size = modules.length + 8, ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
        svg.setAttribute('aria-hidden', 'true');
        const ground = document.createElementNS(ns, 'rect');
        ground.setAttribute('width', String(size)); ground.setAttribute('height', String(size)); ground.setAttribute('class', 'qr-ground');
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', qrPath(modules)); path.setAttribute('class', 'qr-dark');
        svg.append(ground, path);
        qr.replaceChildren(svg);
      }, () => {});
      const email = shared.read?.email;
      return shell(t('shareCard'),
        el('div', { class: 'row' },
          el('button', { type: 'button', 'data-focus': 'print', text: t('printCard'), onclick: () => { popover = null; drawCard(); window.print(); } }),
          el('a', { class: 'button secondary', href: `api/cards/${card.id}`, download: `card-${number ?? card.id}.json`, 'data-focus': 'export', text: t('exportJson') })),
        el('label', { class: 'field' }, t('cardLink'), linkInput),
        el('button', { type: 'button', 'data-focus': 'copy-link', text: t('copyLink'), onclick: () => copy(link, 'linkCopied') }),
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
    const largestFile = 10 * 1024 * 1024;
    const isImage = attachment => imageTypes.includes(attachment.type);
    const inViewer = attachment => attachment.file && (isImage(attachment) || attachment.type === 'application/pdf');
    const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
    const sizeWords = bytes => bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    /** A file sent to the card: attached, or with `cover` made its cover. Refused at once when it is too large or, for a cover or a sticker, no image. */
    function upload(card, file, { cover = false } = {}) {
      if (file.size > largestFile) { say(t('fileTooLarge', file.name)); return; }
      if (cover && !imageTypes.includes(file.type)) { say(t('notImage')); return; }
      const sending = attaching.get(card.id) ?? [];
      const one = { name: file.name || 'file' };
      attaching.set(card.id, [...sending, one]);
      say(t('uploading', one.name));
      drawCard();
      saveCard(card, `/attachments${cover ? '?cover=true' : ''}`, 'POST', file, { draw: false,
        headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Plan-Board-Upload': encodeURIComponent(one.name) } })
        .then(made => {
          attaching.set(card.id, (attaching.get(card.id) ?? []).filter(other => other !== one));
          say(made ? '' : t('uploadFailed', one.name));
          drawCard();
        });
    }
    /** A file picker that sends what is chosen. */
    function picker(label, focus, chosen, accept) {
      const input = el('input', { type: 'file', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true', accept, multiple: accept ? undefined : true,
        onchange: () => { const files = [...input.files]; input.value = ''; chosen(files); } });
      return el('span', { class: 'picker' }, input, el('button', { type: 'button', class: 'wide', 'data-focus': focus, text: label, onclick: () => input.click() }));
    }

    function drawAttachments(card) {
      const sending = attaching.get(card.id) ?? [];
      if (!card.attachments.length && !sending.length) return null;
      const rows = card.attachments.map(attachment => {
        const thumb = attachment.url
          ? el('span', { class: 'thumb link', 'aria-hidden': 'true', text: hostOf(attachment.url).slice(0, 1).toUpperCase() })
          : isImage(attachment) ? el('span', { class: 'thumb' }, el('img', { src: fileAddress(attachment.file), alt: '', loading: 'lazy' }))
            : el('span', { class: 'thumb file', 'aria-hidden': 'true', text: (attachment.name.split('.').pop() ?? '').slice(0, 4).toUpperCase() || 'FILE' });
        const name = attachment.url
          ? el('a', { href: attachment.url, target: '_blank', rel: 'noopener noreferrer', dir: 'auto', class: 'attachment-name', 'aria-label': t('visitLink', attachment.name), text: attachment.name })
          : inViewer(attachment)
            ? el('button', { type: 'button', class: 'attachment-name', dir: 'auto', 'data-focus': `open-${attachment.id}`, 'aria-label': t('openAttachment', attachment.name), text: attachment.name,
              onclick: () => { viewing = { attachment: attachment.id }; popover = null; drawCard(); cardWindow.querySelector('.viewer')?.focus(); } })
            : el('a', { href: fileAddress(attachment.file, true), download: attachment.name, dir: 'auto', class: 'attachment-name', 'aria-label': t('downloadAttachment', attachment.name), text: attachment.name });
        const isCover = card.cover?.attachment === attachment.id;
        const meta = [attachment.url ? hostOf(attachment.url) : sizeWords(attachment.size), t('attachedOn', when(attachment.at))].join(' · ');
        return el('li', { class: 'attachment', 'data-attachment': attachment.id }, thumb,
          el('div', { class: 'attachment-text' }, name, el('p', { class: 'muted', text: meta }), isCover ? el('span', { class: 'badge', text: t('cover') }) : null),
          el('div', { class: 'attachment-acts' },
            attachment.file ? el('a', { class: 'act', href: fileAddress(attachment.file, true), download: attachment.name, 'aria-label': t('downloadAttachment', attachment.name), text: t('download') }) : null,
            canChange && isImage(attachment) ? el('button', { type: 'button', class: 'act', 'data-focus': `cover-${attachment.id}`, text: isCover ? t('removeCover') : t('makeCover'),
              onclick: () => isCover ? setCover(card, null) : setCover(card, { attachment: attachment.id }) }) : null,
            canChange ? el('button', { type: 'button', class: 'act', 'data-focus': `edit-${attachment.id}`, 'aria-label': t('editAttachment', attachment.name), text: '✎',
              onclick: () => { popover = 'attachment'; editing = { id: attachment.id, name: attachment.name, deleting: false }; drawCard(); cardWindow.querySelector('.popover input')?.focus(); } }) : null,
            canChange ? el('button', { type: 'button', class: 'act danger', 'data-focus': `delete-${attachment.id}`, 'aria-label': t('deleteAttachment', attachment.name), text: '×',
              onclick: () => { popover = 'attachment'; editing = { id: attachment.id, name: attachment.name, deleting: true }; drawCard(); cardWindow.querySelector('.popover .danger')?.focus(); } }) : null));
      });
      return el('section', { class: 'card-attachments', 'aria-labelledby': 'card-attachments' },
        el('div', { class: 'section-head' }, el('h3', { id: 'card-attachments', text: t('attachments') }),
          canChange ? el('button', { type: 'button', 'data-focus': 'attach', 'aria-haspopup': 'dialog', text: t('attachTitle'), onclick: () => openPopover('attach') }) : null),
        el('ul', { class: 'attachments' }, rows, sending.map(one => el('li', { class: 'attachment sending', 'aria-busy': 'true' },
          el('span', { class: 'thumb file', 'aria-hidden': 'true', text: '…' }), el('p', { dir: 'auto', text: t('uploading', one.name) })))));
    }

    /** The viewer: an image or a PDF of the card, in place, with the ones before and after it. */
    function drawViewer(card) {
      const shown = card.attachments.filter(inViewer);
      const at = shown.findIndex(one => one.id === viewing.attachment);
      if (at < 0) { viewing = null; return null; }
      const attachment = shown[at];
      const close = () => { viewing = null; drawCard(); (cardWindow.querySelector(`[data-focus="open-${attachment.id}"]`) ?? cardWindow.querySelector('.card-window')).focus(); };
      return el('div', { class: 'viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': attachment.name, tabindex: '-1' },
        el('div', { class: 'viewer-head' }, el('h3', { dir: 'auto', text: attachment.name }),
          el('span', { class: 'muted', text: t('viewerOf', String(at + 1), String(shown.length)) }),
          el('a', { class: 'act', href: fileAddress(attachment.file, true), download: attachment.name, text: t('download') }),
          el('button', { type: 'button', class: 'close', 'aria-label': t('close'), text: '×', onclick: close })),
        el('div', { class: 'viewer-body' }, isImage(attachment)
          ? el('img', { src: fileAddress(attachment.file), alt: attachment.name })
          : el('iframe', { src: fileAddress(attachment.file), title: attachment.name })),
        shown.length > 1 ? el('div', { class: 'viewer-steps' },
          el('button', { type: 'button', text: t('previous'), onclick: () => stepViewer(card, -1) }),
          el('button', { type: 'button', text: t('next'), onclick: () => stepViewer(card, 1) })) : null);
    }
    function stepViewer(card, step) {
      const shown = card.attachments.filter(inViewer);
      const at = shown.findIndex(one => one.id === viewing?.attachment);
      if (at < 0 || shown.length < 2) return;
      viewing = { attachment: shown[(at + step + shown.length) % shown.length].id };
      drawCard();
      cardWindow.querySelector('.viewer')?.focus();
    }

    function drawAttachPopover(card, shell) {
      const address = el('input', { type: 'url', dir: 'ltr', placeholder: 'https://', 'aria-label': t('linkAddress'), value: linkDraft.url });
      const text = el('input', { type: 'text', dir: 'auto', maxlength: '256', 'aria-label': t('linkDisplay'), value: linkDraft.text });
      const preview = el('div', { class: 'link-preview', 'aria-live': 'polite' });
      const error = el('p', { class: 'error', role: 'alert' });
      const show = () => {
        const typed = address.value.trim();
        let url = null;
        try { const read = new URL(typed); if (read.protocol === 'http:' || read.protocol === 'https:') url = read; } catch {}
        preview.replaceChildren(...(url ? [el('span', { class: 'field-name', text: t('linkPreview') }),
          el('div', { class: 'attachment' }, el('span', { class: 'thumb link', 'aria-hidden': 'true', text: url.hostname.replace(/^www\./, '').slice(0, 1).toUpperCase() }),
            el('div', { class: 'attachment-text' }, el('p', { class: 'attachment-name', dir: 'auto', text: text.value.trim() || url.href }), el('p', { class: 'muted', dir: 'ltr', text: url.hostname.replace(/^www\./, '') })))] : []));
      };
      address.addEventListener('input', () => { linkDraft.url = address.value; show(); });
      text.addEventListener('input', () => { linkDraft.text = text.value; show(); });
      show();
      const insert = () => {
        const typed = address.value.trim();
        try { const read = new URL(typed); if (read.protocol !== 'http:' && read.protocol !== 'https:') throw new Error(); }
        catch { error.textContent = t('linkInvalid'); address.focus(); return; }
        popover = null;
        linkDraft = { url: '', text: '' };
        saveCard(card, '/attachments', 'POST', { url: typed, name: text.value.trim() }).then(made => { if (!made) say(t('linkInvalid')); });
        cardWindow.querySelector('[data-focus="attach-action"]')?.focus();
      };
      for (const field of [address, text]) field.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); insert(); } });
      return shell(t('attachTitle'),
        picker(t('chooseFile'), 'choose-file', files => { popover = null; for (const file of files) upload(card, file); }),
        el('p', { class: 'hint', text: t('dropHint') }),
        el('label', { class: 'field' }, t('linkAddress'), address),
        el('label', { class: 'field' }, t('linkDisplay'), text),
        preview, error,
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('insert'), onclick: insert })));
    }

    /** An attachment renamed, or deleted once the person confirms. */
    function drawAttachmentPopover(card, shell, close) {
      const attachment = card.attachments.find(one => one.id === editing.id);
      if (!attachment) { editing = null; return null; }
      if (editing.deleting) {
        return shell(t('deleteAttachmentTitle'), el('p', { text: t('deleteAttachmentSaid') }),
          el('div', { class: 'row' }, el('button', { type: 'button', class: 'danger', text: t('deleteButton'), onclick: () => {
            card.attachments = card.attachments.filter(one => one !== attachment);
            if (card.cover?.attachment === attachment.id) card.cover = null;
            popover = null; editing = null;
            saveCard(card, '', 'DELETE', undefined, { path: () => `attachments/${attachment.id}` });
            redrawFront(card);
            cardWindow.querySelector('.card-window')?.focus();
          } }), el('button', { type: 'button', text: t('cancel'), onclick: close })));
      }
      const name = el('input', { type: 'text', value: editing.name, maxlength: '256', dir: 'auto', 'aria-label': t('attachmentName') });
      name.addEventListener('input', () => { editing.name = name.value; });
      const save = () => {
        const said = name.value.replace(/\s+/g, ' ').trim();
        if (!said) { say(t('nameMissing')); return; }
        popover = null; editing = null;
        if (said !== attachment.name) { attachment.name = said; saveCard(card, '', 'PATCH', { name: said }, { path: () => `attachments/${attachment.id}` }); }
        else drawCard();
        cardWindow.querySelector(`[data-focus="edit-${attachment.id}"]`)?.focus();
      };
      name.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); save(); } });
      return shell(t('editAttachmentTitle'), el('label', { class: 'field' }, t('attachmentName'), name),
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('save'), onclick: save }), el('button', { type: 'button', text: t('cancel'), onclick: close })));
    }

    /** The card's cover set (an image attachment, a colour, a size) or taken off, at once on the page. */
    function setCover(card, cover) {
      if (cover === null) { card.cover = null; saveCard(card, '/cover', 'DELETE'); }
      else {
        const size = cover.size ?? card.cover?.size ?? 'half';
        card.cover = cover.size && !cover.attachment && !cover.colour ? { ...card.cover, size } : { attachment: cover.attachment ?? null, colour: cover.colour ?? null, size };
        saveCard(card, '/cover', 'PUT', cover);
      }
      redrawFront(card);
    }
    const coverColours = ['green', 'amber', 'red', 'violet', 'blue', 'sky', 'teal', 'rose', 'indigo', 'slate'];
    function drawCoverPopover(card, shell) {
      const images = card.attachments.filter(isImage);
      const sizes = el('div', { class: 'cover-sizes', role: 'radiogroup', 'aria-label': t('coverSize') }, ['half', 'full'].map(size => el('button', { type: 'button', role: 'radio',
        class: `cover-size ${size}`, 'data-focus': `size-${size}`, 'aria-checked': String(card.cover?.size === size), disabled: !card.cover,
        title: card.cover ? undefined : t('coverNeedsOne'), text: t(size === 'half' ? 'coverHalf' : 'coverFull'),
        onclick: () => { setCover(card, { size }); cardWindow.querySelector(`[data-focus="size-${size}"]`)?.focus(); } })));
      const swatches = el('div', { class: 'colours cover-colours', role: 'radiogroup', 'aria-label': t('coverColours') }, coverColours.map(colour => el('button', { type: 'button', role: 'radio',
        class: 'swatch', 'data-colour': colour, 'data-focus': `colour-${colour}`, 'aria-checked': String(card.cover?.colour === colour), 'aria-label': t(`colour${colour[0].toUpperCase()}${colour.slice(1)}`),
        title: t(`colour${colour[0].toUpperCase()}${colour.slice(1)}`), onclick: () => { setCover(card, { colour }); cardWindow.querySelector(`[data-focus="colour-${colour}"]`)?.focus(); } })));
      const pictures = images.length ? el('div', { class: 'cover-images', role: 'radiogroup', 'aria-label': t('coverAttachments') }, images.map(image => el('button', { type: 'button', role: 'radio',
        class: 'cover-image', 'data-focus': `image-${image.id}`, 'aria-checked': String(card.cover?.attachment === image.id), 'aria-label': image.name, title: image.name,
        onclick: () => { setCover(card, { attachment: image.id }); cardWindow.querySelector(`[data-focus="image-${image.id}"]`)?.focus(); } }, el('img', { src: fileAddress(image.file), alt: '' })))) : null;
      return shell(t('cover'),
        el('p', { class: 'field-name', text: t('coverSize') }), sizes,
        card.cover ? el('button', { type: 'button', class: 'wide', 'data-focus': 'remove-cover', text: t('removeCover'), onclick: () => { setCover(card, null); cardWindow.querySelector('.popover button')?.focus(); } }) : null,
        el('p', { class: 'field-name', text: t('coverColours') }), swatches,
        pictures && el('p', { class: 'field-name', text: t('coverAttachments') }), pictures,
        picker(t('uploadCover'), 'upload-cover', files => { if (files[0]) upload(card, files[0], { cover: true }); }, imageTypes.join(',')));
    }

    /** The person's own uploaded stickers, read once, then kept as they upload and delete. */
    function readMyStickers() {
      if (myStickers !== null || !canChange) return;
      myStickers = [];
      // An upload that finished while the list was on its way is kept: the list may have been read before it.
      api('GET', 'me/stickers').then(read => {
        const uploaded = (myStickers ?? []).filter(one => !read.some(known => known.id === one.id));
        myStickers = [...uploaded, ...read];
        if (popover === 'stickers') drawCard();
      }, () => { myStickers = null; });
    }
    function placeSticker(card, chosen) {
      // Placed near the middle of the front, a little to one side and turned a little, as a hand would stick it.
      const sticker = { id: `pending-${++pending}`, ...chosen, x: Math.round(30 + Math.random() * 40), y: Math.round(30 + Math.random() * 40), rotate: Math.round(Math.random() * 30 - 15) };
      if (card.stickers.length >= 30) { say(t('tooManyStickers')); return; }
      card.stickers.push(sticker);
      redrawFront(card);
      saveCard(card, '/stickers', 'POST', { ...(chosen.sticker ? { sticker: chosen.sticker } : { upload: chosen.upload }), x: sticker.x, y: sticker.y, rotate: sticker.rotate });
    }
    function turnSticker(card, sticker, by) {
      if (sticker.id.startsWith('pending-')) return;
      const rotate = ((sticker.rotate + by + 540) % 360) - 180;
      sticker.rotate = rotate;
      redrawFront(card);
      saveCard(card, '', 'PATCH', { rotate }, { path: () => `stickers/${sticker.id}` });
    }
    function nudgeSticker(card, sticker, byX, byY) {
      if (sticker.id.startsWith('pending-')) return;
      const x = Math.min(100, Math.max(0, sticker.x + byX)), y = Math.min(100, Math.max(0, sticker.y + byY));
      if (x === sticker.x && y === sticker.y) return;
      Object.assign(sticker, { x, y });
      redrawFront(card);
      saveCard(card, '', 'PATCH', { x, y }, { path: () => `stickers/${sticker.id}` });
    }
    function drawStickersPopover(card, shell) {
      const label = sticker => {
        if (sticker.sticker) return stickerWords(sticker.sticker);
        const mine = (myStickers ?? []).findIndex(one => one.file === sticker.file);
        return mine >= 0 ? t('yourSticker', String(mine + 1)) : t('uploadedSticker');
      };
      const own = el('ul', { class: 'sticker-grid' }, ownStickers.map(name => el('li', {}, el('button', { type: 'button', class: 'sticker-pick', 'data-focus': `sticker-${name}`,
        'aria-label': t('placeSticker', stickerWords(name)), title: stickerWords(name), onclick: () => placeSticker(card, { sticker: name, file: null }) }, el('img', { src: `stickers/${name}.svg`, alt: '' })))));
      const mine = myStickers?.length ? el('ul', { class: 'sticker-grid' }, myStickers.map((upload, index) => el('li', { class: 'mine' },
        el('button', { type: 'button', class: 'sticker-pick', 'data-focus': `mine-${upload.id}`, 'aria-label': t('placeSticker', t('yourSticker', String(index + 1))),
          onclick: () => placeSticker(card, { upload: upload.id, sticker: null, file: upload.file }) }, el('img', { src: fileAddress(upload.file), alt: '' })),
        el('button', { type: 'button', class: 'act danger', 'aria-label': t('deleteYourSticker', t('yourSticker', String(index + 1))), text: '×', onclick: () => {
          myStickers = myStickers.filter(one => one !== upload);
          for (const one of board.lists.flatMap(list => list.cards)) { const before = one.stickers.length; one.stickers = one.stickers.filter(placed => placed.file !== upload.file); if (one.stickers.length !== before) redrawFront(one); }
          write('DELETE', `me/stickers/${upload.id}`);
          drawCard();
        } })))) : el('p', { class: 'hint', text: t('noOwnUploads') });
      const placed = card.stickers.length ? el('ul', { class: 'placed' }, card.stickers.map(sticker => el('li', {},
        el('img', { src: stickerImage(sticker), alt: '', style: `transform: rotate(${sticker.rotate}deg)` }), el('span', { text: label(sticker) }),
        // Moved without dragging too: a step of 5 hundredths of the front each way.
        ...[['moveLeft', -5, 0, '←'], ['moveRight', 5, 0, '→'], ['moveUp', 0, -5, '↑'], ['moveDown', 0, 5, '↓']].map(([words, x, y, arrow]) =>
          el('button', { type: 'button', class: 'act', 'data-focus': `${words}-${sticker.id}`, 'aria-label': t(words, label(sticker)), text: arrow,
            onclick: () => { nudgeSticker(card, sticker, x, y); drawCard(); cardWindow.querySelector(`[data-focus="${words}-${sticker.id}"]`)?.focus(); } })),
        el('button', { type: 'button', class: 'act', 'data-focus': `left-${sticker.id}`, 'aria-label': t('turnLeft', label(sticker)), text: '↺', onclick: () => { turnSticker(card, sticker, -15); drawCard(); cardWindow.querySelector(`[data-focus="left-${sticker.id}"]`)?.focus(); } }),
        el('button', { type: 'button', class: 'act', 'data-focus': `right-${sticker.id}`, 'aria-label': t('turnRight', label(sticker)), text: '↻', onclick: () => { turnSticker(card, sticker, 15); drawCard(); cardWindow.querySelector(`[data-focus="right-${sticker.id}"]`)?.focus(); } }),
        el('button', { type: 'button', class: 'act danger', 'aria-label': t('takeOffSticker', label(sticker)), text: '×', disabled: sticker.id.startsWith('pending-'), onclick: () => {
          // One still being placed has no id of its own yet: it is taken off once it has.
          if (sticker.id.startsWith('pending-')) return;
          card.stickers = card.stickers.filter(one => one !== sticker);
          saveCard(card, '', 'DELETE', undefined, { path: () => `stickers/${sticker.id}` });
          redrawFront(card);
          cardWindow.querySelector('.popover button')?.focus();
        } })))) : el('p', { class: 'hint', text: t('noStickersHere') });
      return shell(t('stickers'),
        el('h4', { text: t('onThisCard') }), placed, el('p', { class: 'hint', text: t('stickerHint') }),
        el('h4', { text: t('ownStickers') }), own,
        el('h4', { text: t('yourStickers') }), mine,
        picker(t('uploadSticker'), 'upload-sticker', files => {
          const file = files[0];
          if (!file) return;
          if (!imageTypes.includes(file.type)) { say(t('notImage')); return; }
          if (file.size > largestFile) { say(t('fileTooLarge', file.name)); return; }
          api('POST', 'me/stickers', file, false, { 'Content-Type': file.type, 'X-Plan-Board-Upload': encodeURIComponent(file.name) })
            .then(made => { myStickers = [made, ...(myStickers ?? [])]; if (popover === 'stickers') drawCard(); }, error => say(failedWith(error)));
        }, imageTypes.join(',')));
    }

    function drawDatesPopover(card, close) {
      const shownCard = card;
      datesShown = datesOf(card);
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
        popover = null;
        saveCard(card, '', 'PATCH', { dates: { ...dates, zone } });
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
    const hiddenKey = 'plan-board:hide-checked';
    const hidden = new Set((() => { try { const kept = JSON.parse(localStorage.getItem(hiddenKey) || '[]'); return Array.isArray(kept) ? kept : []; } catch { return []; } })());
    const keepHidden = () => { try { localStorage.setItem(hiddenKey, JSON.stringify([...hidden].slice(-500))); } catch { /* kept for this page alone */ } };
    /** What is being dragged in the open card: a checklist or an item. */
    let draggedChecklist = null, draggedItem = null;
    const checklistsSave = (card, path, method, body, options = {}) => saveCard(card, path, method, body, { front: true, ...options });

    function drawChecklists(card) {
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
      if (canChange && renamingChecklist?.id === checklist.id) {
        const input = el('input', { type: 'text', class: 'checklist-title-input', value: renamingChecklist.text, maxlength: '512', dir: 'auto', 'aria-label': t('checklistTitle'), 'data-focus': `rename-${checklist.id}` });
        let left = false;
        const finish = keep => {
          if (left) return;
          left = true;
          const name = input.value.replace(/\s+/g, ' ').trim();
          renamingChecklist = null;
          if (keep && name && name !== checklist.name) { checklist.name = name; checklistsSave(card, () => `checklists/${checklist.id}`, 'PATCH', { name }); }
          else drawCard();
          cardWindow.querySelector(`[data-focus="checklist-${checklist.id}"]`)?.focus();
        };
        input.addEventListener('input', () => { if (renamingChecklist) renamingChecklist.text = input.value; });
        input.addEventListener('keydown', event => {
          if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); finish(true); }
          else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); }
        });
        input.addEventListener('blur', () => finish(true));
        title = el('h3', { id: titleId, class: 'checklist-title' }, input);
      } else {
        title = el('h3', { id: titleId, class: 'checklist-title', dir: 'auto' }, canChange
          ? el('button', { type: 'button', class: 'checklist-name', 'data-focus': `checklist-${checklist.id}`, 'aria-label': t('renameChecklist', checklist.name), text: checklist.name,
            onclick: () => { renamingChecklist = { id: checklist.id, text: checklist.name }; drawCard(); cardWindow.querySelector(`[data-focus="rename-${checklist.id}"]`)?.select(); } })
          : checklist.name);
      }
      const tools = el('div', { class: 'checklist-tools' },
        done > 0 || hides ? el('button', { type: 'button', 'data-focus': `hide-${checklist.id}`, 'aria-pressed': String(hides),
          text: hides ? t('showCheckedItems', String(done)) : t('hideCheckedItems'),
          onclick: () => { if (hides) hidden.delete(checklist.id); else hidden.add(checklist.id); keepHidden(); drawCard(); } }) : null,
        canChange ? el('button', { type: 'button', 'data-focus': `delete-${checklist.id}`, 'data-anchor': `delete-checklist:${checklist.id}`, 'aria-haspopup': 'dialog',
          'aria-label': t('deleteChecklistNamed', checklist.name), text: t('deleteChecklist'), onclick: () => openPopover('delete-checklist', checklist.id) }) : null);
      const head = el('div', { class: 'checklist-head' }, el('span', { class: 'checklist-mark', 'aria-hidden': 'true', text: '☑' }), title, tools);
      const bar = el('div', { class: `progress${total && done === total ? ' all-done' : ''}` },
        el('span', { class: 'percent', text: t('percent', String(percent)) }),
        el('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(percent), 'aria-label': t('checklistProgress', checklist.name) },
          el('span', { style: `inline-size: ${percent}%` })));
      const items = el('ol', { class: 'items', 'aria-labelledby': titleId }, shownItems.map(item => drawItem(card, checklist, item)));
      if (hides && done === total && total) items.append(el('li', { class: 'all-checked', text: t('everyItemChecked') }));
      const section = el('section', { class: 'checklist', 'data-checklist': checklist.id, 'aria-labelledby': titleId }, head, bar, items, canChange ? drawItemComposer(card, checklist) : null);
      if (canChange) {
        // The checklist is dragged by its head, and dropped on another to stand before or after it.
        head.draggable = !renamingChecklist;
        head.addEventListener('dragstart', event => { draggedChecklist = checklist.id; draggedItem = null; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', checklist.name); });
        head.addEventListener('dragend', () => { draggedChecklist = null; });
        section.addEventListener('dragover', event => { if (draggedChecklist || draggedItem) event.preventDefault(); });
        section.addEventListener('drop', event => {
          if (draggedChecklist) {
            event.preventDefault();
            // Dropped on itself, it stays where it is.
            if (draggedChecklist === checklist.id) { draggedChecklist = null; return; }
            const box = section.getBoundingClientRect();
            const others = card.checklists.filter(one => one.id !== draggedChecklist);
            const index = others.indexOf(checklist) + (event.clientY > box.top + box.height / 2 ? 1 : 0);
            moveChecklist(card, draggedChecklist, index);
            draggedChecklist = null;
          } else if (draggedItem && event.target.closest('.item') === null) {
            // Dropped on a checklist but on none of its items: at its end.
            event.preventDefault();
            moveItem(card, draggedItem, checklist.id, checklist.items.filter(one => one.id !== draggedItem).length);
            draggedItem = null;
          }
        });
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
      if (changes && editingItem?.id === item.id) {
        name = el('textarea', { class: 'item-input', rows: '1', dir: 'auto', maxlength: '16384', 'aria-label': t('itemText'), 'data-focus': `edit-${item.id}` });
        name.value = editingItem.text;
        let left = false;
        const finish = keep => {
          if (left) return;
          left = true;
          const text = name.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
          editingItem = null;
          if (keep && text && text !== item.name) { item.name = text; checklistsSave(card, () => `items/${item.id}`, 'PATCH', { name: text }); }
          else drawCard();
          cardWindow.querySelector(`[data-focus="item-${item.id}"]`)?.focus();
        };
        name.addEventListener('input', () => { if (editingItem) editingItem.text = name.value; });
        name.addEventListener('keydown', event => {
          if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); finish(true); }
          else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); }
        });
        name.addEventListener('blur', () => finish(true));
      } else if (changes) {
        name = el('button', { type: 'button', class: 'item-name', dir: 'auto', 'data-focus': `item-${item.id}`, 'aria-label': t('editItem', item.name), text: item.name,
          onclick: () => {
            if (item.id.startsWith('pending-')) return;
            editingItem = { id: item.id, text: item.name };
            drawCard();
            cardWindow.querySelector(`[data-focus="edit-${item.id}"]`)?.focus();
          } });
      } else name = el('span', { class: 'item-name', dir: 'auto', text: item.name });
      const tick = el('input', { type: 'checkbox', checked: item.checked, disabled: !changes, 'data-focus': `tick-${item.id}`, 'aria-label': item.name,
        onchange: event => { item.checked = event.target.checked; checklistsSave(card, () => `items/${item.id}`, 'PATCH', { checked: item.checked }); } });
      const due = item.due || changes ? (changes
        ? el('button', { type: 'button', class: `item-due${item.due ? ' set' : ''}${overdue ? ' overdue' : ''}`, 'data-focus': `due-${item.id}`, 'data-anchor': `item-due:${item.id}`, 'aria-haspopup': 'dialog',
          'aria-label': item.due ? t('itemDueIs', item.name, when(item.due)) : t('itemDue', item.name), text: item.due ? day(item.due) : '◷', onclick: () => openPopover('item-due', item.id) })
        : el('span', { class: `item-due set${overdue ? ' overdue' : ''}`, title: when(item.due), text: day(item.due) })) : null;
      const member = person || changes ? (changes
        ? el('button', { type: 'button', class: `face small${person ? '' : ' add'}`, 'data-focus': `member-${item.id}`, 'data-anchor': `item-member:${item.id}`, 'aria-haspopup': 'dialog',
          'aria-label': person ? t('itemMemberIs', item.name, person.name) : t('itemMember', item.name), title: person?.name, text: person ? initials(person.name) : '+', onclick: () => openPopover('item-member', item.id) })
        : el('span', { class: 'face small', role: 'img', 'aria-label': person.name, title: person.name, text: initials(person.name) })) : null;
      const actions = changes ? el('button', { type: 'button', class: 'item-actions', 'data-focus': `actions-${item.id}`, 'data-anchor': `item-actions:${item.id}`, 'aria-haspopup': 'dialog',
        'aria-label': t('itemActions', item.name), text: '⋯', onclick: () => openPopover('item-actions', item.id) }) : null;
      const row = el('li', { class: `item${item.checked ? ' checked' : ''}`, 'data-item': item.id },
        changes ? el('span', { class: 'item-handle', 'aria-hidden': 'true', title: t('dragItem'), text: '⋮⋮' }) : null, tick, name, el('span', { class: 'item-tools' }, due, member, actions));
      if (changes && !item.id.startsWith('pending-')) {
        row.draggable = editingItem?.id !== item.id;
        row.addEventListener('dragstart', event => { if (event.target !== row) return; draggedItem = item.id; draggedChecklist = null; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', item.name); });
        row.addEventListener('dragend', () => { draggedItem = null; });
        row.addEventListener('dragover', event => { if (draggedItem) event.preventDefault(); });
        row.addEventListener('drop', event => {
          if (!draggedItem) return;
          event.preventDefault();
          event.stopPropagation();
          if (draggedItem === item.id) { draggedItem = null; return; }
          const box = row.getBoundingClientRect();
          const others = checklist.items.filter(one => one.id !== draggedItem);
          moveItem(card, draggedItem, checklist.id, others.indexOf(item) + (event.clientY > box.top + box.height / 2 ? 1 : 0));
          draggedItem = null;
        });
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
      if (addingItem?.checklist !== checklist.id) {
        return el('button', { type: 'button', class: 'add-item', 'data-focus': `add-${checklist.id}`, text: t('addItem'),
          onclick: () => { addingItem = { checklist: checklist.id, text: '' }; drawCard(); cardWindow.querySelector(`[data-focus="new-${checklist.id}"]`)?.focus(); } });
      }
      const text = el('textarea', { class: 'item-input', rows: '2', dir: 'auto', maxlength: '16384', placeholder: t('addItemPlaceholder'), 'aria-label': t('addItemPlaceholder'), 'data-focus': `new-${checklist.id}` });
      text.value = addingItem.text;
      text.addEventListener('input', () => { if (addingItem) addingItem.text = text.value; });
      const close = () => { addingItem = null; drawCard(); cardWindow.querySelector(`[data-focus="add-${checklist.id}"]`)?.focus(); };
      const add = () => {
        const name = text.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
        if (!name) return text.focus();
        // On the card at once, at the end of its checklist; the composer stays open for the next.
        const item = { id: `pending-${++pending}`, name, position: undefined, checked: false, member: null, due: null };
        checklist.items.push(item);
        addingItem = { checklist: checklist.id, text: '' };
        checklistsSave(card, () => `checklists/${checklist.id}/items`, 'POST', { name }, { saved: made => { savedAs.set(item.id, made.made.id); item.id = made.made.id; } });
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

    /** A checklist moved to stand at `index` among the card's others. */
    function moveChecklist(card, id, index) {
      const checklist = card.checklists.find(one => one.id === id);
      if (!checklist || id.startsWith('pending-')) return;
      const from = card.checklists.indexOf(checklist);
      if (index < 0 || from === index) return drawCard();
      card.checklists.splice(from, 1);
      card.checklists.splice(index, 0, checklist);
      // The neighbours it was dropped between, as a card's drop keeps them: a later move must not change where this one goes.
      const before = card.checklists[index - 1], after = card.checklists[index + 1];
      checklistsSave(card, () => `checklists/${checklist.id}`, 'PATCH', () => ({ position: between(before?.position, after?.position) }));
      say(t('checklistMoved', checklist.name, String(index + 1)));
    }
    /** An item moved to stand at `index` in a checklist of its card (its own or another). */
    function moveItem(card, id, to, index) {
      const from = card.checklists.find(one => one.items.some(item => item.id === id)), target = card.checklists.find(one => one.id === to);
      if (!from || !target || target.id.startsWith('pending-')) return;
      const item = from.items.find(one => one.id === id);
      if (index < 0 || (from === target && from.items.indexOf(item) === index)) return drawCard();
      from.items.splice(from.items.indexOf(item), 1);
      target.items.splice(index, 0, item);
      const before = target.items[index - 1], after = target.items[index + 1];
      checklistsSave(card, () => `items/${item.id}`, 'PATCH', () => ({ checklist: target.id, position: between(before?.position, after?.position) }));
      say(t('itemMoved', item.name, target.name, String(index + 1)));
    }

    /** The popovers of a card's checklists: adding one, deleting one, and an item's member, due date and actions. */
    function drawChecklistPopover(card, list, shell, close, searchBox, matches) {
      // The card and item as the page has them now: a board read again while a form was open has new ones in their place.
      const cardNow = () => cardOf(card.id)?.card;
      const itemNow = id => cardNow()?.checklists.flatMap(one => one.items).find(one => one.id === id);
      const checklist = card.checklists.find(one => one.id === popoverFor);
      const found = card.checklists.flatMap(one => one.items.map(item => ({ checklist: one, item }))).find(one => one.item.id === popoverFor);
      if (popover === 'checklist') {
        const name = el('input', { type: 'text', value: t('checklistDefault'), maxlength: '512', dir: 'auto', 'aria-label': t('checklistTitle') });
        // Every checklist of the board's cards, by its card, to copy items from.
        const copy = el('select', { 'aria-label': t('copyItemsFrom') }, el('option', { value: '', text: t('copyNone') }),
          board.lists.flatMap(one => one.cards).filter(one => one.checklists.some(each => !each.id.startsWith('pending-'))).map(one => el('optgroup', { label: one.name },
            one.checklists.filter(each => !each.id.startsWith('pending-')).map(each => el('option', { value: each.id, text: each.name })))));
        const add = () => {
          const named = name.value.replace(/\s+/g, ' ').trim();
          if (!named) return name.focus();
          const card = cardNow();
          if (!card) return close();
          // The checklist chosen to copy from, sent even when the page no longer has it, so the store refuses a copy of
          // one deleted meanwhile rather than making an empty checklist.
          const source = copy.value ? board.lists.flatMap(one => one.cards).flatMap(one => one.checklists).find(one => one.id === copy.value) : null;
          const made = { id: `pending-${++pending}`, name: named, position: undefined,
            // Its saved items only, as the server copies; the answer gives them their ids.
            items: (source?.items ?? []).filter(one => !one.id.startsWith('pending-')).map(one => ({ id: `pending-${++pending}`, from: one.id, name: one.name, position: one.position, checked: false, member: null, due: null })) };
          const copies = [...made.items];
          card.checklists.push(made);
          popover = null; popoverFor = null;
          // The item composer opens in it, for its first item.
          addingItem = { checklist: made.id, text: '' };
          checklistsSave(card, '/checklists', 'POST', copy.value ? { name: named, copyFrom: copy.value } : { name: named }, { saved: answer => {
            if (addingItem?.checklist === made.id) addingItem.checklist = answer.made.id;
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
          el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('addChecklistButton'), onclick: add })));
      }
      if (popover === 'delete-checklist' && checklist) {
        const remove = () => {
          card.checklists.splice(card.checklists.indexOf(checklist), 1);
          popover = null; popoverFor = null;
          if (addingItem?.checklist === checklist.id) addingItem = null;
          checklistsSave(card, () => `checklists/${checklist.id}`, 'DELETE');
          cardWindow.querySelector('[data-focus="checklist-action"]')?.focus();
        };
        return shell(t('deleteChecklistTitle', checklist.name), el('p', { class: 'hint', text: t('deleteChecklistSure') }),
          el('button', { type: 'button', class: 'danger wide', text: t('deleteChecklist'), onclick: remove }));
      }
      if (!found) return null;
      const { item } = found;
      if (popover === 'item-member') {
        const people = board.people.filter(person => matches(person.name));
        const pick = person => {
          item.member = item.member === person ? null : person;
          popover = null; popoverFor = null;
          checklistsSave(card, () => `items/${item.id}`, 'PATCH', { member: item.member });
          cardWindow.querySelector(`[data-focus="member-${item.id}"]`)?.focus();
        };
        return shell(t('assignItem'), searchBox(t('searchMembers')),
          people.length ? el('ul', { class: 'picks' }, people.map(person => el('li', {}, el('button', { type: 'button', 'data-focus': `person-${person.id}`, 'aria-pressed': String(item.member === person.id),
            onclick: () => pick(person.id) }, el('span', { class: 'face', 'aria-hidden': 'true' }, initials(person.name)), el('bdi', { text: person.name }),
            item.member === person.id ? el('span', { class: 'tick', 'aria-hidden': 'true', text: '✓' }) : null)))) : el('p', { class: 'empty', text: t('noMatches') }),
          item.member ? el('button', { type: 'button', class: 'wide', text: t('removeItemMember'), onclick: () => pick(item.member) }) : null);
      }
      if (popover === 'item-due') {
        const hadDue = Boolean(item.due);
        const shownAt = item.due ? new Date(item.due) : (() => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12, 0); })();
        const dueDay = el('input', { type: 'date', value: localDate(shownAt), 'aria-label': t('dueDateDay') });
        const dueTime = el('input', { type: 'time', value: localTime(shownAt), 'aria-label': t('dueDateTime') });
        const shown = { day: dueDay.value, time: dueTime.value };
        const set = due => {
          const card = cardNow(), item = itemNow(found.item.id);
          if (!item) return close();
          item.due = due;
          popover = null; popoverFor = null;
          checklistsSave(card, () => `items/${item.id}`, 'PATCH', { due });
          cardWindow.querySelector(`[data-focus="due-${item.id}"]`)?.focus();
        };
        // A date left as it was keeps the instant it has (as the card's Dates form does).
        const save = () => {
          if (!dueDay.value) return dueDay.focus();
          // The item as the page has it now: its due date may have been changed while the form was open.
          const current = itemNow(found.item.id);
          if (!current) return close();
          // A date left as shown keeps what the item has now, cleared meanwhile included; one shown as a default for an
          // item with none is set.
          set((hadDue || current.due) && dueDay.value === shown.day && dueTime.value === shown.time ? current.due : new Date(`${dueDay.value}T${dueTime.value || '12:00'}`).toISOString());
        };
        return shell(t('itemDueTitle'), el('div', { class: 'row' }, dueDay, dueTime), el('p', { class: 'hint', text: t('itemReminderHint') }),
          el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('save'), onclick: save }),
            item.due ? el('button', { type: 'button', text: t('remove'), onclick: () => set(null) }) : null));
      }
      if (popover === 'item-actions') {
        const convert = () => {
          const at = found.checklist.items.indexOf(item);
          found.checklist.items.splice(at, 1);
          popover = null; popoverFor = null;
          // The new card is on its list at once, at its end, with the item's member and due date.
          const made = { id: `pending-${++pending}`, list: list.id, name: item.name, start: null, due: item.due, complete: false, repeat: null, reminder: null,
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
          popover = null; popoverFor = null;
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
    function keepFocusIn(event) {
      // With an attachment open in the viewer, the focus stays in the viewer.
      const box = cardWindow.querySelector(viewing ? '.viewer' : '.card-window') ?? cardWindow.querySelector('.card-window');
      const stops = [...box.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')]
        .filter(one => !one.disabled && one.getClientRects().length);
      if (!stops.length) { event.preventDefault(); return; }
      const first = stops[0], last = stops[stops.length - 1];
      if (event.shiftKey ? event.target === first || event.target === box : event.target === last) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
    /** The open card's keys: Escape closes it, Space joins or leaves it, and the arrows go to the previous or next card of its list. */
    function cardKeys(event, card, list, archived = false) {
      if (event.key === 'Tab') return keepFocusIn(event);
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (viewing) { const was = viewing.attachment; viewing = null; drawCard(); (cardWindow.querySelector(`[data-focus="open-${was}"]`) ?? cardWindow.querySelector('.card-window')).focus(); }
        else if (popover) { popover = null; popoverFor = null; editing = null; drawCard(); cardWindow.querySelector('.card-window').focus(); } else closeCard();
        return;
      }
      if (viewing && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) { event.preventDefault(); stepViewer(card, (event.key === 'ArrowRight') !== rtl ? 1 : -1); return; }
      if (event.target.closest('input, textarea, select, .popover, .card-history')) return;
      if (event.key === ' ' && canChange && !archived && !card.mirrorOf && event.target === event.currentTarget) { event.preventDefault(); toggleMember(card, myself); return; }
      const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1 }[event.key];
      // An archived card is out of its list: the arrows go nowhere from it.
      if (!step || archived) return;
      const next = list.cards[list.cards.indexOf(card) + step];
      event.preventDefault();
      if (next && !next.id.startsWith('pending-')) openCard(next.id, { replace: true });
    }

    // On the board: Space on a card front (with focus or under the pointer) joins or leaves it; the arrows go from a card
    // front with focus to the next or previous card of its list, and to the card at the same place in the list beside it.
    document.addEventListener('keydown', event => {
      if (opened || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable], button')) return;
      const front = event.target.closest?.('[data-card]');
      if (event.key === ' ' && canChange) {
        const found = cardOf(front?.dataset.card ?? hovered);
        if (!found || found.card.id.startsWith('pending-') || found.card.mirrorOf) return;
        event.preventDefault();
        toggleMember(found.card, myself).then(() => {});
        return;
      }
      if (!front) return;
      const found = cardOf(front.dataset.card);
      if (!found) return;
      const lists = board.lists, at = lists.indexOf(found.list), index = found.list.cards.indexOf(found.card);
      let target = null;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') target = found.list.cards[index + (event.key === 'ArrowDown' ? 1 : -1)];
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const beside = lists[at + ((event.key === 'ArrowRight') !== rtl ? 1 : -1)];
        target = beside?.cards[Math.min(index, beside.cards.length - 1)];
      } else return;
      event.preventDefault();
      if (target) canvas.querySelector(`[data-card="${target.id}"]`)?.focus();
    });

    // ---------- a Plan card's comments, its history and watching (#1376) ----------
    // Under the open card, its history, newest first: its comments, and with Show details its other activity between
    // them. Who may comment (the board's Members and Admins) writes in a box with a formatting bar, Markdown kept as it is
    // typed (markdown.js draws it), and typing @ offers the board's members to mention. A comment is edited and deleted by
    // its author, reacted to with emoji, replied to (the box opens mentioning its author) and linked to: its time is its
    // address, c/<card>#comment-<id>, which opens the card at it. The history is read when the card opens and again when
    // a change of the card comes on the board's socket. Watching the card, a list (its menu) or the board is the person's
    // own; an eye marks what they watch.
    const reactionSet = JSON.parse(document.getElementById('reactions')?.textContent || '[]');
    const { mentions: mentionsBox } = globalThis.planBoardMarkdown;
    /** The open card's history as last read, and what its comments' controls hold. */
    let cardHistory = null, historyFailed = false, historyTurn = 0, details = false;
    let editingComment = null, deletingComment = null, reactingTo = null, scrollToComment = false;
    let composerEditor = null, editEditor = null;
    const historyBox = el('section', { class: 'card-history', 'aria-labelledby': 'card-activity' });
    const commentAddress = id => `c/${opened}#comment-${id}`;
    const linkedComment = () => /^#comment-([0-9a-f-]{36})$/i.exec(location.hash)?.[1].toLowerCase() ?? null;
    // An archived card (#1379) takes no comment: it is changed by nothing but being sent back or deleted.
    const mayComment = () => Boolean(board?.you?.mayComment) && Boolean(opened && cardOf(opened));
    const nameOf = person => person?.name ?? t('someone');

    /** The history of a card just opened (or none, the card closed): read, with a box to comment in when the person may. */
    function startHistory(id) {
      historyTurn++;
      cardHistory = null; historyFailed = false; editingComment = null; deletingComment = null; reactingTo = null; editEditor = null;
      // The box is the card's: what is typed in it is posted on it, whichever card is open when it is sent.
      composerEditor = id && mayComment() ? commentEditor({ label: t('writeComment'), save: text => postComment(id, text) }) : null;
      scrollToComment = Boolean(linkedComment());
      // The card just opened shows that its history is on its way, and its own box, never the last card's.
      if (id) { drawHistory(); readHistory(); } else historyBox.replaceChildren();
    }
    function readHistory() {
      const id = opened;
      if (!id || visiting) { drawHistory(); return; }
      const turn = ++historyTurn;
      api('GET', `cards/${id}/history`).then(read => {
        if (turn !== historyTurn || opened !== id) return;
        // A read that brings nothing new draws nothing: drawing the same history again under a press would lose it.
        if (!historyFailed && JSON.stringify(read) === JSON.stringify(cardHistory)) return;
        cardHistory = read; historyFailed = false;
        drawHistory();
      }, () => { if (turn !== historyTurn) return; historyFailed = true; drawHistory(); });
    }

    /** What an entry of the card's activity says, after its author's name. */
    function describe(entry) {
      const before = entry.before ?? {}, after = entry.after ?? {};
      const listName = id => { const list = board.lists.find(one => one.id === id) ?? board.archivedLists.find(one => one.id === id); return list ? list.name : t('aList'); };
      const labelOf = said => said.name || colourWords(said.colour);
      switch (entry.kind) {
        case 'card.created': return t(after.copiedFrom ? 'historyCopied' : 'historyCreated', listName(after.list));
        case 'card.moved': return before.list === after.list ? t('historyMovedInList', listName(after.list)) : t('historyMoved', listName(before.list), listName(after.list));
        case 'card.renamed': return t('historyRenamed', before.name ?? '');
        case 'card.archived': return t('historyArchived');
        case 'card.member_added': return after.person === entry.person.id ? t('historyJoined') : t('historyMemberAdded', personOf(after.person).name);
        case 'card.member_removed': return before.person === entry.person.id ? t('historyLeft') : t('historyMemberRemoved', personOf(before.person).name);
        case 'card.label_added': return t('historyLabelAdded', labelOf(after));
        case 'card.label_removed': return t('historyLabelRemoved', labelOf(before));
        case 'card.start_changed': return after.start ? t('historyStartSet', day(after.start)) : t('historyStartRemoved');
        case 'card.due_changed': return after.due ? t('historyDueSet', when(after.due)) : t('historyDueRemoved');
        case 'card.completed': return t(after.complete ? 'historyComplete' : 'historyIncomplete');
        case 'card.repeat_changed': return after.repeat ? t('historyRepeatSet', repeatWords[after.repeat]) : t('historyRepeatRemoved');
        case 'card.reminder_changed': return after.reminder !== undefined && after.reminder !== null ? t('historyReminderSet', reminderWords[after.reminder]) : t('historyReminderRemoved');
        case 'card.repeated': return t('historyRepeated', when(after.due));
        default: return t('historyChanged');
      }
    }

    /** The card's history drawn in its box, which stays the same element while the card is drawn again. */
    function drawHistory() {
      if (!opened) return;
      // A visitor to a public board reads its cards, not their comments (#1644).
      if (visiting) { historyBox.replaceChildren(); return; }
      const focusedIn = historyBox.contains(document.activeElement) ? document.activeElement : null;
      const focusKey = focusedIn?.dataset.focus ?? null;
      const keptAt = focusedIn && typeof focusedIn.selectionStart === 'number' ? [focusedIn.selectionStart, focusedIn.selectionEnd, focusedIn.selectionDirection] : null;
      const head = el('div', { class: 'history-head' }, el('h3', { id: 'card-activity', text: t('activity') }),
        el('button', { type: 'button', class: 'details', 'data-focus': 'details', 'aria-pressed': String(details), text: t(details ? 'hideDetails' : 'showDetails'),
          onclick: () => { details = !details; drawHistory(); } }));
      const items = el('ol', { class: 'history-items', 'aria-label': t('activity') });
      // A read that failed is tried again from here, as the socket may stay open and bring nothing for this card.
      if (historyFailed) items.append(el('li', { class: 'empty' }, el('span', { text: t('historyFailed') }), ' ',
        el('button', { type: 'button', class: 'link', 'data-focus': 'history-again', text: t('tryAgain'), onclick: () => readHistory() })));
      else if (!cardHistory && !visiting) items.append(el('li', { class: 'empty', text: '…' }));
      else if (cardHistory) {
        const shown = [...cardHistory.comments.map(comment => ({ at: comment.madeAt, comment })), ...(details ? cardHistory.activity.map(entry => ({ at: entry.at, entry })) : [])]
          .sort((one, other) => other.at.localeCompare(one.at));
        for (const one of shown) items.append(one.comment ? drawComment(one.comment) : drawEntry(one.entry));
        if (!shown.length) items.append(el('li', { class: 'empty', text: t(details ? 'noCardActivity' : 'noComments') }));
      }
      historyBox.replaceChildren(head, composerEditor?.element ?? (visiting ? null : el('p', { class: 'note', text: t('commentsClosed') })), items);
      // Focus stays where it was: in the same box being typed in, or on the control drawn in the place of the one pressed.
      if (focusedIn?.isConnected) { focusedIn.focus(); if (keptAt) focusedIn.setSelectionRange(...keptAt); }
      else if (focusedIn) (focusKey && historyBox.querySelector(`[data-focus="${focusKey}"]`) || historyBox.querySelector('.details'))?.focus();
      // A comment's address opens the card at that comment.
      const linked = linkedComment();
      if (cardHistory && linked && scrollToComment) {
        scrollToComment = false;
        const item = historyBox.querySelector(`[data-comment="${linked}"]`);
        if (item) item.scrollIntoView({ block: 'center' }); else say(t('linkedCommentGone'));
      }
    }
    addEventListener('hashchange', () => { scrollToComment = true; drawHistory(); dispatchEvent(new Event('planboard:address')); });

    function face(person) { return el('span', { class: 'face', 'aria-hidden': 'true', title: nameOf(person) }, initials(nameOf(person))); }
    function drawEntry(entry) {
      return el('li', { class: 'history-item entry' }, face(entry.person),
        el('p', {}, el('bdi', { class: 'who', text: nameOf(entry.person) }), ' ', describe(entry), ' ', el('time', { class: 'muted', datetime: entry.at, text: when(entry.at) })));
    }
    /** One comment: its author and time (its address), its text, its reactions, and what the person may do with it. */
    function drawComment(comment) {
      const mine = comment.person.id === myself;
      const id = comment.id;
      const meta = el('p', { class: 'meta' }, el('bdi', { class: 'who', text: nameOf(comment.person) }), ' ',
        el('a', { class: 'time', href: commentAddress(id), 'data-focus': `time-${id}`, title: t('commentLink') }, el('time', { datetime: comment.madeAt, text: when(comment.madeAt) })),
        comment.editedAt ? el('span', { class: 'muted', text: ` (${t('edited')})` }) : null);
      const parts = [meta];
      if (editingComment === id && editEditor) parts.push(editEditor.element);
      else parts.push(el('div', { class: 'comment-text markdown', dir: 'auto' }, drawMarkdown(comment.body, comment.mentions)));
      // Its reactions: each emoji with how many, pressed when the person's own; and the picker of the set.
      const reactions = el('div', { class: 'reactions' }, comment.reactions.map(reaction => {
        const own = reaction.people.some(person => person.id === myself);
        const who = reaction.people.map(nameOf).join(', ');
        return el('button', { type: 'button', class: 'reaction', 'data-focus': `reaction-${id}-${reaction.emoji}`, 'aria-pressed': String(own), disabled: !mayComment(), title: who,
          'aria-label': t('reactionLabel', reaction.emoji, String(reaction.people.length), who), onclick: () => react(comment, reaction.emoji, !own) }, `${reaction.emoji} ${reaction.people.length}`);
      }), mayComment() ? el('button', { type: 'button', class: 'reaction add', 'data-focus': `react-${id}`, 'aria-expanded': String(reactingTo === id), 'aria-label': t('addReaction'), title: t('addReaction'), text: '☺+',
        onclick: () => { reactingTo = reactingTo === id ? null : id; drawHistory(); historyBox.querySelector(reactingTo ? `[data-comment="${id}"] .picker button` : `[data-focus="react-${id}"]`)?.focus(); } }) : null);
      parts.push(reactions);
      if (reactingTo === id) parts.push(el('div', { class: 'picker', role: 'group', 'aria-label': t('addReaction'),
        onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); reactingTo = null; drawHistory(); historyBox.querySelector(`[data-focus="react-${id}"]`)?.focus(); } } },
      reactionSet.map(emoji => el('button', { type: 'button', 'data-focus': `pick-${id}-${emoji}`, 'aria-label': emoji, text: emoji, onclick: () => {
        reactingTo = null;
        const own = comment.reactions.some(reaction => reaction.emoji === emoji && reaction.people.some(person => person.id === myself));
        react(comment, emoji, !own);
        historyBox.querySelector(`[data-focus="react-${id}"]`)?.focus();
      } }))));
      if (deletingComment === id) {
        parts.push(el('div', { class: 'confirm', role: 'alertdialog', 'aria-label': t('deleteComment') }, el('p', { text: t('deleteCommentSaid') }),
          el('div', { class: 'row' }, el('button', { type: 'button', class: 'danger', 'data-focus': `confirm-${id}`, text: t('deleteComment'), onclick: () => deleteComment(comment) }),
            el('button', { type: 'button', 'data-focus': `keep-${id}`, text: t('cancel'), onclick: () => { deletingComment = null; drawHistory(); historyBox.querySelector(`[data-focus="delete-${id}"]`)?.focus(); } }))));
      } else if (editingComment !== id) {
        const action = (text, focus, onclick, extra = {}) => el('button', { type: 'button', class: 'link', 'data-focus': focus, text, onclick, ...extra });
        parts.push(el('div', { class: 'comment-actions' },
          mayComment() && action(t('reply'), `reply-${id}`, () => reply(comment)),
          action(t('copyCommentLink'), `copy-${id}`, () => copyCommentLink(id)),
          mine && mayComment() && action(t('edit'), `edit-${id}`, () => editComment(comment)),
          mine && mayComment() && action(t('delete'), `delete-${id}`, () => { deletingComment = id; drawHistory(); historyBox.querySelector(`[data-focus="confirm-${id}"]`)?.focus(); })));
      }
      return el('li', { class: `history-item comment${linkedComment() === id ? ' linked' : ''}`, id: `comment-${id}`, 'data-comment': id }, face(comment.person), el('div', { class: 'comment-body' }, parts));
    }

    /** A comment's Markdown as elements: never HTML of the person's. A mention is the person's name as it is now. */
    /**
     * A box to write a comment in: Markdown with a formatting bar, and @ offering the board's members. A mention is shown
     * as @ and the person's name while typed, and kept as their id when saved. Ctrl+Enter (⌘+Enter) saves; Escape leaves
     * an edit, or closes the list of people.
     */
    function commentEditor({ body = '', label, save, saved, cancel }) {
      const mentioned = mentionsBox(id => personOf(id).name);
      const handle = mentioned.handle;
      const typed = mentioned.written(body);
      const listId = `mentions-${Math.random().toString(36).slice(2)}`;
      const area = el('textarea', { class: 'comment-input', dir: 'auto', rows: cancel ? '3' : '2', maxlength: '16384', 'aria-label': label, placeholder: t('writeComment'),
        'aria-autocomplete': 'list', 'aria-controls': listId, 'aria-expanded': 'false' });
      area.value = typed;
      const people = el('ul', { class: 'mention-list', id: listId, role: 'listbox', 'aria-label': t('mentionSomeone'), hidden: true });
      let offered = [], active = 0, asked = null;
      /** The @ being typed before the caret, and the board's members whose names hold what follows it. */
      const offer = () => {
        const before = area.value.slice(0, area.selectionStart);
        const at = /(?:^|\s)@([^@\n]{0,40})$/.exec(before);
        const query = at?.[1].toLocaleLowerCase() ?? null;
        offered = query === null ? [] : board.members.map(id => personOf(id)).filter(person => person.name !== '?' && person.name.toLocaleLowerCase().includes(query.trim())).slice(0, 8);
        if (query !== null && /\s$/.test(query) && !offered.some(person => person.name.toLocaleLowerCase().startsWith(query.trim()) && query.trim())) offered = [];
        asked = query === null ? null : before.length - query.length - 1;
        active = Math.min(active, Math.max(offered.length - 1, 0));
        people.hidden = !offered.length;
        area.setAttribute('aria-expanded', String(offered.length > 0));
        people.replaceChildren(...offered.map((person, index) => el('li', { role: 'option', id: `${listId}-${index}`, 'aria-selected': String(index === active), 'data-person': person.id,
          onpointerdown: event => { event.preventDefault(); pick(person); } }, el('span', { class: 'face', 'aria-hidden': 'true' }, initials(person.name)), el('bdi', { text: person.name }))));
        if (offered.length) area.setAttribute('aria-activedescendant', `${listId}-${active}`); else area.removeAttribute('aria-activedescendant');
      };
      const pick = person => {
        const end = area.selectionStart;
        const start = asked ?? end;
        area.setRangeText(`@${handle(person)} `, start, end, 'end');
        offered = []; offer();
        area.focus();
      };
      /** Wraps what is selected in a mark, or starts each selected line with one. */
      const format = (mark, lines = false) => {
        const { selectionStart: start, selectionEnd: end, value } = area;
        if (lines) {
          const from = value.lastIndexOf('\n', start - 1) + 1;
          const chosen = value.slice(from, end).split('\n').map((line, index) => `${mark === '1. ' ? `${index + 1}. ` : mark}${line}`).join('\n');
          area.setRangeText(chosen, from, end, 'select');
        } else if (mark === 'link') {
          const text = value.slice(start, end) || t('linkText');
          area.setRangeText(`[${text}](https://)`, start, end, 'end');
          area.setSelectionRange(start + text.length + 3, start + text.length + 11);
        } else {
          const text = value.slice(start, end);
          area.setRangeText(`${mark}${text}${mark}`, start, end, 'select');
          if (!text) area.setSelectionRange(start + mark.length, start + mark.length);
        }
        area.focus();
      };
      const tool = (text, name, onclick) => el('button', { type: 'button', class: 'tool', 'aria-label': name, title: name, text, onclick });
      const tools = el('div', { class: 'toolbar', role: 'toolbar', 'aria-label': t('formatting') },
        tool('B', t('bold'), () => format('**')), tool('I', t('italic'), () => format('_')), tool('S', t('strikethrough'), () => format('~~')),
        tool('</>', t('code'), () => format('`')), tool('🔗', t('link'), () => format('link')), tool('•', t('bulletedList'), () => format('- ', true)),
        tool('1.', t('numberedList'), () => format('1. ', true)), tool('❝', t('quote'), () => format('> ', true)),
        tool('@', t('mentionSomeone'), () => { area.setRangeText(`${area.selectionStart && !/\s/.test(area.value[area.selectionStart - 1]) ? ' ' : ''}@`, area.selectionStart, area.selectionEnd, 'end'); area.focus(); offer(); }));
      let saving = false;
      // A new comment is sent with Comment, an edit kept with Save; neither is offered while the box is empty.
      const saveButton = el('button', { type: 'button', class: 'primary', text: t(cancel ? 'save' : 'postComment'), disabled: !body.trim(), onclick: () => submit() });
      const offerSave = () => { saveButton.disabled = saving || !area.value.trim(); };
      const stored = () => mentioned.kept(area.value);
      const submit = async () => {
        if (saving || !area.value.trim()) return;
        // What is typed (or a mention picked) while it is saved is kept: the box empties, or the edit closes, only
        // when it still holds what was sent.
        const sent = area.value, sentBody = stored();
        saving = true; offerSave();
        const done = await save(sentBody);
        saving = false;
        if (done && area.value === sent && stored() === sentBody) {
          if (saved) saved();
          else { area.value = ''; mentioned.clear(); fit(); }
        }
        offerSave();
      };
      const fit = () => { if (!area.isConnected) return; area.style.height = 'auto'; area.style.height = `${Math.min(area.scrollHeight, 320)}px`; };
      area.addEventListener('input', () => { fit(); offer(); offerSave(); });
      area.addEventListener('click', offer);
      area.addEventListener('focus', fit);
      area.addEventListener('blur', () => { offered = []; people.hidden = true; area.setAttribute('aria-expanded', 'false'); });
      area.addEventListener('keydown', event => {
        if (offered.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); active = (active + (event.key === 'ArrowDown' ? 1 : offered.length - 1)) % offered.length; offer(); return; }
        if (offered.length && (event.key === 'Enter' || event.key === 'Tab') && !event.isComposing) { event.preventDefault(); pick(offered[active]); return; }
        if (event.key === 'Escape') {
          event.preventDefault();
          if (offered.length) { offered = []; people.hidden = true; area.setAttribute('aria-expanded', 'false'); }
          else if (cancel) cancel();
          else area.blur();
          return;
        }
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); submit(); }
      });
      queueMicrotask(fit);
      const element = el('div', { class: 'comment-editor' }, tools, area, people,
        el('div', { class: 'row' }, saveButton, cancel ? el('button', { type: 'button', text: t('cancel'), onclick: () => cancel() }) : null));
      return { element, area,
        /** Opens with a mention of a person at its start, the caret after it. */
        mention(person) {
          const said = `@${handle(person)} `;
          if (!area.value.startsWith(said)) area.value = `${said}${area.value}`;
          area.focus(); area.setSelectionRange(area.value.length, area.value.length); fit();
        } };
    }

    /** A new comment: on the card's history at once once saved. */
    async function postComment(id, text) {
      const made = await write('POST', `cards/${id}/comments`, { body: text });
      if (!made) return false;
      // A read of the history begun before this write may not hold it: it is let go when it comes.
      historyTurn++;
      if (cardHistory?.card === id && !cardHistory.comments.some(one => one.id === made.id)) { cardHistory.comments.unshift(made); drawHistory(); }
      return true;
    }
    function editComment(comment) {
      editingComment = comment.id;
      deletingComment = null;
      // Closed only while it is still the edit open: a save answered after another edit was opened leaves that one be.
      const stop = () => {
        if (editEditor !== editor) return;
        editingComment = null; editEditor = null; drawHistory(); historyBox.querySelector(`[data-focus="edit-${comment.id}"]`)?.focus();
      };
      const editor = commentEditor({ body: comment.body, label: t('editComment'), cancel: stop, saved: stop, save: async text => {
        const made = await write('PATCH', `comments/${comment.id}`, { body: text });
        if (!made) return false;
        replaceComment(made);
        return true;
      } });
      editEditor = editor;
      drawHistory();
      editEditor.area.focus();
      editEditor.area.setSelectionRange(editEditor.area.value.length, editEditor.area.value.length);
    }
    async function deleteComment(comment) {
      deletingComment = null;
      const gone = await write('DELETE', `comments/${comment.id}`);
      if (gone) historyTurn++;
      if (gone && cardHistory) cardHistory.comments = cardHistory.comments.filter(one => one.id !== comment.id);
      drawHistory();
      historyBox.querySelector('.comment-input, .details')?.focus();
    }
    async function react(comment, emoji, on) {
      const made = await write('PUT', `comments/${comment.id}/reactions`, { emoji, on });
      if (made) replaceComment(made);
    }
    function replaceComment(made) {
      if (!cardHistory) return;
      historyTurn++;
      cardHistory.comments = cardHistory.comments.map(one => one.id === made.id ? made : one);
      drawHistory();
    }
    /** Reply: the comment box opens mentioning the comment's author, when they are still on the board. */
    function reply(comment) {
      if (!composerEditor) return;
      if (board.members.includes(comment.person.id)) composerEditor.mention({ id: comment.person.id, name: personOf(comment.person.id).name });
      else composerEditor.area.focus();
    }
    /** A comment's address, as gtmworks shows it (the frame's, not the Add-on's own), copied. */
    async function copyCommentLink(id) {
      const link = new URL(commentAddress(id), document.baseURI).href.replace('/plan/addon/', '/plan/');
      try { await navigator.clipboard.writeText(link); say(t('commentLinkCopied')); } catch { say(link); }
    }
    /** The open card watched, or no longer: the person's own. */
    function watchCard(card) {
      card.watching = !card.watching;
      draw();
      const watching = card.watching;
      write('PUT', () => `cards/${card.id}/watch`, { watching });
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
      // A list is dragged among the lists of its own group: the pinned ones, or the others after them.
      const placeList = x => {
        const lists = source.parentElement;
        const pinned = source.classList.contains('pinned');
        const group = [...lists.querySelectorAll(':scope > .list')].filter(list => list.classList.contains('pinned') === pinned);
        const next = group.find(list => {
          if (list === source) return false;
          const box = list.getBoundingClientRect(), middle = box.left + box.width / 2;
          return rtl ? x > middle : x < middle;
        });
        const end = pinned ? lists.querySelector(':scope > .list:not(.pinned), :scope > .add-list') : lists.querySelector(':scope > .add-list');
        lists.insertBefore(source, next ?? end);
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
      if (target !== from) warnPast(target);
      draw();
      // The position is worked out when the write's turn comes, from the neighbours' saved positions.
      write('PATCH', () => `cards/${card.id}`, () => ({ list: target.id, position: between(before?.position, after?.position) }))
        .then(made => { if (made) card.position = made.position; });
    }
    function dropList(source) {
      const list = listOf(source.dataset.list);
      // Its place among the lists of its group (pinned or not), where it was dropped.
      const order = [...source.parentElement.querySelectorAll(':scope > .list')].filter(one => one.classList.contains('pinned') === list.pinned).map(one => one.dataset.list);
      placeListAt(list, order.indexOf(list.id), null);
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
    const refusal = error => t(['lastAdmin', 'alreadyMember', 'noSuchPerson', 'viewerObserverOnly', 'adminOnly', 'boardClosed', 'notClosed', 'guestNotAdmin', 'personInCompany', 'emailInvalid'].includes(error?.reason) ? error.reason : 'saveFailed');
    // What the board's visibility is as the server last said it; one change is sent at a time, the menu offering no other
    // choice until it is answered, and a refused one goes back to what the server said.
    // A members read that set out before a change was answered does not draw the visibility it read: a change starts a
    // new turn when it is sent and another when it is answered (visibilityTurn).
    let visibility = boardPage.dataset.visibility, savingVisibility = false, visibilityTurn = 0;
    /** The Share dialog's read: members, the asker's standing, and for an Admin the link and the requests. */
    let people = null, shareOpen = false, visibilityOpen = false, found = [], foundFor = '', typed = '', inviteRole = 'member', tab = 'members', shareSaid = '';
    // A Guest from outside the Company (#1371): the email of nobody in the Company the Admin may invite as a Guest, and the
    // Guest link once made, shown until the dialog closes; its address is answered once and kept nowhere.
    let guestOffer = null, guestLink = null;
    // An email inside a sentence keeps its own direction (left to right in an Arabic sentence).
    const isolated = text => `\u2068${text}\u2069`;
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

    const readPeople = (turn = visibilityTurn) => api('GET', `boards/${boardId}/members`).then(read => { people = read; if (!savingVisibility && turn === visibilityTurn) visibility = read.visibility; drawVisibility(); drawShare(); drawAsk(); if (menuPanel === 'about') drawBoardMenu(); }, () => say(t('loadFailed')));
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
    function closeShare() { shareOpen = false; shareButton.setAttribute('aria-expanded', 'false'); share.hidden = true; shareSaid = ''; guestOffer = null; guestLink = null; shareButton.focus(); }
    /** A role picker: Admin, Member and Observer, only Observer for a Viewer of the Company, never Admin for a Guest. */
    const rolePicker = (attributes, chosen, companyRole, roles = ['admin', 'member', 'observer']) => {
      const offered = companyRole === 'viewer' ? ['observer'] : companyRole === 'guest' ? roles.filter(one => one !== 'admin') : roles;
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
      // An Admin, or a Member when the board lets its Members add members (#1381), who adds no Admin.
      const adds = isAdmin || Boolean(people?.you.mayAdd);
      if (adds) {
        // Inviting a person of the Company, by their name or email, with a role.
        const who = el('input', { type: 'text', id: 'invite-who', dir: 'auto', autocomplete: 'off', value: typed, placeholder: t('nameOrEmail'), 'aria-label': t('nameOrEmail'), 'aria-controls': 'invite-found' });
        let chosen = found.length === 1 && found[0].picked ? found[0] : null;
        // The role chosen for the invitation stays chosen as the dialog is drawn again; a Viewer of the Company is offered Observer alone.
        const picker = rolePicker({ id: 'invite-role', 'aria-label': t('role') }, isAdmin || inviteRole !== 'admin' ? inviteRole : 'member', chosen?.companyRole, isAdmin ? undefined : ['member', 'observer']);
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
          el('bdi', { text: one.name }), one.companyRole === 'viewer' ? el('span', { class: 'note', text: t('viewerObserverOnly') }) : one.companyRole === 'guest' ? el('span', { class: 'note', text: ` · ${t('guest')}` }) : null))));
          if (typed.trim() && foundFor === typed && !found.length) shown.replaceChildren(el('li', { class: 'empty', text: t('noOneFound') }));
        };
        drawFound(list);
        const invite = el('form', { class: 'invite', onsubmit: async event => {
          event.preventDefault();
          const target = chosen ? { person: chosen.id } : typed.includes('@') ? { email: typed.trim() } : foundFor === typed && found.length === 1 ? { person: found[0].id } : null;
          if (!target) { shareSaid = t('noSuchPerson'); drawShare(); return; }
          guestOffer = null; guestLink = null;
          shareSaid = '';
          try {
            await api('POST', `boards/${boardId}/members`, { ...target, role: picker.value });
            await readPeople();
            // The person added is one a comment mentions: the board is read again for them, as the socket brings this
            // page's own change as already on it.
            refresh();
            typed = ''; found = []; inviteRole = 'member'; drawShare(); document.getElementById('invite-who')?.focus();
          } catch (error) {
            // An email of nobody in the Company: the Admin is offered to invite them as a Guest (#1371).
            if (error?.reason === 'noSuchPerson' && target.email && isAdmin) { guestOffer = { email: target.email }; if (inviteRole === 'admin') inviteRole = 'member'; drawShare(); document.getElementById('guest-role')?.focus(); return; }
            shareSaid = refusal(error); drawShare();
          }
        } }, el('div', { class: 'row' }, who, picker, el('button', { type: 'submit', class: 'primary', id: 'invite-button', text: t('invite') })), list);
        parts.push(invite);
      }
      if (isAdmin) {
        // Inviting a Guest from outside the Company is an Admin's (#1371).
        if (guestOffer) {
          const guestRole = rolePicker({ id: 'guest-role', 'aria-label': t('guestRole', isolated(guestOffer.email)) }, inviteRole, 'guest');
          guestRole.addEventListener('change', () => { inviteRole = guestRole.value; });
          parts.push(el('section', { class: 'guest-offer', id: 'guest-offer', 'aria-labelledby': 'guest-offer-said' },
            el('p', { id: 'guest-offer-said', text: t('guestOffer', isolated(guestOffer.email)) }),
            el('div', { class: 'row' }, guestRole, el('button', { type: 'button', class: 'primary', id: 'invite-guest', text: t('inviteAsGuest'), onclick: async () => {
              shareSaid = '';
              try {
                const made = await api('POST', `boards/${boardId}/guests`, { email: guestOffer.email, role: guestRole.value });
                guestLink = { email: made.email, address: new URL(made.link, location.origin).href };
                guestOffer = null; typed = ''; found = []; inviteRole = 'member';
                drawShare(); document.getElementById('guest-link-address')?.select();
              } catch (error) { shareSaid = refusal(error); drawShare(); }
            } }), el('button', { type: 'button', id: 'cancel-guest', text: t('cancel'), onclick: () => { guestOffer = null; drawShare(); document.getElementById('invite-who')?.focus(); } }))));
        }
        if (guestLink) {
          const address = guestLink.address;
          parts.push(el('section', { class: 'guest-link', id: 'guest-link', 'aria-labelledby': 'guest-link-said' },
            el('p', { id: 'guest-link-said', text: t('guestLinkSaid', isolated(guestLink.email)) }),
            el('div', { class: 'row' }, el('input', { type: 'text', id: 'guest-link-address', readonly: true, dir: 'ltr', value: address, 'aria-label': t('guestLink', isolated(guestLink.email)) }),
              el('button', { type: 'button', id: 'copy-guest-link', text: t('copyLink'), onclick: async () => { const copied = await navigator.clipboard.writeText(address).then(() => true, () => false); if (copied) shareSaid = t('linkCopied'); drawShare(); if (!copied) document.getElementById('guest-link-address')?.select(); } }))));
        }
        // The invite link: made with the role it gives, copied, deleted.
        const link = people?.link;
        const linkRole = rolePicker({ id: 'link-role', 'aria-label': t('inviteLinkSaid') }, link?.role ?? 'member', undefined, ['member', 'observer']);
        linkRole.addEventListener('change', () => { if (link) shareWrite('PUT', `boards/${boardId}/link`, { role: linkRole.value }); });
        const address = link ? new URL(`${location.pathname.replace(/\/b\/[^/]+$/, '')}/join/${link.token}`, location.origin).href.replace('/plan/addon/', '/plan/') : '';
        parts.push(el('section', { class: 'link', 'aria-labelledby': 'link-title' }, el('h3', { id: 'link-title', text: t('inviteLink') }),
          el('div', { class: 'row' }, el('label', { for: 'link-role', text: t('inviteLinkSaid') }), linkRole),
          link ? el('div', { class: 'row' }, el('input', { type: 'text', id: 'link-address', readonly: true, dir: 'ltr', value: address, 'aria-label': t('inviteLink') }),
            el('button', { type: 'button', id: 'copy-link', text: t('copyLink'), onclick: async () => { const copied = await navigator.clipboard.writeText(address).then(() => true, () => false); if (copied) shareSaid = t('linkCopied'); drawShare(); if (!copied) document.getElementById('link-address')?.select(); } }),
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
          const row = el('li', { 'data-member': one.id }, el('span', {}, mine ? el('bdi', { class: 'who', text: t('you', one.name) }) : name,
            one.companyRole === 'owner' ? el('span', { class: 'note', text: ` · ${t('companyAdmin')}` }) : one.companyRole === 'guest' ? el('span', { class: 'note', text: ` · ${t('guest')}` }) : null));
          if (isAdmin) {
            const picker = rolePicker({ 'aria-label': t('roleOf', one.name) }, one.role, one.companyRole);
            // One's own role changed, the board is drawn again for what it now lets them do.
            picker.addEventListener('change', () => shareWrite('PATCH', `boards/${boardId}/members/${one.id}`, { role: picker.value }).then(made => { if (made && mine) location.reload(); }));
            if (!mine) row.append(picker, el('button', { type: 'button', 'aria-label': t('removeMember', one.name), text: t('removeFromBoard'), onclick: () => shareWrite('DELETE', `boards/${boardId}/members/${one.id}`) }));
            else row.append(picker);
          } else {
            row.append(el('span', { class: 'member-role', text: roleWord(one.role) }));
            if (adds && !mine && one.role !== 'admin') row.append(el('button', { type: 'button', 'aria-label': t('removeMember', one.name), text: t('removeFromBoard'), onclick: () => shareWrite('DELETE', `boards/${boardId}/members/${one.id}`) }));
          }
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

    // ---------- the board menu (#1381, spec #1365 stories 17, 18, 20, 21 and 22) ----------
    // A drawer at the board's end side: About this board, its visibility, its settings, its activity (All and
    // Comments), its archived items (cards and lists, searched, restored, deleted, one or many at once), watching and
    // starring it, copying it with or without its cards, and closing it. Its name is renamed in place; a star beside it
    // puts it first in the person's boards; the Boards switcher lists them, the starred ones first. A closed board says
    // so above its lists, read only, and its Admins reopen it or delete it for good.
    const closed = boardPage.dataset.closed === 'true';
    const makesBoards = !visiting && companyRoleOf() !== 'viewer';
    function companyRoleOf() { return document.body.dataset.role; }
    let menuOpen = false, menuPanel = 'menu', menuSaid = '';
    // The Labels panel (#1646): what its search holds, and the label being made or edited ({id, name, colour}, id null
    // for a new one), or null while the board's labels are listed.
    let labelSearch = '', labelEditing = null;
    let activityTab = 'all', activity = null, activityMore = false, activityTurn = 0;
    let archive = null, archiveTab = 'cards', archiveQuery = '', archiveTurn = 0, archiveSearch = 0, confirmDelete = null;
    const chosen = { cards: new Set(), lists: new Set() };
    const settingWords = {
      commenting: ['settingCommenting', { disabled: 'commentingDisabled', members: 'commentingMembers', observers: 'commentingObservers', company: 'commentingCompany', public: 'commentingPublic' }],
      addingMembers: ['settingAddingMembers', { admins: 'addingAdmins', members: 'addingMembers' }],
      companyEditing: ['settingCompanyEditing'],
      showComplete: ['settingShowComplete'],
      covers: ['settingCovers'],
      cardCounts: ['settingCardCounts'],
      cardAging: ['settingCardAging', { off: 'agingOff', fade: 'agingFade', wear: 'agingWear' }],
    };
    const settingValue = (name, value) => typeof value === 'boolean' ? t(value ? 'settingOn' : 'settingOff') : t(settingWords[name]?.[1]?.[value] ?? 'settingOn');

    // The board's name, renamed in place by its Members and Admins.
    const title = document.getElementById('board-name');
    let renamingBoard = false;
    function drawBoardTitle() {
      if (renamingBoard) return;
      const name = board?.name ?? title.textContent;
      if (!canChange) { title.replaceChildren(el('bdi', { text: name })); return; }
      title.replaceChildren(el('button', { type: 'button', class: 'board-name-button', 'aria-label': t('renameBoard', name), onclick: () => {
        renamingBoard = true;
        const input = el('input', { type: 'text', class: 'board-name-input', dir: 'auto', maxlength: '200', value: name, 'aria-label': t('boardName') });
        let done = false;
        const finish = keep => {
          if (done) return;
          done = true;
          renamingBoard = false;
          const named = input.value.replace(/\s+/g, ' ').trim();
          if (keep && named && named !== board.name) {
            const before = board.name;
            board.name = named;
            document.title = named;
            write('PATCH', `boards/${boardId}`, { name: named }).then(made => { if (!made) { board.name = before; document.title = before; drawBoardTitle(); } });
          }
          drawBoardTitle();
          title.querySelector('button')?.focus();
        };
        input.addEventListener('keydown', event => {
          if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); finish(true); }
          else if (event.key === 'Escape') { event.preventDefault(); finish(false); }
        });
        input.addEventListener('blur', () => finish(true));
        title.replaceChildren(input);
        input.focus();
        input.select();
      } }, el('bdi', { text: name })));
    }

    // The star beside its name, and the Boards switcher: the person's boards, their starred ones first.
    const starButton = el('button', { type: 'button', class: 'star-button', id: 'star-button', 'aria-pressed': 'false', onclick: () => toggleStar() });
    const switcherButton = el('button', { type: 'button', class: 'switcher-button', id: 'switcher-button', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': 'switcher', text: t('boardsSwitcher'),
      onclick: () => toggleSwitcher() });
    const switcher = el('div', { class: 'switcher', id: 'switcher', role: 'menu', 'aria-label': t('boardsSwitcher'), hidden: true });
    async function toggleStar() {
      if (!board) return;
      const starred = !board.you.starred;
      board.you.starred = starred;
      drawHead();
      try { await api('PUT', `boards/${boardId}/star`, { starred }); }
      catch (error) { board.you.starred = !starred; drawHead(); say(failedWith(error)); }
    }
    async function toggleSwitcher() {
      const open = switcher.hidden;
      switcher.hidden = !open;
      switcherButton.setAttribute('aria-expanded', String(open));
      if (!open) return;
      switcher.replaceChildren(el('p', { class: 'empty', text: '…' }));
      try {
        const boards = await api('GET', 'boards');
        switcher.replaceChildren(...boards.map(one => el('a', { role: 'menuitem', href: `b/${one.id}`, class: one.starred ? 'starred' : undefined, 'aria-current': one.id === boardId ? 'page' : undefined,
          'aria-label': t(one.starred ? 'openStarredBoard' : 'openBoard', one.name) }, el('bdi', { text: one.name }), one.starred ? el('span', { class: 'star-mark', 'aria-hidden': 'true', text: '★' }) : null)));
        switcher.querySelector('a')?.focus();
      } catch { switcher.replaceChildren(el('p', { class: 'empty', text: t('loadFailed') })); }
    }

    // A board whose Company editing is on is joined unasked by a Member of the Company who reads it.
    const joinButton = el('button', { type: 'button', class: 'join-button primary', id: 'join-button', text: t('joinBoard'), onclick: async () => {
      joinButton.disabled = true;
      try { await api('POST', `boards/${boardId}/join`); location.reload(); }
      catch (error) { joinButton.disabled = false; say(refusal(error)); }
    } });

    const menuButton = el('button', { type: 'button', class: 'board-menu-button', id: 'board-menu-button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'board-menu', text: t('boardMenu'),
      onclick: () => { if (menuOpen) closeBoardMenu(); else openBoardMenu('menu'); } });
    const drawer = el('aside', { class: 'board-menu', id: 'board-menu', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'board-menu-title', hidden: true });
    const closedBanner = el('div', { class: 'closed-banner', id: 'closed-banner', role: 'status', hidden: true });
    if (!visiting) {
      boardPage.querySelector('.back')?.after(switcherButton, switcher);
      title.after(starButton);
      tools.append(menuButton);
      boardPage.append(drawer);
    }
    boardPage.querySelector('.board-head').after(closedBanner);

    /** What is drawn from the board's read beside its lists: its name, star, join button, closed banner and open drawer. */
    function drawHead() {
      if (!board) return;
      drawBoardTitle();
      starButton.setAttribute('aria-pressed', String(Boolean(board.you?.starred)));
      starButton.setAttribute('aria-label', t(board.you?.starred ? 'unstarBoard' : 'starBoard'));
      starButton.title = t(board.you?.starred ? 'unstarBoard' : 'starBoard');
      starButton.textContent = board.you?.starred ? '★' : '☆';
      // A Member of the Company acting as a Member by Company editing joins with one press; they need not ask.
      if (!visiting && !me.member && role === 'member' && !closed) { askButton.remove(); if (!joinButton.isConnected) tools.insertBefore(joinButton, menuButton); }
      canvas.dataset.covers = board.settings?.covers === false ? 'off' : 'on';
      canvas.dataset.aging = board.settings?.cardAging ?? 'off';
      closedBanner.hidden = !closed;
      if (closed) closedBanner.replaceChildren(el('p', { text: t('boardClosedSaid') }), isAdmin ? el('div', { class: 'row' },
        el('button', { type: 'button', class: 'primary', id: 'reopen-board', text: t('reopenBoard'), onclick: () => reopen() }),
        el('button', { type: 'button', class: 'danger', id: 'delete-board', text: t('deleteBoard'), onclick: () => openBoardMenu('delete') })) : null);
      // The Labels panel follows the board's labels, but a label being made or edited is not drawn again under the
      // person's hands.
      if (menuOpen && (['menu', 'about', 'settings', 'archived'].includes(menuPanel) || (menuPanel === 'labels' && !labelEditing))) drawBoardMenu();
    }

    function openBoardMenu(panelName) {
      menuOpen = true; menuPanel = panelName; menuSaid = ''; confirmDelete = null; labelSearch = ''; labelEditing = null;
      menuButton.setAttribute('aria-expanded', 'true');
      drawer.hidden = false;
      if (panelName === 'activity') readActivity();
      if (panelName === 'archived') readArchived();
      if (panelName === 'about' && !people) readPeople();
      drawBoardMenu();
      drawer.querySelector('.panel-body input, .panel-body textarea, .board-menu-items button, .panel-body button')?.focus();
    }
    function closeBoardMenu() { menuOpen = false; drawer.hidden = true; menuButton.setAttribute('aria-expanded', 'false'); menuButton.focus(); }
    const showPanel = name => { openBoardMenu(name); };

    function drawBoardMenu() {
      if (!menuOpen || !board) return;
      const active = document.activeElement && drawer.contains(document.activeElement) ? document.activeElement : null;
      const focused = active?.id || null;
      // A field being typed in keeps where its caret was when the panel is drawn again by a change from elsewhere.
      const caret = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
      const titles = { menu: 'boardMenu', about: 'aboutBoard', visibility: 'visibility', settings: 'boardSettings', labels: 'labels', activity: 'activityTitle', archived: 'archivedItems', copy: 'copyBoard', close: 'closeBoard', delete: 'deleteBoard' };
      if (menuPanel === 'labels' && labelEditing) titles.labels = labelEditing.id ? 'editLabelTitle' : 'createLabelTitle';
      const head = el('div', { class: 'panel-head' },
        menuPanel !== 'menu' ? el('button', { type: 'button', class: 'back', id: 'board-menu-back', text: `${rtl ? '›' : '‹'} ${t('back')}`,
          onclick: () => { if (menuPanel === 'labels' && labelEditing) labelsList(); else showPanel('menu'); } }) : null,
        el('h2', { id: 'board-menu-title', tabindex: '-1', text: t(titles[menuPanel]).replace(/…$/, '') }),
        el('button', { type: 'button', class: 'close', 'aria-label': t('close'), text: '×', onclick: closeBoardMenu }));
      const body = el('div', { class: 'panel-body' });
      ({ menu: drawMenuItems, about: drawAbout, visibility: drawVisibilityPanel, settings: drawSettings, labels: drawLabels, activity: drawActivity, archived: drawArchive, copy: drawCopy, close: drawClose, delete: drawDelete })[menuPanel](body);
      if (menuSaid) body.append(el('p', { class: 'share-said', role: 'status', text: menuSaid }));
      drawer.replaceChildren(head, body);
      if (focused) { const again = document.getElementById(focused); again?.focus(); if (caret && again && typeof again.setSelectionRange === 'function') again.setSelectionRange(...caret); }
    }

    function drawMenuItems(body) {
      const item = (id, text, onclick, extra = {}) => el('button', { type: 'button', id, text, onclick, ...extra });
      const check = (id, text, on, onclick) => el('button', { type: 'button', id, class: 'check', role: 'switch', 'aria-checked': String(on), text, onclick });
      body.append(el('div', { class: 'board-menu-items' },
        item('menu-about', t('aboutBoard'), () => showPanel('about')),
        item('menu-visibility', t('visibilityIs', visibilityWord(visibility)), () => showPanel('visibility')),
        item('menu-settings', t('boardSettings'), () => showPanel('settings')),
        item('menu-labels', t('labels'), () => showPanel('labels')),
        item('menu-activity', t('activityTitle'), () => showPanel('activity')),
        item('menu-archived', t('archivedItems'), () => showPanel('archived')),
        el('hr', { role: 'separator' }),
        check('menu-watch', t('watchBoard'), Boolean(board.you?.watching), () => toggleWatch()),
        check('menu-star', t('starBoard'), Boolean(board.you?.starred), () => toggleStar()),
        makesBoards ? item('menu-copy', t('copyBoard'), () => showPanel('copy')) : null,
        isAdmin && !closed ? item('menu-close', t('closeBoard'), () => showPanel('close')) : null,
        isAdmin && closed ? item('menu-reopen', t('reopenBoard'), () => reopen()) : null));
    }
    // Labels (#1646): the board's labels with their colours and names, searched; its Members and Admins make, edit and
    // delete them here as on an open card (labelForm), each change an activity entry that reaches everyone on the board.
    /** Back from a label being made or edited to the board's labels, the focus on the label's own edit button. */
    function labelsList() {
      const was = labelEditing?.id;
      labelEditing = null;
      drawBoardMenu();
      (was && document.getElementById(`edit-label-${was}`) || document.getElementById('board-labels-search'))?.focus();
    }
    function drawLabels(body) {
      body.classList.add('board-labels');
      if (labelEditing && canChange) {
        body.append(...labelForm(labelEditing, { redraw: drawBoardMenu, root: () => drawer, back: labelsList }));
        return;
      }
      const search = el('input', { type: 'search', id: 'board-labels-search', value: labelSearch, placeholder: t('searchLabels'), 'aria-label': t('searchLabels'), dir: 'auto' });
      search.addEventListener('input', () => { labelSearch = search.value; drawBoardMenu(); });
      const wanted = labelSearch.trim().toLocaleLowerCase();
      const shown = board.labels.filter(label => labelText(label).toLocaleLowerCase().includes(wanted));
      const edit = label => { labelEditing = { id: label.id, name: label.name, colour: label.colour }; drawBoardMenu(); drawer.querySelector('.panel-body input')?.focus(); };
      body.append(...[search,
        shown.length ? el('ul', { class: 'picks labels' }, shown.map(label => el('li', {}, chip(label),
          canChange && !label.id.startsWith('pending-') ? el('button', { type: 'button', class: 'edit', id: `edit-label-${label.id}`, 'aria-label': t('editLabel', labelText(label)), text: '✎', onclick: () => edit(label) }) : null)))
          : el('p', { class: 'empty', text: board.labels.length ? t('noMatches') : t('noLabels') }),
        canChange ? el('button', { type: 'button', class: 'wide', id: 'create-label', text: t('createLabel'), onclick: () => {
          labelEditing = { id: null, name: labelSearch.trim(), colour: 'green' }; drawBoardMenu(); drawer.querySelector('.panel-body input')?.focus(); } }) : null,
        colourBlindSwitch()].filter(Boolean));
    }
    async function toggleWatch() {
      const watching = !board.you.watching;
      board.you.watching = watching;
      drawBoardMenu();
      try { await api('PUT', `boards/${boardId}/watch`, { watching }); }
      catch (error) { board.you.watching = !watching; menuSaid = failedWith(error); drawBoardMenu(); }
    }

    // About this board: who made it and when, its Admins, and its description, which its Members and Admins change.
    function drawAbout(body) {
      const admins = people ? people.members.filter(one => one.role === 'admin') : null;
      const when = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium' }).format(new Date(board.madeAt));
      body.append(el('p', { class: 'about-made', text: t('madeBy', board.madeBy?.name ?? '…', when) }),
        el('h3', { text: t('boardAdmins') }),
        admins ? el('ul', { class: 'people about-admins' }, admins.map(one => el('li', {}, el('bdi', { text: one.name })))) : el('p', { class: 'empty', text: '…' }),
        el('h3', { text: t('description') }));
      if (!canChange) { body.append(el('p', { class: 'description', dir: 'auto', text: board.description || t('noDescription') })); return; }
      const text = el('textarea', { id: 'board-description', rows: '6', maxlength: '16384', dir: 'auto', 'aria-label': t('description'), placeholder: t('boardDescriptionPlaceholder') });
      // What is typed and not yet saved stays while the panel is drawn again; a description changed elsewhere shows
      // only in a box not being edited.
      const typed = document.getElementById('board-description');
      const edited = typed && typed.value !== typed.dataset.from;
      text.dataset.from = edited ? typed.dataset.from : board.description ?? '';
      text.value = edited ? typed.value : board.description ?? '';
      body.append(text, el('button', { type: 'button', class: 'primary', id: 'save-description', text: t('save'), onclick: async () => {
        const sent = text.value, description = sent.trim();
        const before = board.description;
        board.description = description;
        const made = await write('PATCH', `boards/${boardId}`, { description });
        menuSaid = made ? t('descriptionSaved') : t('saveFailed');
        // The box there now, which a redraw while this was saved may have put in this one's place, counts what was sent as
        // saved: anything typed after it still shows as not saved.
        const field = document.getElementById('board-description');
        if (!made) board.description = before; else if (field) field.dataset.from = sent;
        drawBoardMenu();
      } }));
    }
    function drawVisibilityPanel(body) {
      if (!isAdmin || closed) { body.append(el('p', { text: visibilityWord(visibility) }), el('p', { class: 'note', text: t(`visibility${visibility[0].toUpperCase()}${visibility.slice(1)}Said`) })); return; }
      body.append(el('div', { role: 'radiogroup', class: 'choices', 'aria-label': t('visibility') }, ['private', 'company', 'public'].map(one => el('button', { type: 'button', role: 'radio', id: `menu-visibility-${one}`,
        'aria-checked': String(one === visibility), disabled: savingVisibility, onclick: async () => { await changeVisibility(one); drawBoardMenu(); } },
      el('strong', { text: visibilityWord(one) }), el('span', { text: t(`visibility${one[0].toUpperCase()}${one.slice(1)}Said`) })))));
    }

    // Settings: everyone who reads the board sees them; its Admins change them, each saved as it is chosen.
    function drawSettings(body) {
      const settings = board.settings;
      const changes = isAdmin && !closed;
      const save = async (name, value) => {
        const before = settings[name];
        settings[name] = value;
        draw();
        const made = await write('PATCH', `boards/${boardId}`, { [name]: value });
        if (!made) { settings[name] = before; draw(); }
        else if (name === 'companyEditing' || name === 'addingMembers') menuSaid = t('settingSaved');
        drawBoardMenu();
      };
      const choices = name => el('fieldset', { class: 'setting', id: `setting-${name}` }, el('legend', { text: t(settingWords[name][0]) }),
        Object.keys(settingWords[name][1]).map(value => el('label', {}, el('input', { type: 'radio', name: `setting-${name}`, value, checked: settings[name] === value, disabled: !changes,
          onchange: () => save(name, value) }), el('span', { text: t(settingWords[name][1][value]) }))));
      const toggle = (name, said) => el('label', { class: 'setting toggle' }, el('input', { type: 'checkbox', id: `setting-${name}`, checked: settings[name], disabled: !changes,
        onchange: event => save(name, event.target.checked) }), el('span', {}, el('strong', { text: t(settingWords[name][0]) }), el('span', { class: 'note', text: t(said) })));
      if (!changes) body.append(el('p', { class: 'note', text: t(closed ? 'boardClosedSaid' : 'settingsAdminsOnly') }));
      body.append(el('h3', { text: t('permissions') }), choices('commenting'), choices('addingMembers'), toggle('companyEditing', 'companyEditingSaid'),
        el('h3', { text: t('cardFronts') }), toggle('showComplete', 'showCompleteSaid'), toggle('covers', 'coversSaid'), toggle('cardCounts', 'cardCountsSaid'), choices('cardAging'));
    }

    // Activity: All, or its Comments alone; newest first, fifty at a time.
    async function readActivity(more = false) {
      const turn = ++activityTurn;
      const before = more && activity?.length ? activity[activity.length - 1].id : null;
      try {
        const read = await api('GET', `boards/${boardId}/activity?${activityTab === 'comments' ? 'only=comments&' : ''}${before ? `before=${before}` : ''}`);
        if (turn !== activityTurn) return;
        activity = more ? [...(activity ?? []), ...read] : read;
        activityMore = read.length === 50;
      } catch { if (turn === activityTurn) menuSaid = t('loadFailed'); }
      if (menuPanel === 'activity') drawBoardMenu();
    }
    const sentenceKeys = {
      'board.created': 'didBoardCreated', 'list.created': 'didListCreated', 'list.renamed': 'didListRenamed', 'list.moved': 'didListMoved', 'list.archived': 'didListArchived',
      'list.restored': 'didListRestored', 'card.created': 'didCardCreated', 'card.moved': 'didCardMoved', 'card.renamed': 'didCardRenamed', 'list.copied': 'didListCopied',
      'list.sorted': 'didListSorted', 'list.colourChanged': 'didListColour', 'list.collapsed': 'didListCollapsed', 'list.expanded': 'didListExpanded', 'list.pinned': 'didListPinned',
      'list.unpinned': 'didListUnpinned', 'list.watched': 'didListWatched', 'list.unwatched': 'didListUnwatched', 'list.limitChanged': 'didListLimit', 'card.archived': 'didCardArchived',
      'board.visibility': 'didBoardVisibility', 'member.added': 'didMemberAdded', 'member.role': 'didMemberRole', 'member.removed': 'didMemberRemoved', 'member.left': 'didMemberLeft',
      'member.joined': 'didMemberJoined', 'link.made': 'didLinkMade', 'guest.invited': 'didGuestInvited', 'link.deleted': 'didLinkDeleted', 'join.asked': 'didJoinAsked', 'join.declined': 'didJoinDeclined',
      'board.renamed': 'didBoardRenamed', 'board.described': 'didBoardDescribed', 'board.setting': 'didBoardSetting', 'board.closed': 'didBoardClosed', 'board.reopened': 'didBoardReopened',
      'board.deleted': 'didBoardDeleted', 'board.watched': 'didBoardWatched', 'board.unwatched': 'didBoardUnwatched', 'card.restored': 'didCardRestored', 'card.deleted': 'didCardDeleted',
      'card.member_added': 'didCardMemberAdded', 'card.member_removed': 'didCardMemberRemoved', 'card.label_added': 'didCardLabelAdded', 'card.label_removed': 'didCardLabelRemoved',
      'label.created': 'didLabelCreated', 'label.changed': 'didLabelChanged', 'label.deleted': 'didLabelDeleted', 'card.start_changed': 'didCardStart',
      'card.due_changed': 'didCardDue', 'card.completed': 'didCardCompleted', 'card.repeat_changed': 'didCardRepeat', 'card.reminder_changed': 'didCardReminder',
      'card.repeated': 'didCardRepeated', 'checklist.added': 'didChecklistAdded', 'checklist.renamed': 'didChecklistRenamed', 'checklist.moved': 'didChecklistMoved',
      'checklist.deleted': 'didChecklistDeleted', 'item.added': 'didItemAdded', 'item.renamed': 'didItemRenamed', 'item.checked': 'didItemChecked',
      'item.unchecked': 'didItemUnchecked', 'item.moved': 'didItemMoved', 'item.deleted': 'didItemDeleted', 'item.member_changed': 'didItemMember',
      'item.due_changed': 'didItemDue', 'item.converted': 'didItemConverted',
      'card.described': 'didCardDescribed', 'card.file_added': 'didCardFileAdded',
      'comment.added': 'didCommentAdded', 'comment.edited': 'didCommentEdited', 'comment.deleted': 'didCommentDeleted',
      'comment.reacted': 'didCommentReacted', 'comment.unreacted': 'didCommentUnreacted', 'card.watched': 'didCardWatched', 'card.unwatched': 'didCardUnwatched',
      'card.attachment_added': 'didAttachmentAdded', 'card.attachment_renamed': 'didAttachmentRenamed', 'card.attachment_deleted': 'didAttachmentDeleted',
      'card.cover_changed': 'didCoverChanged', 'card.sticker_placed': 'didStickerPlaced', 'card.sticker_moved': 'didStickerMoved', 'card.sticker_removed': 'didStickerRemoved',
      // The open card's actions (#1379).
      'card.template': 'didCardTemplate', 'card.merged': 'didCardMerged', 'card.voted': 'didCardVoted', 'card.unvoted': 'didCardUnvoted',
    };
    /** The kinds whose entry's name is a label's, not the Plan card's (#1372). */
    const labelKinds = ['card.label_added', 'card.label_removed', 'label.created', 'label.changed', 'label.deleted'];
    /** One activity entry as a sentence: {0} who, {1} the Plan card, {2} the list, {3} and {4} what changed. */
    function sentenceOf(entry) {
      const before = entry.before ?? {}, after = entry.after ?? {};
      // A list or card moved to another board is named by what its entry recorded.
      // A checklist's or an item's entry names the checklist or item (#1374), not the Plan card.
      const ofChecklist = /^(checklist|item)\./.test(entry.kind);
      // An attachment's, a cover's or a sticker's entry (#1375) names its Plan card by the card alone.
      const ofCardPart = /^card\.(attachment|cover|sticker)_/.test(entry.kind);
      const named = labelKinds.includes(entry.kind) || ofChecklist || ofCardPart ? '…' : after.name ?? before.name ?? '…';
      const card = entry.cardName ?? named, list = entry.listName ?? (entry.card ? '…' : named), subject = entry.subjectName ?? '…';
      let key = sentenceKeys[entry.kind] ?? 'didSomething', detail = '', extra = '';
      if (entry.kind === 'board.created' && after.copiedFrom) key = 'didBoardCopied';
      if (['list.renamed', 'card.renamed', 'board.renamed'].includes(entry.kind)) detail = before.name ?? '';
      else if (entry.kind === 'list.copied') detail = before.name ?? '';
      else if (entry.kind === 'board.visibility') detail = visibilityWord(after.visibility);
      else if (['member.added', 'member.removed', 'join.declined', 'card.member_added', 'card.member_removed'].includes(entry.kind)) detail = subject;
      else if (labelKinds.includes(entry.kind)) { const was = entry.kind === 'card.label_added' || entry.kind === 'label.created' ? after : before; detail = was.colour ? labelText(was) : ''; if (entry.kind === 'label.changed') extra = after.colour ? labelText(after) : ''; }
      else if (ofChecklist) detail = after.name ?? before.name ?? '…';
      // An attachment's entry names it (#1375): as attached, or as it was called before a change.
      else if (entry.kind === 'card.attachment_added') detail = after.attachment?.name ?? '…';
      else if (entry.kind === 'card.attachment_renamed') { detail = before.name ?? '…'; extra = after.name ?? '…'; }
      else if (entry.kind === 'card.attachment_deleted') detail = before.name ?? '…';
      else if (entry.kind === 'card.completed' && after.complete === false) key = 'didCardReopened';
      else if (entry.kind === 'card.template' && after.template === false) key = 'didCardUntemplated';
      // A card merged into this one is named by its entry (#1379).
      else if (entry.kind === 'card.merged') detail = after.name ?? '…';
      else if (entry.kind === 'member.role') { detail = subject; extra = roleWord(after.role); }
      // A Guest's email keeps its own direction inside the sentence (#1371).
      else if (entry.kind === 'guest.invited') detail = after.email ? `\u2068${after.email}\u2069` : '';
      else if (entry.kind === 'board.setting') { const [name, value] = Object.entries(after)[0] ?? []; detail = name ? t(settingWords[name]?.[0] ?? 'boardSettings') : ''; extra = name ? settingValue(name, value) : ''; }
      const person = entry.person?.name ?? '…';
      return t(key, person, card, list, detail, extra);
    }
    function drawActivity(body) {
      body.append(el('div', { class: 'tabs', role: 'tablist', 'aria-label': t('activityTitle') }, ['all', 'comments'].map(one => el('button', { type: 'button', role: 'tab', id: `activity-${one}`,
        'aria-selected': String(activityTab === one), 'aria-controls': 'activity-list', text: t(one === 'all' ? 'activityAll' : 'activityComments'),
        onclick: () => { if (activityTab === one) return; activityTab = one; activity = null; readActivity(); drawBoardMenu(); document.getElementById(`activity-${one}`)?.focus(); } }))));
      const time = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });
      const list = el('ol', { class: 'activity', id: 'activity-list', role: 'tabpanel', 'aria-labelledby': `activity-${activityTab}` });
      if (!activity) list.append(el('li', { class: 'empty', text: '…' }));
      else if (!activity.length) list.append(el('li', { class: 'empty', text: t(activityTab === 'comments' ? 'noComments' : 'noActivity') }));
      else for (const entry of activity) list.append(el('li', { 'data-kind': entry.kind }, el('p', { dir: 'auto', text: sentenceOf(entry) }), el('time', { datetime: entry.at, text: time.format(new Date(entry.at)) })));
      body.append(list);
      if (activityMore) body.append(el('button', { type: 'button', id: 'activity-more', text: t('loadMore'), onclick: () => readActivity(true) }));
    }

    // Archived items: archived Plan cards or lists, searched by name; each restored, a card deleted for good, or many at once.
    async function readArchived() {
      const turn = ++archiveTurn;
      try {
        const read = await api('GET', `boards/${boardId}/archived${archiveQuery.trim() ? `?q=${encodeURIComponent(archiveQuery)}` : ''}`);
        if (turn !== archiveTurn) return;
        archive = read;
        // What was chosen and is no longer there is no longer chosen.
        for (const id of chosen.cards) if (!read.cards.some(one => one.id === id)) chosen.cards.delete(id);
        for (const id of chosen.lists) if (!board?.archivedLists.some(one => one.id === id)) chosen.lists.delete(id);
      } catch { if (turn === archiveTurn) menuSaid = t('loadFailed'); }
      if (menuPanel === 'archived') drawBoardMenu();
    }
    async function archiveAct(act, cards, lists) {
      menuSaid = ''; confirmDelete = null;
      // A list archived while its making was on its way is chosen by its object: its id is the store's by the time this is sent.
      const chosenLists = lists.map(id => board.archivedLists.find(one => one.id === id) ?? { id });
      const made = await write('POST', `boards/${boardId}/archived`, () => ({ act, ...(cards.length ? { cards } : {}), ...(chosenLists.length ? { lists: chosenLists.map(one => one.id) } : {}) }));
      if (made) {
        for (const id of [...made.cards, ...made.lists]) { chosen.cards.delete(id); chosen.lists.delete(id); }
        menuSaid = made.waiting.length ? t('restoreListFirst') : t(act === 'delete' ? 'deletedCount' : 'restoredCount', made.cards.length + made.lists.length);
        // What came back to the board is read with it.
        if (act === 'restore') refresh();
      } else menuSaid = t('saveFailed');
      await readArchived();
    }
    function drawArchive(body) {
      const search = el('input', { type: 'search', id: 'archive-search', dir: 'auto', value: archiveQuery, placeholder: t('searchArchive'), 'aria-label': t('searchArchive') });
      search.addEventListener('input', () => { archiveQuery = search.value; clearTimeout(archiveSearch); archiveSearch = setTimeout(readArchived, 200); });
      body.append(search, el('div', { class: 'tabs', role: 'tablist', 'aria-label': t('archivedItems') }, ['cards', 'lists'].map(one => el('button', { type: 'button', role: 'tab', id: `archive-${one}`,
        'aria-selected': String(archiveTab === one), 'aria-controls': 'archive-list', text: t(one === 'cards' ? 'archivedCards' : 'archivedLists'),
        onclick: () => { archiveTab = one; confirmDelete = null; drawBoardMenu(); document.getElementById(`archive-${one}`)?.focus(); } }))));
      // The lists are the page's own archived lists, an archive still on its way included, so one is restored at once;
      // the cards, which the page does not hold, are the archive's read.
      const said = archiveQuery.replace(/\s+/g, ' ').trim().toLowerCase();
      const items = archiveTab === 'lists' ? board.archivedLists.filter(list => !said || list.name.toLowerCase().includes(said)) : archive?.cards ?? null;
      const picked = chosen[archiveTab];
      const panel = el('div', { id: 'archive-list', role: 'tabpanel', 'aria-labelledby': `archive-${archiveTab}` });
      if (!items) panel.append(el('p', { class: 'empty', text: '…' }));
      else if (!items.length) panel.append(el('p', { class: 'empty', text: t(archiveQuery.trim() ? 'noArchivedMatch' : archiveTab === 'cards' ? 'noArchivedCards' : 'noArchivedLists') }));
      else {
        if (canChange) {
          const all = el('input', { type: 'checkbox', id: 'archive-all', checked: items.every(one => picked.has(one.id)),
            onchange: event => { for (const one of items) { if (event.target.checked) picked.add(one.id); else picked.delete(one.id); } drawBoardMenu(); } });
          const ids = [...picked];
          const bulk = el('div', { class: 'row bulk' }, el('label', {}, all, el('span', { text: t('selectAll') })),
            ids.length ? el('span', { class: 'note', text: t('chosenCount', ids.length) }) : null,
            ids.length ? el('button', { type: 'button', id: 'restore-chosen', text: t('restoreChosen'), onclick: () => archiveAct('restore', archiveTab === 'cards' ? ids : [], archiveTab === 'lists' ? ids : []) }) : null,
            ids.length && archiveTab === 'cards' ? el('button', { type: 'button', class: 'danger', id: 'delete-chosen', text: t('deleteChosen'), onclick: () => { confirmDelete = ids; drawBoardMenu(); } }) : null);
          panel.append(bulk);
        }
        if (confirmDelete) panel.append(el('div', { class: 'confirm', role: 'alertdialog', 'aria-labelledby': 'confirm-delete-said' },
          el('p', { id: 'confirm-delete-said', text: t('deleteCardsSure', confirmDelete.length) }),
          el('div', { class: 'row' }, el('button', { type: 'button', class: 'danger', id: 'confirm-delete', text: t('deleteForGood'), onclick: () => archiveAct('delete', confirmDelete, []) }),
            el('button', { type: 'button', id: 'cancel-delete', text: t('cancel'), onclick: () => { confirmDelete = null; drawBoardMenu(); } }))));
        panel.append(el('ul', { class: 'archive-items' }, items.map(one => {
          // A mirror is named by the card it shows, as the person may see it (#1379); a card of an open list opens, saying it
          // is archived, to be sent back or deleted from it.
          const called = one.mirrorOf ? (one.mirror?.hidden ? t('mirrorHidden') : one.mirror?.name ?? '') : one.name;
          const opens = archiveTab === 'cards' && board.archivedCards.some(card => card.id === one.id);
          const name = el('span', { class: 'item-name' }, opens ? el('button', { type: 'button', class: 'link', dir: 'auto', text: called, 'aria-label': t('openCard', called), onclick: () => openCard(one.id) }) : el('bdi', { text: called }),
            archiveTab === 'cards' ? el('span', { class: 'note', text: t(one.listArchived ? 'inArchivedList' : 'inListNamed', one.listName) }) : null);
          const row = el('li', { 'data-archived': one.id }, canChange ? el('input', { type: 'checkbox', 'aria-label': t('chooseItem', called), checked: picked.has(one.id),
            onchange: event => { if (event.target.checked) picked.add(one.id); else picked.delete(one.id); drawBoardMenu(); } }) : null, name);
          if (canChange) {
            row.append(el('button', { type: 'button', 'aria-label': t(archiveTab === 'cards' ? 'restoreCard' : 'restoreList', called), text: t('restore'),
              onclick: () => { if (archiveTab === 'lists') { chosen.lists.delete(one.id); archiveList(one, false).then(readArchived); drawBoardMenu(); } else archiveAct('restore', [one.id], []); } }));
            if (archiveTab === 'cards') row.append(el('button', { type: 'button', class: 'danger', 'aria-label': t('deleteCard', called), text: t('delete'), onclick: () => { confirmDelete = [one.id]; drawBoardMenu(); } }));
          }
          return row;
        })));
      }
      body.append(panel);
    }

    // Copy board: a new board of the Company, by the name and visibility chosen, with its cards or without them.
    function drawCopy(body) {
      const name = el('input', { type: 'text', id: 'copy-board-name', dir: 'auto', maxlength: '200', value: board.name });
      // The copy is first offered to whom this board is seen by: a private board's copy is shared only by a choice.
      const seen = el('select', { id: 'copy-board-visibility' }, ['company', 'private', 'public'].map(one => el('option', { value: one, text: visibilityWord(one), selected: one === visibility })));
      const keep = el('input', { type: 'checkbox', id: 'copy-board-cards', checked: true });
      const go = async () => {
        const named = name.value.replace(/\s+/g, ' ').trim();
        if (!named) return name.focus();
        menuSaid = '';
        try { const made = await api('POST', `boards/${boardId}/copy`, { name: named, visibility: seen.value, cards: keep.checked }); location.href = new URL(`b/${made.id}`, document.baseURI).href; }
        catch (error) { menuSaid = failedWith(error); drawBoardMenu(); }
      };
      name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); go(); } });
      body.append(el('label', { for: 'copy-board-name', text: t('boardName') }), name, el('label', { for: 'copy-board-visibility', text: t('visibility') }), seen,
        el('label', { class: 'toggle' }, keep, el('span', { text: t('keepCards') })), el('p', { class: 'note', text: t('copyBoardSaid') }),
        el('button', { type: 'button', class: 'primary', id: 'copy-board-button', text: t('copyBoardButton'), onclick: go }));
    }
    // Close board, with a word of what it does; a closed board is reopened or deleted for good from its banner or here.
    function drawClose(body) {
      body.append(el('p', { text: t('closeBoardSaid') }), el('button', { type: 'button', class: 'danger', id: 'close-board-button', text: t('closeBoardButton'), onclick: async () => {
        const made = await write('PATCH', `boards/${boardId}`, { closed: true });
        if (made) location.reload(); else { menuSaid = t('saveFailed'); drawBoardMenu(); }
      } }));
    }
    function drawDelete(body) {
      body.append(el('p', { text: t('deleteBoardSaid') }), el('button', { type: 'button', class: 'danger', id: 'delete-board-button', text: t('deleteBoardButton'), onclick: async () => {
        try { await api('DELETE', `boards/${boardId}`); location.href = new URL('./', document.baseURI).href; }
        catch (error) { menuSaid = refusal(error); drawBoardMenu(); }
      } }));
    }
    async function reopen() {
      try { await api('PATCH', `boards/${boardId}`, { closed: false }); location.reload(); }
      catch (error) { say(refusal(error)); }
    }
    /** The board was deleted: it is gone from the page, which says so. */
    function gone() { board = null; canvas.replaceChildren(el('p', { class: 'empty', text: t('boardMissing') })); closeBoardMenu(); }

    // A press outside the drawer or the switcher closes it; Escape too, the drawer's panel first going back to its menu.
    document.addEventListener('pointerdown', event => {
      if (!switcher.hidden && !event.target.closest('.switcher, .switcher-button')) { switcher.hidden = true; switcherButton.setAttribute('aria-expanded', 'false'); }
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (!switcher.hidden) { event.preventDefault(); switcher.hidden = true; switcherButton.setAttribute('aria-expanded', 'false'); switcherButton.focus(); }
      else if (menuOpen && drawer.contains(document.activeElement) && document.activeElement?.tagName !== 'SELECT') {
        event.preventDefault();
        if (confirmDelete) { confirmDelete = null; drawBoardMenu(); }
        else if (menuPanel === 'labels' && labelEditing) labelsList();
        else if (menuPanel !== 'menu') { showPanel('menu'); }
        else closeBoardMenu();
      }
    });
    if (closed) say(t('boardClosedSaid'));

    if (!canChange && !closed) say(t('readOnly'));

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
        // A card a mirror on this board shows was changed (#1379): the board is read again, the mirror with it.
        else if (message.kind === 'mirror') refresh();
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
