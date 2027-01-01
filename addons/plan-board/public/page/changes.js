import { canvas } from './shared.js';
import { roleOf } from '../card-role.mjs';
import { behind, boardId, busy, listOf, load, placed, refresh } from './board.js';
import { ageOf, draw } from './lists.js';
import { cardOf, closeCard, foundOf, myself } from './card.js';
import { peopleIn, readHistory } from './comments.js';
import { drawVisibility, readPeople, shareOpen } from './sharing.js';
import { gone, readArchived } from './board-menu.js';
import { readActivity } from './activity.js';
import { noticed } from './shortcuts.js';
import { held, personNamed } from './state.js';
import { drawAgain } from './drawn-again.js';

// Everyone's changes, as they happen (#1369, #1701): each change the socket brings put on the board in the order it was
// made, once nothing of this page's own is under way, and what a write saved puts back on the page.
export const inbox = [], largestInbox = 1000;
export const received = message => {
  if (!(message.id > held.lastChange)) return;
  // Waiting to read the board again after a read failed: that read will hold this change.
  if (behind && !held.loading) return;
  // Too many waiting (behind a slow read, a drag, a rename or this page's own writes): they are let go, and the
  // board read again once nothing holds it, a read that holds them all.
  if (inbox.length >= largestInbox) {
    inbox.push(message);
    letGo();
    if (held.loading) held.loadAgain = true; else if (busy() || held.waiting > 0) held.stale = true; else load();
    return;
  }
  inbox.push(message);
  drain();
};
/** A change that may be about a card's content or whether it still waits for its reviewer (#5555): content.js follows it. */
const ofContent = /^(?:card\.(?:content_|described$|attachment_|archived$|restored$|moved$|merged$|deleted$)|list\.(?:archived|restored|moved)$)/;
/** A rule made, changed or stopped, or a change a rule made (#1392): an open Automation panel reads its rules again. */
const ofRules = message => Boolean(message.entry?.rule) || /^rule\./.test(message.entry?.kind ?? '');
/**
 * The changes waiting let go for a read of the board, which holds them (#3674): what that read does not bring is done
 * for them now. A read draws the board and an open Activity panel (load), never the board's rules: an open Automation
 * panel is told of a rule change among them.
 */
export function letGo() {
  const rules = inbox.some(message => message.id > held.lastChange && ofRules(message));
  inbox.length = 0;
  if (rules) held.rulesChanged?.();
}
export function drain() {
  if (!held.board || held.loading || behind || busy()) return;
  // A change put on the page from what it held, whose board is read again once it is drawn (apply's 'read').
  let changed = false, ownChanged = false, readAfter = false;
  const content = [];
  queueMicrotask(() => { for (const entry of content) held.contentChanged?.(entry); });
  // A change of the open card, anyone's, is in its history: read again once the changes waiting are taken (#1376).
  if (held.opened && !held.cell && inbox.some(message => message.entry?.card === held.opened)) queueMicrotask(readHistory);
  while (inbox.length) {
    const message = inbox.shift();
    if (!(message.id > held.lastChange)) continue;
    held.lastChange = message.id;
    // A rule made, changed or stopped, or a change a rule made, reaches an open Automation panel (#1392).
    if (ofRules(message)) held.rulesChanged?.();
    if (ofContent.test(message.entry?.kind ?? '')) content.push(message.entry);
    if (message.entry?.card) held.enteringChanged?.();
    // A Plan card changed is no longer old, for card aging (#1381), whoever changed it.
    const aged = message.entry?.card ? touch(message.entry.card, message.entry.at) : false;
    // This page's own change is on it already: the board is drawn again only when a card it changed looks younger.
    // A change of the person's own that Z undoes is offered to undo, and the offer goes once it is undone (#1391).
    noticed(message.entry, message.own);
    if (message.own) {
      // A write this page lost (#3166) may be saved after the board was read again: the board is read again for its change,
      // never taken as one the page already drew, since that read may be older than it.
      if (held.lost > 0) { held.lost--; letGo(); refresh(); return; }
      held.ownOnItsWay--; changed ||= aged; ownChanged = true; continue;
    }
    if (held.waiting > 0) { held.stale = true; continue; }
    if (held.ownOnItsWay > 0) { letGo(); refresh(); return; }
    const applied = apply(message);
    if (!applied) { letGo(); refresh(); return; }
    if (applied === 'read') readAfter = true;
    // The board was deleted: nothing more is put on it.
    if (!held.board) { inbox.length = 0; return; }
    changed = true;
  }
  // This page's own change is in the open Activity panel too.
  if (ownChanged && held.menuOpen && held.menuPanel === 'activity') readActivity();
  if (changed) {
    draw();
    // The open card's list went to another board.
    if (held.opened && !foundOf(held.opened)) closeCard(false);
  }
  if (readAfter) refresh();
}
/** When a Plan card the page holds was last changed; true when that changes how old its front looks. */
const touch = (id, at) => {
  const aging = held.board.settings?.cardAging && held.board.settings.cardAging !== 'off';
  for (const list of held.board.lists) {
    const card = list.cards.find(one => one.id === id);
    if (card) { const before = ageOf(card.touched); card.touched = at; return Boolean(aging) && ageOf(at) !== before; }
  }
  return false;
};
/** Someone a Guest's page has no name for, as it holds the board's members and those the board named when read (#4452): the board is read again for them. */
const unnamed = id => Boolean(held.board.named) && !personNamed(id);
const byPosition = (one, other) => one.position - other.position;
/**
 * One change of someone else's put on the board, as the store made it; false when the page cannot (a list restored
 * comes back with Plan cards the page does not hold, or a change it does not know), and the board is read again; 'read'
 * when it was put on from what the page holds, which may miss something, and the board is read again once it is drawn.
 */
