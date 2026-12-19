import { api, editRefusal, el, later, say, t } from './shared.js';
import { refresh, write } from './board.js';
import { draw, fileAddress } from './lists.js';
import { cardOf, colourWords, day, initials, myself, personOf, redrawFront, reminderWords, repeatWords, when } from './card.js';
import { agentFace, withPhoto } from './faces.js';
import { drawMarkdown } from './description.js';
import { valueWords } from './activity-words.js';
import { visiting } from './who.js';
import { held } from './state.js';
import { hold } from './settled.js';
import { readOrder } from './read-order.js';
import { icon } from '../card-icons.js';
import { linkName, linkOption, linksFound } from './mention-links.js';
import { showShare } from './sharing.js';
import { micFor } from './dictation.js';
import { cardOpening, writeTimer } from './timings.js';

/** When this area starts among the board page's (../../areas.mjs pageAreas). */
export const starts = { when: 'board' };

// A Plan card's comments, its history and watching it (#1376, #1701), and the Agents mentioned in them (#1384): offered
// in the @ list beside the board's people, each mention's Run shown working until it ends, then the Agent's comment under
// its name and face, which opens the Run, or a plain line when it could not answer.
const reactionSet = JSON.parse(document.getElementById('reactions')?.textContent || '[]');
const { mentions: mentionsBox } = globalThis.planBoardMarkdown;
/** The open card's history as last read, and what its comments' controls hold. */
let cardHistory = null, historyFailed = false, details = false, composing = false;
/**
 * The order of the open card's history (#3082, ADR 0064): each read takes its number as it is asked, a card opened anew
 * fences the last card's, and a change of it drawn from a write's answer (a comment posted, edited, deleted, a reaction) is
 * drawn as the newest, so a read asked before it, which may not hold it, is never drawn over it.
 */
const history = readOrder();
const drawnChange = () => history.drawNewest(history.next());
let readingOlder = false, loadedOlder = false;
// The older pages' reads, one at a time, in the same order: a card opened anew fences the last card's.
const olderReads = readOrder();
let editingComment = null, deletingComment = null, reactingTo = null, scrollToComment = false;
let composerEditor = null, editEditor = null;
export const historyBox = el('section', { class: 'card-history', 'aria-labelledby': 'card-activity' });
const commentAddress = id => `c/${held.opened}#comment-${id}`;
const linkedComment = () => /^#comment-([0-9a-f-]{36})$/i.exec(location.hash)?.[1].toLowerCase() ?? null;
// An archived card (#1379) takes no comment: it is changed by nothing but being sent back or deleted.
const mayComment = () => Boolean(held.board?.you?.mayComment) && Boolean(held.opened && cardOf(held.opened));
const nameOf = person => person?.name ?? t('someone');
/**
 * The Agents picked for the person (#1384), which the @ list offers: read once, when a comment box is first opened
 * (#3492), so a board's open sends nothing it does not draw; none for a visitor. A read that failed is asked again by the
 * next box opened.
 */
let agentsOffered = [], agentsAsked = false;
function offerAgents() {
  if (visiting || agentsAsked) return;
  agentsAsked = true;
  api('GET', 'me/agents').then(read => { agentsOffered = Array.isArray(read) ? read : []; }, () => { agentsAsked = false; });
}
/** The page of gtmworks that opens a mention's Run (#1384), outside the Add-on's frame. */
const runAddress = mention => new URL(`../runs/${mention}`, document.baseURI).href;
/** How long to wait before reading again the history of a card whose Agent is still at work. */
const runPoll = 3000;
let runTimer = null;

/** Whether a comment is written and not sent (#2670): in the box, or a comment being edited, shown or not (a hidden pane keeps it). */
export const commentDrafted = () => [composerEditor, editEditor].some(editor => Boolean(editor?.area.value.trim()));
/** The history of a card just opened (or none, the card closed): read, with a box to comment in when the person may. */
export function startHistory(id) {
  // A card opened anew is timed to its description drawn (#3419).
  if (id) cardOpening();
  history.anew(); olderReads.anew();
  cardHistory = null; historyFailed = false; editingComment = null; deletingComment = null; reactingTo = null; editEditor = null; readingOlder = false; loadedOlder = false; composing = false;
  // The box is the card's: what is typed in it is posted on it, whichever card is open when it is sent.
  composerEditor = id && mayComment() ? commentEditor({ label: t('writeComment'), save: (text, draft) => postComment(id, text, draft) }) : null;
  scrollToComment = Boolean(linkedComment());
  // The card just opened shows that its history is on its way, and its own box, never the last card's.
  if (id) { drawHistory(); readHistory(); } else historyBox.replaceChildren();
}
/** Whether a comment comes after another in the card's history, newest first with the id as its tie-break (#1718). */
const olderThan = (one, other) => one.madeAt < other.madeAt || (one.madeAt === other.madeAt && one.id < other.id);
/**
 * A page read anew with the older comments already loaded kept below it, when the page still meets them: the cursor of
 * the last page loaded rather than the first page's (#1718). Null when none is kept, so the history starts again from the
 * page: a page shifted past the loaded ones by more comments than it holds would leave a gap.
 * @param {{card:string,comments:Array<any>,cursor:string|null}} read
 */
function keepOlder(read) {
  const held = cardHistory?.card === read.card ? cardHistory : null, oldest = read.comments.at(-1);
  if (!held || !oldest || !held.comments.some(one => one.id === oldest.id)) return null;
  const older = held.comments.filter(one => !read.comments.some(fresh => fresh.id === one.id) && olderThan(one, oldest));
  return older.length ? { ...read, comments: [...read.comments, ...older], cursor: held.cursor } : null;
}
export function readHistory() {
  const id = held.opened;
  if (!id || visiting) { drawHistory(); return; }
  const mine = history.next();
  const done = hold('card');
  api('GET', `cards/${id}/history`).then(read => {
    if (held.opened !== id || history.older(mine)) return;
    if (loadedOlder) {
      const kept = keepOlder(read);
      loadedOlder = kept !== null;
      if (kept) read = kept;
    }
    // A read that brings nothing new draws nothing: drawing the same history again under a press would lose it.
    history.draw(mine);
    if (!historyFailed && JSON.stringify(read) === JSON.stringify(cardHistory)) return;
    cardHistory = read; historyFailed = false;
    drawHistory();
  }, () => { if (history.older(mine)) return; historyFailed = true; drawHistory(); }).finally(() => {
    done();
    // An Agent at work on the card is followed until its Run ends: what it writes, or that it failed, shows without a reload.
    // A read another card's or a later read took over leaves that one's timer as it is.
    if (history.older(mine) || held.opened !== id) return;
    clearTimeout(runTimer);
    if (held.opened === id && cardHistory?.runs?.some(run => run.state === 'waiting' || run.state === 'working')) runTimer = setTimeout(() => { if (held.opened === id) readHistory(); }, runPoll);
  });
}
/**
 * The comments older than the page held, read with the cursor it gave, and put below it (#1718). With `untilLinked`, the
 * pages are read until the comment the card's address names is in, or none is left to say it is gone.
 */
async function readOlder(untilLinked = false) {
  const id = held.opened, from = cardHistory?.cursor;
  if (!id || !from || readingOlder) return;
  const page = cardHistory, mine = olderReads.next();
  readingOlder = true;
  let failed = false;
  // The card is busy until the page is read and drawn (#2890).
  const done = hold('card');
  try {
    try {
      const read = await api('GET', `cards/${id}/history?before=${encodeURIComponent(from)}`);
      // The card closed or another read took over meanwhile: the page read is not this card's any more, and is dropped.
      if (held.opened === id && cardHistory === page && cardHistory?.cursor === from) {
        cardHistory.comments = [...cardHistory.comments, ...read.comments.filter(one => !cardHistory.comments.some(seen => seen.id === one.id))];
        cardHistory.cursor = read.cursor;
        if (read.comments.length) loadedOlder = true;
      }
    } catch { failed = true; }
    finally { if (!olderReads.older(mine)) readingOlder = false; }
    // A card left, or a request that replaced this one, draws nothing: the card open now owns the box.
    if (!olderReads.draw(mine) || held.opened !== id) return;
    if (failed) { say(t('loadFailed')); drawHistory(); return; }
    drawHistory();
  } finally { done(); }
  if (untilLinked && cardHistory && linkedComment() && !cardHistory.comments.some(one => one.id === linkedComment())) {
    if (cardHistory.cursor) readOlder(true); else say(t('linkedCommentGone'));
  }
}