function apply({ entry, spreadOut }) {
  const after = entry.after ?? {};
  let restoredFromHeld = false;
  const anyList = id => listOf(id) ?? held.board.archivedLists.find(list => list.id === id);
  const cardOf = id => {
    for (const list of held.board.lists) { const card = list.cards.find(one => one.id === id); if (card) return { list, card }; }
    return null;
  };
  const anyCard = id => cardOf(id)?.card ?? held.board.archivedCards.find(one => one.id === id);
  switch (entry.kind) {
    case 'board.created': break;
    case 'list.created':
      if (!anyList(entry.list)) held.board.lists.push({ id: entry.list, name: after.name, position: after.position, archivedAt: null, colour: null, collapsed: false, pinned: false, cardLimit: null, watching: false, cards: [] });
      break;
    case 'list.renamed': { const list = anyList(entry.list); if (!list) return false; list.name = after.name; break; }
    case 'list.moved': {
      const list = anyList(entry.list);
      // To another board (#1380): it leaves this one; one that came here with its Plan cards is read with them.
      if (after.board && after.board !== boardId) {
        if (!list) break;
        const from = list.archivedAt ? held.board.archivedLists : held.board.lists;
        from.splice(from.indexOf(list), 1);
        if (held.composer?.list === list.id) held.composer = null;
        if (held.menu === list.id) held.menu = null;
        break;
      }
      if (!list) return false;
      list.position = after.position;
      break;
    }
    case 'list.archived': {
      const list = listOf(entry.list);
      if (!list) return false;
      held.board.lists.splice(held.board.lists.indexOf(list), 1);
      list.archivedAt = entry.at;
      held.board.archivedLists.push(list);
      if (held.composer?.list === list.id) held.composer = null;
      if (held.menu === list.id) held.menu = null;
      break;
    }
    case 'list.restored': {
      // A list this page saw archived (list.archived above) holds the Plan cards it had then, and none of them could change
      // while it was archived: it is back at once, as quickly as any other change, not after a read of the whole board
      // (#3659). The read that follows brings what the page may miss (a label or a member of the board changed meanwhile);
      // a list read archived, whose Plan cards the page never held, waits for that read. So does one holding a mirror or a
      // link to a board: what it shows of another board is the person's to see only as a read says it is now.
      const list = held.board.archivedLists.find(one => one.id === entry.list);
      if (!list || !Array.isArray(list.cards)) return false;
      if (list.cards.some(card => card.mirrorOf || roleOf(card.name, location.origin)?.role === 'board')) return false;
      held.board.archivedLists.splice(held.board.archivedLists.indexOf(list), 1);
      list.archivedAt = null;
      held.board.lists.push(list);
      restoredFromHeld = true;
      break;
    }
    case 'card.created': {
      const list = listOf(after.list);
      // A mirror (#1379) is read with the card it shows, as the person may see it; a link to a board with that board (#1378).
      if (!list || after.mirrorOf || roleOf(after.name, location.origin)?.role === 'board') return false;
      // A copy of a card (#1380) has its dates, members and labels (#1372), or the parts of them chosen (#1379); a copy
      // of a card of another board is read. A copy with checklists has items whose ids the page does not hold, as a copy
      // with attachments, stickers or comments has rows of their own (#1788): the board is read again.
      const source = after.copiedFrom ? cardOf(after.copiedFrom)?.card ?? held.board.archivedCards.find(one => one.id === after.copiedFrom) : null;
      if (after.copiedFrom && !source) return false;
      const kept = part => source && (after.kept ?? ['checklists', 'labels', 'members', 'attachments', 'comments', 'stickers', 'fields']).includes(part);
      if (kept('checklists') && source.checklists?.length) return false;
      if ((kept('attachments') && source.attachments?.length) || (kept('stickers') && source.stickers?.length) || (kept('comments') && source.comments)) return false;
      // A copy's images are its own files, which the page does not know of: it reads the board again (#1373).
      if (source?.description?.includes('](files/')) return false;
      // Its number comes with the board read next; until then the card's Share reads it. A card made from a checklist
      // item (#1374) has the item's member and due date.
      // Its Custom Fields' values come with a copy on the board that keeps them (#1386, #2940).
      if (!cardOf(entry.card)) list.cards.push({ fields: kept('fields') ? { ...source.fields } : {}, start: source?.start ?? null, due: after.due ?? source?.due ?? null, complete: source?.complete ?? false, repeat: source?.repeat ?? null, reminder: source?.reminder ?? null, number: null, voters: [], mirrorOf: null, checklists: [], description: source?.description ?? '', watching: false, attachments: [], cover: source?.cover?.colour || kept('attachments') ? source?.cover ?? null : null, stickers: [], comments: 0,
        template: Boolean(source && !after.kept && source.template),
        // Its location: added on the Map view (#1389), or a copy's.
        location: after.location ?? source?.location ?? null,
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
    // A name that links to a board is read with that board, as the person may see it (#1378).
    case 'card.renamed': { const found = cardOf(entry.card); if (!found || roleOf(after.name, location.origin)?.role === 'board') return false; found.card.name = after.name; delete found.card.linked; break; }
    // The open card's changes (#1372): its members, its labels, its dates, and the board's labels.
    case 'card.member_added': case 'card.member_removed': case 'card.label_added': case 'card.label_removed': {
      const found = cardOf(entry.card);
      const [field, id] = entry.kind.includes('member') ? ['members', (entry.after ?? entry.before).person] : ['labels', (entry.after ?? entry.before).label];
      if (!found || (field === 'members' && !personNamed(id)) || (field === 'labels' && !held.board.labels.some(label => label.id === id))) return false;
      const others = found.card[field].filter(one => one !== id);
      // A card's labels stand in the order the board's were made, as the store reads them.
      found.card[field] = !entry.kind.endsWith('_added') ? others
        : field === 'members' ? [...others, id] : held.board.labels.filter(label => label.id === id || others.includes(label.id)).map(label => label.id);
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
      held.board.archivedCards.unshift(Object.assign(found.card, { archivedAt: entry.at }));
      break;
    }
    case 'card.restored': {
      const card = held.board.archivedCards.find(one => one.id === entry.card), list = card && listOf(card.list);
      if (!list) return false;
      held.board.archivedCards.splice(held.board.archivedCards.indexOf(card), 1);
      card.archivedAt = null;
      list.cards.push(card);
      break;
    }
    case 'card.deleted': {
      held.board.archivedCards = held.board.archivedCards.filter(one => one.id !== entry.card);
      for (const list of held.board.lists) list.cards = list.cards.filter(one => one.id !== entry.card);
      break;
    }
    case 'card.template': { const found = anyCard(entry.card); if (!found) return false; found.template = after.template; break; }
    case 'card.voted': case 'card.unvoted': {
      const found = anyCard(entry.card);
      if (!found) return false;
      const person = (entry.after ?? entry.before)?.person;
      // With Hide votes on, another's vote names nobody (#3074, live.mjs): a page that holds the card's voters (its person
      // voted) reads the board again for them, and one that holds none has nothing to change.
      // The board read again does not read the open Activity panel, so it is read here for the vote.
      if (!person) { if (found.voters.includes(myself)) { if (held.menuPanel === 'activity') readActivity(); return false; } break; }
      // With Hide votes on, a person who has not voted holds no voters, as the store sends them none (#2825): another's
      // vote is not put on the card, and their own from another page reads the board again, which sends them every voter.
      if (held.board.settings?.votesHidden && !found.voters.includes(myself)) { if (person === myself && entry.kind === 'card.voted') return false; break; }
      if (entry.kind === 'card.voted' && unnamed(person)) return false;
      found.voters = entry.kind === 'card.voted' ? [...found.voters.filter(one => one !== person), person] : found.voters.filter(one => one !== person);
      if (held.board.settings?.votesHidden && person === myself && entry.kind === 'card.unvoted') found.voters = [];
      break;
    }
    case 'card.repeated': { const found = cardOf(entry.card); if (!found) return false; Object.assign(found.card, { start: after.start, due: after.due, complete: false }); break; }
    // Its description (#1373); an image put on it is in the description once that is saved.
    case 'card.described': { const found = cardOf(entry.card); if (!found) return false;
      if (peopleIn(after.description).some(unnamed)) return false;
      found.card.description = after.description; break; }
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
      if (held.viewing?.attachment === entry.before.attachment) held.viewing = null;
      break;
    }
    case 'card.cover_changed': { const found = cardOf(entry.card); if (!found) return false; found.card.cover = after.cover ?? null; break; }
    // A card's location (#1389).
    case 'card.location_set': case 'card.location_removed': { const found = cardOf(entry.card); if (!found) return false; found.card.location = after.location ?? null; break; }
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
      if (!held.board.labels.some(label => label.id === after.label)) held.board.labels.push({ id: after.label, name: after.name, colour: after.colour });
      break;
    case 'label.changed': { const label = held.board.labels.find(one => one.id === after.label); if (!label) return false; Object.assign(label, { name: after.name, colour: after.colour }); break; }
    case 'label.deleted': {
      const gone = entry.before.label;
      held.board.labels = held.board.labels.filter(label => label.id !== gone);
      for (const list of held.board.lists) for (const card of list.cards) card.labels = card.labels.filter(one => one !== gone);
      break;
    }
    // Who is on the board, its visibility, its invite link and requests to join (#1370): nothing of the canvas
    // changes; the visibility shown and an open Share dialog follow.
    case 'board.visibility': if (!held.savingVisibility) { held.visibility = after.visibility; drawVisibility(); } break;
    case 'member.added': case 'member.role': case 'member.removed': case 'member.left': case 'member.joined':
    case 'member.manages_given': case 'member.manages_taken':
    case 'link.made': case 'link.deleted': case 'join.asked': case 'join.declined': {
      // The board's members are the people a comment mentions (#1376).
      const person = (entry.after ?? entry.before)?.person;
      if (['member.added', 'member.joined'].includes(entry.kind) && person && !held.board.members.includes(person)) {
        // A person the page has no name for (a private board reads only its own people) is read with the board.
        if (!held.board.people.some(one => one.id === person)) return false;
        held.board.members.push(person);
      }
      const left = ['member.removed', 'member.left'].includes(entry.kind);
      if (left) held.board.members = held.board.members.filter(one => one !== person);
      if (shareOpen) readPeople();
      // Who a Guest may choose is the board's members (#4452): the list is read again without the one who left.
      if (left && held.board.named) return 'read';
      break;
    }
    // The board menu (#1381): its name, description and settings follow; a board closed or reopened, or whose
    // Company editing changed, is drawn again for what it now lets the person do; one deleted is gone.
    case 'board.renamed': held.board.name = after.name; break;
    case 'board.described': held.board.description = after.description; break;
    // Its background (#1382), drawn with the board.
    case 'board.background': held.board.background = after.background ?? null; break;
    case 'board.setting':
      if ('companyEditing' in after || 'addingMembers' in after) { drawAgain(); break; }
      // Hide votes turned on or off changes which voters each card's read sends the person (#2825): the board is read again.
      if ('votesHidden' in after) return false;
      held.board.settings = { ...held.board.settings, ...after };
      break;
    case 'board.closed': case 'board.reopened': drawAgain(); break;
    // A board made a template or turned back (#1383): its banner and its menu follow.
    case 'board.template': held.board.template = after.template; break;
    // A feature turned on or off (#1386): everything of it on the board follows; Card aging's is its setting's too.
    case 'board.feature':
      held.board.features = { ...held.board.features, [after.feature]: after.on };
      if (after.cardAging) held.board.settings = { ...held.board.settings, cardAging: after.cardAging };
      break;
    // A board's Custom Fields changed (#1386): read with the board, their options' ids among them.
    case 'field.created': case 'field.changed': case 'field.moved': case 'field.deleted': return false;
    // A card's value of a field set, changed or cleared (#1386).
    case 'card.field_set': case 'card.field_changed': case 'card.field_cleared': {
      const found = cardOf(entry.card);
      if (!found) return false;
      const fields = { ...found.card.fields };
      if (entry.kind === 'card.field_cleared') delete fields[after.field]; else fields[after.field] = after.value;
      found.card.fields = fields;
      break;
    }
    // A board's rules (#1392) are its Automation panel's, read again there (rulesChanged, above).
    // A Guest's page may hold no name for whom a rule made or changed names (#4452): the board is read again for them.
    case 'rule.made': case 'rule.changed': if (held.board.named) return 'read'; break;
    case 'rule.deleted': case 'rule.stopped': break;
    case 'board.deleted': gone(); return true;
    // Someone's own watch of the board is theirs.
    case 'board.watched': case 'board.unwatched': if (entry.person.id === myself) held.board.you.watching = after.watching; break;
    // A card's comments and their reactions are in its history, read again when one comes (drain); who watches a card
    // or a list is each person's own, so only their own pages follow it (#1376).
    // A card front counts its comments (#1378).
    case 'comment.added': case 'comment.deleted': { const found = cardOf(entry.card); if (found) found.card.comments = Math.max(0, (found.card.comments ?? 0) + (entry.kind === 'comment.added' ? 1 : -1)); break; }
    case 'comment.edited': case 'comment.reacted': case 'comment.unreacted': break;
    // A card's content submitted, taken back, answered or allowed again (#5555) is its own section's (contentChanged, above).
    // One submitted is on the card's front by its platforms (#5837); on a card of a piece it may name other channels, which the Calendar says (#5556): the board is read again for them.
    case 'card.content_submitted': { const card = cardOf(entry.card)?.card; if (card?.piece) return 'read'; if (card) card.platforms = after.platforms ?? []; break; }
    case 'card.content_withdrawn': case 'card.content_answered': case 'card.content_allowed': case 'card.content_held': case 'card.content_released': case 'card.content_written': case 'card.content_unsent': break;
    // The board's schedule list, and a card made a channel of another's piece or no more (#5556); its channels' names come with the board.
    case 'board.schedule_list': if (held.board.content) held.board.content.schedule = after.list ?? null; break;
    case 'card.piece_joined': for (const id of [entry.card, after.of]) { const card = anyCard(id); if (!card) return false; card.piece = after.piece; } return 'read';
    case 'card.piece_left': { const card = anyCard(entry.card); if (!card) return false; card.piece = null; break; }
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
  held.board.lists.sort((one, other) => Number(other.pinned) - Number(one.pinned) || byPosition(one, other));
  held.board.archivedLists.sort(byPosition);
  for (const list of held.board.lists) list.cards.sort(byPosition);
  if (held.menuPanel === 'activity') readActivity();
  if (held.menuPanel === 'archived') readArchived();
  // A composer below a Plan card that went to another list stays open at the end of its own.
  if (held.composer && held.composer.after !== 'end' && held.composer.after !== null && !listOf(held.composer.list)?.cards.some(card => card.id === held.composer.after)) held.composer.after = 'end';
  return restoredFromHeld ? 'read' : true;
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
      if (kind === 'item.member_changed' && after.member && unnamed(after.member)) return false;
      const field = { 'item.renamed': 'name', 'item.checked': 'checked', 'item.unchecked': 'checked', 'item.member_changed': 'member', 'item.due_changed': 'due' }[kind];
      at.item[field] = after[field];
    }
  }
  card.checklists.sort(byPosition);
  for (const checklist of card.checklists) checklist.items.sort(byPosition);
  return true;
}

Object.assign(held, { pending: 0 });
/**
 * A list or a Plan card added on the page gets its id and its position once saved, here and on the page. Nothing
 * else: a change made to it meanwhile (a rename, an archive) is already on the page and queued after this, so the
 * answer must not undo it.
 *
 * The page keeps the order of lists and Plan cards by where they stand in its arrays; `position` is only ever what
 * the store saved. A write works out the number it sends from its neighbours' saved positions when its turn comes,
 * so a move made later on the page never shifts one queued before it.
 */
export const saved = (item, made, attribute) => {
  const was = item.id;
  item.id = made.id;
  item.position = made.position;
  for (const name of attribute === 'card' ? ['data-card'] : ['data-list', 'data-cards']) {
    for (const element of canvas.querySelectorAll(`[${name}="${was}"]`)) element.setAttribute(name, made.id);
  }
  if (held.composer?.after === was) held.composer.after = made.id;
  if (held.composer?.list === was) held.composer.list = made.id;
  // The Table's Add row, with a list made a moment ago chosen, saves into it by its saved id.
  if (held.tableAddList === was) held.tableAddList = made.id;
  for (const option of canvas.querySelectorAll(`[data-key="table-add-list"] option[value="${was}"]`)) option.value = made.id;
};