/** What an entry of the card's activity says, after its author's name. */
function describe(entry) {
  const before = entry.before ?? {}, after = entry.after ?? {};
  const listName = id => { const list = held.board.lists.find(one => one.id === id) ?? held.board.archivedLists.find(one => one.id === id); return list ? list.name : t('aList'); };
  const labelOf = said => said.name || colourWords(said.colour);
  switch (entry.kind) {
    case 'card.created': return t(after.copiedFrom ? 'historyCopied' : after.emailed ? 'historyEmailed' : 'historyCreated', listName(after.list));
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
    // A value of a Custom Field (#1386), as it was set.
    case 'card.field_set': case 'card.field_changed': case 'card.field_cleared': {
      const name = after.name ?? before.name ?? '…';
      if ((after.kind ?? before.kind) === 'checkbox') return t(entry.kind === 'card.field_cleared' ? 'historyFieldUnchecked' : 'historyFieldChecked', name);
      if (entry.kind === 'card.field_cleared') return t('historyFieldCleared', name);
      return t(entry.kind === 'card.field_set' ? 'historyFieldSet' : 'historyFieldChanged', name, valueWords({ kind: after.kind }, after.value, { option: after.option }));
    }
    default: return t('historyChanged');
  }
}

/** The card's history drawn in its box, which stays the same element while the card is drawn again. */
function drawHistory() {
  if (!held.opened) return;
  // A visitor to a public board reads its cards, not their comments (#1644).
  if (visiting) { historyBox.replaceChildren(); return; }
  const focusedIn = historyBox.contains(document.activeElement) ? document.activeElement : null;
  const focusKey = focusedIn?.dataset.focus ?? null;
  const keptAt = focusedIn && typeof focusedIn.selectionStart === 'number' ? [focusedIn.selectionStart, focusedIn.selectionEnd, focusedIn.selectionDirection] : null;
  const head = el('div', { class: 'history-head card-side-head' }, icon('comment', 20), el('h3', { id: 'card-activity', text: t('commentsActivity') }),
    el('button', { type: 'button', class: 'details card-back-button', 'data-focus': 'details', 'aria-pressed': String(details), text: t(details ? 'hideDetails' : 'showDetails'),
      onclick: () => { details = !details; drawHistory(); } }));
  const items = el('ol', { class: 'history-items', 'aria-label': t('activity') });
  // A read that failed is tried again from here, as the socket may stay open and bring nothing for this card.
  if (historyFailed) items.append(el('li', { class: 'empty' }, el('span', { text: t('historyFailed') }), ' ',
    el('button', { type: 'button', class: 'link', 'data-focus': 'history-again', text: t('tryAgain'), onclick: () => readHistory() })));
  else if (!cardHistory && !visiting) items.append(el('li', { class: 'empty', text: '…' }));
  else if (cardHistory) {
    // A Run shows while its Agent works, and once it ended without a comment; a comment it wrote shows as that comment.
    const runs = (cardHistory.runs ?? []).filter(run => !run.answered && run.state !== 'refused');
    const shown = [...cardHistory.comments.map(comment => ({ at: comment.madeAt, comment })), ...runs.map(run => ({ at: run.askedAt, run })),
      ...(details ? cardHistory.activity.map(entry => ({ at: entry.at, entry })) : [])]
      .sort((one, other) => other.at.localeCompare(one.at));
    for (const one of shown) items.append(one.comment ? drawComment(one.comment) : one.run ? drawRun(one.run) : drawEntry(one.entry));
    if (!shown.length) items.append(el('li', { class: 'empty', text: t(details ? 'noCardActivity' : 'noComments') }));
  }
  // The comments older than the page held, offered a page at a time (#1718).
  // The composer is a "Write a comment…" button until it is pressed (#2355), as Trello draws it.
  const composer = !composerEditor ? (visiting ? null : el('p', { class: 'note', text: editRefusal('comment') }))
    : composing ? composerEditor.element
      : el('button', { type: 'button', class: 'comment-write', 'data-focus': 'compose', text: t('writeComment'),
        onclick: () => { composing = true; drawHistory(); historyBox.querySelector('.comment-input')?.focus(); } });
  historyBox.replaceChildren(head, composer, items);
  if (cardHistory?.cursor) historyBox.append(el('button', { type: 'button', id: 'history-more', 'data-focus': 'history-more', disabled: readingOlder,
    text: t('loadOlderComments'), onclick: () => readOlder() }));
  // Focus stays where it was: in the same box being typed in, or on the control drawn in the place of the one pressed.
  if (focusedIn?.isConnected) { focusedIn.focus(); if (keptAt) focusedIn.setSelectionRange(...keptAt); }
  else if (focusedIn) (focusKey && historyBox.querySelector(`[data-focus="${focusKey}"]`) || historyBox.querySelector('.details'))?.focus();
  // A comment's address opens the card at that comment, reading the older pages until it is in (#1718).
  const linked = linkedComment();
  if (cardHistory && linked && scrollToComment) {
    const item = historyBox.querySelector(`[data-comment="${linked}"]`);
    if (item) { scrollToComment = false; item.scrollIntoView({ block: 'center' }); }
    else if (cardHistory.cursor) readOlder(true);
    else { scrollToComment = false; say(t('linkedCommentGone')); }
  }
}

function face(person) { return withPhoto(el('span', { class: 'face', 'aria-hidden': 'true', title: nameOf(person) }, initials(nameOf(person))), person); }
/** Who wrote an entry or a comment: an Agent (#1384) for the person who mentioned it, or the person. */
const authorOf = one => one.agent !== undefined && one.agent !== null ? one.agent.name ?? t('anAgent') : nameOf(one.person);
function drawEntry(entry) {
  return el('li', { class: 'history-item entry' }, entry.agent ? agentFace(entry.agent) : face(entry.person),
    el('p', {}, el('bdi', { class: 'who', text: authorOf(entry) }), ' ', describe(entry), ' ', el('time', { class: 'muted', datetime: entry.at, text: when(entry.at) })));
}
/** A mention's Run (#1384): the Agent at work on it, or a plain line when it ended without a comment; it opens the Run. */
function drawRun(run) {
  const words = { waiting: 'agentWorking', working: 'agentWorking', completed: 'agentNoComment', failed: 'agentFailed' }[run.state] ?? 'agentFailed';
  const open = run.state === 'waiting' ? null : el('a', { class: 'link', href: runAddress(run.id), target: '_top', text: t('openRun') });
  return el('li', { class: `history-item run ${run.state === 'waiting' || run.state === 'working' ? 'working' : 'ended'}`, 'data-run': run.id, 'aria-live': 'polite' }, agentFace(run.agent),
    el('p', {}, el('bdi', { class: 'who', text: run.agent?.name ?? t('anAgent') }), ' ', el('span', { class: 'state', text: t(words) }), ' ', open));
}
/** One comment: its author and time (its address), its text, its reactions, and what the person may do with it. */
function drawComment(comment) {
  // An Agent's comment (#1384) is the Agent's: nobody edits or deletes it, and it opens the Run it was written in.
  const mine = comment.person.id === myself && !comment.agent;
  const id = comment.id;
  const meta = el('p', { class: 'meta' }, el('bdi', { class: 'who', text: authorOf(comment) }), ' ',
    // A member Agent's own comment (#3421) is for nobody.
    comment.agent && comment.person?.id !== comment.agent.id ? el('span', { class: 'muted', text: `${t('agentFor', nameOf(comment.person))} ` }) : null,
    comment.copiedFrom ? el('span', { class: 'muted', text: `${t('copiedCommentBy', nameOf(comment.copiedFrom))} ` }) : null,
    comment.pending ? el('time', { class: 'time', datetime: comment.madeAt, text: when(comment.madeAt) })
      : el('a', { class: 'time', href: commentAddress(id), 'data-focus': `time-${id}`, title: t('commentLink') }, el('time', { datetime: comment.madeAt, text: when(comment.madeAt) })),
    comment.editedAt ? el('span', { class: 'muted', text: ` (${t('edited')})` }) : null);
  const parts = [meta];
  if (editingComment === id && editEditor) parts.push(editEditor.element);
  else parts.push(el('div', { class: 'comment-text markdown', dir: 'auto' }, drawMarkdown(comment.body, comment.mentions, comment.agents)));
  if (comment.files?.length) parts.push(el('ul', { class: 'comment-files', 'aria-label': t('commentFiles') }, comment.files.map(file =>
    el('li', {}, el('a', { href: fileAddress(file.file, true), target: '_blank', rel: 'noopener noreferrer', download: file.name }, el('bdi', { text: file.name }))))));
  // Its reactions: each emoji with how many, pressed when the person's own; and the picker of the set.
  const reactions = el('div', { class: 'reactions' }, comment.reactions.map(reaction => {
    const own = reaction.people.some(person => person.id === myself);
    const who = reaction.people.map(nameOf).join(', ');
    return el('button', { type: 'button', class: 'reaction', 'data-focus': `reaction-${id}-${reaction.emoji}`, 'aria-pressed': String(own), disabled: !mayComment(), title: who,
      'aria-label': t('reactionLabel', reaction.emoji, String(reaction.people.length), who), onclick: () => react(comment, reaction.emoji, !own) }, `${reaction.emoji} ${reaction.people.length}`);
  }), mayComment() ? el('button', { type: 'button', class: 'reaction add', 'data-focus': `react-${id}`, 'aria-expanded': String(reactingTo === id), 'aria-label': t('addReaction'), title: t('addReaction'), text: '☺+',
    onclick: () => { reactingTo = reactingTo === id ? null : id; drawHistory(); historyBox.querySelector(reactingTo ? `[data-comment="${id}"] .picker button` : `[data-focus="react-${id}"]`)?.focus(); } }) : null);
  // A comment on its way has no reactions yet: it is not saved (#3419).
  if (!comment.pending) parts.push(reactions);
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
  } else if (editingComment !== id && !comment.pending) {
    const action = (text, focus, onclick, extra = {}) => el('button', { type: 'button', class: 'link', 'data-focus': focus, text, onclick, ...extra });
    parts.push(el('div', { class: 'comment-actions' },
      mayComment() && action(t('reply'), `reply-${id}`, () => reply(comment)),
      action(t('copyCommentLink'), `copy-${id}`, () => copyCommentLink(id)),
      comment.mention ? el('a', { class: 'link', href: runAddress(comment.mention), target: '_top', 'data-focus': `run-${id}`, text: t('openRun') }) : null,
      mine && mayComment() && action(t('edit'), `edit-${id}`, () => editComment(comment)),
      mine && mayComment() && action(t('delete'), `delete-${id}`, () => { deletingComment = id; drawHistory(); historyBox.querySelector(`[data-focus="confirm-${id}"]`)?.focus(); })));
  }
  return el('li', { class: `history-item comment${linkedComment() === id ? ' linked' : ''}`, id: `comment-${id}`, 'data-comment': id, 'aria-busy': comment.pending ? 'true' : null },
    comment.agent ? agentFace(comment.agent) : face(comment.person), el('div', { class: 'comment-body' }, parts));
}

/** A comment's Markdown as elements: never HTML of the person's. A mention is the person's name as it is now. */
/**
 * A box to write a comment in: Markdown with a formatting bar, and @ offering the board's members and the Agents picked
 * for the person (#1384). A mention is shown as @ and the name while typed, and kept as the person's or Agent's id when saved. Ctrl+Enter (⌘+Enter) saves; Escape leaves
 * an edit, or closes the list of people.
 */
function commentEditor({ body = '', label, save, saved, cancel }) {
  offerAgents();
  const mentioned = mentionsBox(key => key.startsWith('agent:') ? agentsOffered.find(one => `agent:${one.id}` === key)?.name ?? t('anAgent')
    : /^(card|board):/.test(key) ? linkName(key) : personOf(key).name);
  const handle = mentioned.handle;
  const typed = mentioned.written(body);
  const listId = `mentions-${Math.random().toString(36).slice(2)}`;
  const area = el('textarea', { class: 'comment-input', dir: 'auto', rows: cancel ? '3' : '2', maxlength: '16384', 'aria-label': label, placeholder: t('writeComment'),
    'aria-autocomplete': 'list', 'aria-controls': listId, 'aria-expanded': 'false' });
  area.value = typed;
  const people = el('ul', { class: 'mention-list', id: listId, role: 'listbox', 'aria-label': t('mentionSomeone'), hidden: true });
  let offered = [], active = 0, asked = null, links = { query: null, found: [] };
  /**
   * The @ being typed before the caret, and the board's members, the person's Agents and, once the search has answered,
   * the Plan cards and boards they read (#2455) whose names hold what follows it.
   */
  const offer = () => {
    const before = area.value.slice(0, area.selectionStart);
    const at = /(?:^|\s)@([^@\n]{0,40})$/.exec(before);
    const query = at?.[1].toLocaleLowerCase() ?? null;
    const named = one => one.name !== '?' && one.name.toLocaleLowerCase().includes(query.trim());
    if (query !== null && query.trim() && links.query !== query.trim()) {
      links = { query: query.trim(), found: [] };
      const asking = links;
      linksFound(query).then(found => { if (found && links === asking) { asking.found = found; if (document.activeElement === area) offer(); } });
    }
    offered = query === null ? [] : [...held.board.members.map(id => personOf(id)).filter(named).slice(0, 8),
      ...agentsOffered.filter(named).slice(0, 4).map(agent => ({ ...agent, agent: true })),
      ...links.query === query.trim() ? links.found.filter(named) : []];
    // A space after a name closes the list once nothing longer is named so: the person or Agent was picked or typed whole.
    if (query !== null && /\s$/.test(query) && !offered.some(person => person.name.toLocaleLowerCase().startsWith(query) || (person.name.toLocaleLowerCase().startsWith(query.trim()) && query.trim() && person.name.toLocaleLowerCase() !== query.trim()))) offered = [];
    // The list ends with one line that opens the board's Share (#2940), to bring in a Company Member who is not on the
    // board: an option like the others, so the keyboard reaches it. A visitor's board has no Share.
    else if (query !== null && !visiting) offered.push({ share: true, id: 'share', name: t('mentionNotOnBoard') });
    asked = query === null ? null : before.length - query.length - 1;
    active = Math.min(active, Math.max(offered.length - 1, 0));
    people.hidden = !offered.length;
    area.setAttribute('aria-expanded', String(offered.length > 0));
    people.replaceChildren(...offered.map((one, index) => el('li', { role: 'option', id: `${listId}-${index}`, 'aria-selected': String(index === active),
      [one.share ? 'data-share' : one.kind ? `data-${one.kind}` : one.agent ? 'data-agent' : 'data-person']: one.id, class: one.share ? 'mention-share' : null,
      onpointerdown: event => { event.preventDefault(); pick(one); } },
    one.share ? [icon('share'), el('span', { text: one.name })] : one.kind ? linkOption(one) : [one.agent ? agentFace(one) : el('span', { class: 'face', 'aria-hidden': 'true' }, initials(one.name)), el('bdi', { text: one.name }),
      one.agent ? el('span', { class: 'muted', text: ` ${t('agentLabel')}` }) : null])));
    if (offered.length) area.setAttribute('aria-activedescendant', `${listId}-${active}`); else area.removeAttribute('aria-activedescendant');
  };
  const pick = person => {
    // The last line opens the board's Share over the open card, leaving what is typed as it is; closed, Share gives the
    // focus back to the comment.
    if (person.share) { offered = []; people.hidden = true; area.setAttribute('aria-expanded', 'false'); area.removeAttribute('aria-activedescendant'); showShare(area); return; }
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
  /**
   * The new comment this box is sending (#3522): its words and the request key made with its first attempt, kept while an
   * attempt at it may have been saved, so Comment pressed again on the same words writes it at most once. Other words, the
   * box emptied, or the comment saved or refused, and the next one is another comment with a key of its own.
   */
  let draft = null;
  const submit = async () => {
    if (saving || !area.value.trim()) return;
    // What is typed (or a mention picked) while it is saved is kept: the box empties, or the edit closes, only
    // when it still holds what was sent.
    const sent = area.value, sentBody = stored();
    if (draft?.words !== sentBody) draft = { words: sentBody, key: crypto.randomUUID(), unsure: false };
    const sending = draft;
    saving = true; offerSave();
    // The box is let go whatever the save does (#3613): a fault drawing its answer never leaves it saving for ever.
    let done = false;
    try { done = await save(sentBody, sending); } finally { saving = false; offerSave(); }
    if (draft === sending && !sending.unsure) draft = null;
    if (done && area.value === sent && stored() === sentBody) {
      if (saved) saved();
      else { area.value = ''; mentioned.clear(); fit(); }
    }
    offerSave();
  };
  const fit = () => { if (!area.isConnected) return; area.style.height = 'auto'; area.style.height = `${Math.min(area.scrollHeight, 320)}px`; };
  area.addEventListener('input', () => { if (!area.value.trim()) draft = null; fit(); offer(); offerSave(); });
  area.addEventListener('click', offer);
  area.addEventListener('focus', fit);
  area.addEventListener('blur', () => { offered = []; people.hidden = true; area.setAttribute('aria-expanded', 'false'); });
  area.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); submit(); return; }
    if (offered.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); active = (active + (event.key === 'ArrowDown' ? 1 : offered.length - 1)) % offered.length; offer(); return; }
    if (offered.length && (event.key === 'Enter' || event.key === 'Tab') && !event.isComposing) { event.preventDefault(); pick(offered[active]); return; }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (offered.length) { offered = []; people.hidden = true; area.setAttribute('aria-expanded', 'false'); }
      else if (cancel) cancel();
      else if (!area.value.trim() && !body.trim()) { composing = false; drawHistory(); historyBox.querySelector('[data-focus="compose"]')?.focus(); }
      else area.blur();
      return;
    }
  });
  queueMicrotask(fit);
  const element = el('div', { class: 'comment-editor' }, tools, area, people,
    el('div', { class: 'row' }, saveButton, cancel ? el('button', { type: 'button', text: t('cancel'), onclick: () => cancel() }) : null, micFor(area, 'comment')));
  return { element, area,
    /** Opens with a mention of a person at its start, the caret after it. */
    mention(person) {
      const said = `@${handle(person)} `;
      if (!area.value.startsWith(said)) area.value = `${said}${area.value}`;
      area.focus(); area.setSelectionRange(area.value.length, area.value.length); fit();
    } };
}

/** A card front's count of comments, one more or one fewer, drawn again (#1378). */
function countComments(id, by) {
  const found = cardOf(id);
  if (!found) return;
  found.card.comments = Math.max(0, (found.card.comments ?? 0) + by);
  redrawFront(found.card);
}
let pendingComments = 0;
/** A comment as the store answers it, one the history can draw (#3613): an answer cut short holds less, and is not one. */
const drawable = made => typeof made?.id === 'string' && typeof made.madeAt === 'string' && typeof made.body === 'string'
  && Boolean(made.person || made.agent) && Array.isArray(made.reactions);
/** A write whose answer never came, or that the way to the Add-on refused while it was away: it may have been saved. */
const mayHaveSaved = error => Boolean(error?.lost) || error?.status === undefined || [502, 503, 504].includes(error.status);
/**
 * A new comment, drawn on the card's history at once (#3419, ADR 0064), under the person's name, before its request
 * goes: kept and put in its answer's place once saved; taken off again, and said failed, when the store refuses it. A
 * request whose answer was lost is sent again once, a second later, with the same key (#3522), before anything is said:
 * the store answers it with the comment the first wrote, so the person never has to guess whether it stuck.
 */
async function postComment(id, text, draft) {
  const timed = writeTimer('comment');
  const mine = personOf(myself);
  const pending = { id: `pending-comment-${++pendingComments}`, pending: true, card: id, body: text, madeAt: new Date().toISOString(), editedAt: null,
    person: { id: myself, name: mine.name }, agent: null, copiedFrom: null, mention: null, files: [], reactions: [],
    mentions: [...new Set([...text.matchAll(/\(mention:([0-9a-f-]{36})\)/gi)].map(found => found[1].toLowerCase()))].map(person => ({ id: person, name: personOf(person).name })),
    agents: [...new Set([...text.matchAll(/\(agent:([0-9a-f-]{36})\)/gi)].map(found => found[1].toLowerCase()))].map(agent => agentsOffered.find(one => one.id === agent)).filter(Boolean) };
  const shown = cardHistory?.card === id;
  if (shown) { cardHistory.comments.unshift(pending); drawHistory(); }
  countComments(id, 1);
  // The box's draft holds the request key (#3522), sent with every attempt at this comment, so the store writes it once
  // however many of them reach it.
  const request = draft.key;
  let failed = null, unsure = false;
  // A refusal is said as any write's is; an attempt that may have been saved is said below, once no retry is left.
  const send = () => write('POST', `cards/${id}/comments`, { body: text, request }, { answered: error => { failed = error; return mayHaveSaved(error); }, usable: drawable });
  let answer = await send();
  const retried = !answer && mayHaveSaved(failed);
  if (retried) {
    unsure = true;
    await new Promise(done => { setTimeout(done, later(1)); });
    failed = null;
    answer = await send();
  }
  timed(answer);
  // A retry refused (its card closed to comments meanwhile, say) leaves the first attempt's fate unknown: the key is kept
  // with the words until a comment is answered with it, so a later save of the same words never writes it twice.
  // An earlier press's doubt stays too: only an answer with the comment, or the box let go, ends it.
  draft.unsure = !answer && (draft.unsure || unsure || mayHaveSaved(failed));
  // The board read again after the lost attempt may have come in the second between the two, without this comment or
  // with it: the board is read again once the retry is answered, so the card's count of comments is the store's.
  if (retried) refresh();
  // An attempt answered with the comment an earlier one wrote says so (`entries` 0); the comment is drawn as it is.
  const made = answer && { ...answer };
  if (made) delete made.entries;
  const at = cardHistory?.card === id ? cardHistory.comments.indexOf(pending) : -1;
  if (!answer) {
    if (at >= 0) { cardHistory.comments.splice(at, 1); drawHistory(); }
    countComments(id, -1);
    // Its answer lost twice, it may have been saved: the card's history is read again to show whether it was, and the
    // words stay with their key, so Comment pressed again is answered with it rather than writing it twice.
    if (mayHaveSaved(failed)) { say(t('commentUnconfirmed')); if (cardHistory?.card === id) readHistory(); }
    return false;
  }
  // A read of the history begun before this write may not hold it: it is let go when it comes.
  drawnChange();
  if (at >= 0) {
    // A history read meanwhile that holds it already keeps that one.
    if (cardHistory.comments.some(one => one.id === made.id)) cardHistory.comments.splice(at, 1); else cardHistory.comments[at] = made;
    drawHistory();
  } else if (cardHistory?.card === id && !cardHistory.comments.some(one => one.id === made.id)) { cardHistory.comments.unshift(made); drawHistory(); }
  // A comment that mentions an Agent asked it to answer (#1384): its Run is read with the history, and followed from there.
  if (made.agents?.length) readHistory();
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
    // An edit that newly mentions an Agent asks it too (#1384).
    if (made.agents?.some(agent => !(comment.agents ?? []).some(one => one.id === agent.id))) readHistory();
    return true;
  } });
  editEditor = editor;
  drawHistory();
  editEditor.area.focus();
  editEditor.area.setSelectionRange(editEditor.area.value.length, editEditor.area.value.length);
}
async function deleteComment(comment) {
  deletingComment = null;
  // The card whose comment it was, as it is now: another may be open by the time the answer comes.
  const owner = cardHistory?.card;
  const gone = await write('DELETE', `comments/${comment.id}`);
  if (gone) drawnChange();
  if (gone && owner) countComments(owner, -1);
  if (gone && cardHistory?.card === owner) cardHistory.comments = cardHistory.comments.filter(one => one.id !== comment.id);
  drawHistory();
  historyBox.querySelector('.comment-input, .details')?.focus();
}
async function react(comment, emoji, on) {
  const made = await write('PUT', `comments/${comment.id}/reactions`, { emoji, on });
  if (made) replaceComment(made);
}
function replaceComment(made) {
  if (!cardHistory) return;
  drawnChange();
  cardHistory.comments = cardHistory.comments.map(one => one.id === made.id ? made : one);
  drawHistory();
}
/**
 * `@` on a card front or the open card (#3702, design-reference-layout r10 item 11): its comment box opens holding "@", with
 * the list of who can be mentioned open under it. One who may not comment is told what to do next instead (shared.js editRefusal).
 */
export function mentionFromKey() {
  if (!held.opened) return;
  if (!composerEditor) { say(editRefusal('comment')); return; }
  composing = true;
  drawHistory();
  const area = composerEditor.area;
  area.focus();
  area.value = area.value.trim() ? `${area.value.replace(/\s*$/, '')} @` : '@';
  area.setSelectionRange(area.value.length, area.value.length);
  area.dispatchEvent(new Event('input'));
}
/** Reply: the comment box opens mentioning the comment's author, when they are still on the board or an Agent offered. */
function reply(comment) {
  if (!composerEditor) return;
  composing = true;
  drawHistory();
  const agent = comment.agent && agentsOffered.find(one => one.id === comment.agent.id);
  if (comment.agent) { if (agent) composerEditor.mention({ ...agent, agent: true }); else composerEditor.area.focus(); }
  else if (held.board.members.includes(comment.person.id)) composerEditor.mention({ id: comment.person.id, name: personOf(comment.person.id).name });
  else composerEditor.area.focus();
}
/** A comment's address, as gtmworks shows it (the frame's, not the Add-on's own), copied. */
async function copyCommentLink(id) {
  const link = new URL(commentAddress(id), document.baseURI).href.replace('/plan/addon/', '/plan/');
  try { await navigator.clipboard.writeText(link); say(t('commentLinkCopied')); } catch { say(link); }
}
/** The open card watched, or no longer: the person's own. */
export function watchCard(card) {
  card.watching = !card.watching;
  draw();
  const watching = card.watching;
  write('PUT', () => `cards/${card.id}/watch`, { watching });
}

// ---------- dragging a list or a Plan card ----------

/** What this area sets going once every area of the page is read: its listeners and its first drawing. */
export function start() {
  addEventListener('hashchange', () => { scrollToComment = true; drawHistory(); dispatchEvent(new Event('planboard:address')); });
}
