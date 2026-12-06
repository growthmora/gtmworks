import { api, el, t } from './shared.js';
import { boardId } from './board.js';
import { labelText } from './card.js';
import { groundWords } from './board-background.js';
import { roleWord, visibilityWord } from './sharing.js';
import { drawBoardMenu, settingValue, settingWords } from './board-menu.js';
import { featureWord } from './features.js';
import { valueWords } from './custom-fields.js';
import { held } from './state.js';

// The board's Activity panel (#1381, #1376, #1701): its entries read in pages, each told as a sentence.
export async function readActivity(more = false) {
  const turn = ++held.activityTurn;
  const before = more && held.activity?.length ? held.activity[held.activity.length - 1].id : null;
  try {
    const read = await api('GET', `boards/${boardId}/activity?${held.activityTab === 'comments' ? 'only=comments&' : ''}${before ? `before=${before}` : ''}`);
    if (turn !== held.activityTurn) return;
    held.activity = more ? [...(held.activity ?? []), ...read] : read;
    held.activityMore = read.length === 50;
  } catch { if (turn === held.activityTurn) held.menuSaid = t('loadFailed'); }
  if (held.menuPanel === 'activity') drawBoardMenu();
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
  // A board's background (#1382).
  'board.background': 'didBoardBackground',
  // Board templates (#1383).
  'board.template': 'didBoardTemplate',
  // Board features and Custom Fields (#1386).
  'board.feature': 'didFeatureOn', 'field.created': 'didFieldCreated', 'field.changed': 'didFieldRenamed', 'field.moved': 'didFieldMoved',
  'field.deleted': 'didFieldDeleted', 'card.field_set': 'didCardFieldSet', 'card.field_changed': 'didCardFieldChanged', 'card.field_cleared': 'didCardFieldCleared',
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
  const ofCardPart = /^card\.(attachment|cover|sticker|field)_/.test(entry.kind);
  // A board feature's entry (#1386) names the feature; a Custom Field's, the field.
  const ofBoardPart = /^(field|board\.feature)/.test(entry.kind);
  const named = labelKinds.includes(entry.kind) || ofChecklist || ofCardPart || ofBoardPart ? '…' : after.name ?? before.name ?? '…';
  const card = entry.cardName ?? named, list = entry.listName ?? (entry.card ? '…' : named), subject = entry.subjectName ?? '…';
  let key = sentenceKeys[entry.kind] ?? 'didSomething', detail = '', extra = '';
  if (entry.kind === 'board.created' && after.copiedFrom) key = 'didBoardCopied';
  if (entry.kind === 'board.created' && after.fromTemplate) key = 'didBoardFromTemplate';
  if (entry.kind === 'board.template' && after.template === false) key = 'didBoardUntemplated';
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
  // A background (#1382): its colour, an uploaded image, a library photo by whom, or none.
  else if (entry.kind === 'board.background') {
    const ground = after.background;
    if (!ground) key = 'didBoardBackgroundRemoved';
    else if (ground.colour) detail = groundWords(ground.colour);
    else if (ground.photo) { key = 'didBoardBackgroundPhoto'; detail = ground.photo.by ?? '…'; }
    else key = 'didBoardBackgroundImage';
  }
  else if (entry.kind === 'board.feature') { key = after.on ? 'didFeatureOn' : 'didFeatureOff'; detail = featureWord(after.feature); }
  else if (entry.kind === 'field.changed') {
    detail = before.name ?? after.name ?? '…';
    if (after.name !== before.name && before.name && after.name) extra = after.name;
    else if ('onFront' in after) key = after.onFront ? 'didFieldOnFront' : 'didFieldOffFront';
    else key = 'didFieldOptions';
  }
  else if (/^field\./.test(entry.kind)) detail = after.name ?? before.name ?? '…';
  // A card's value of a Custom Field (#1386): the field, and the value as it was set; a checkbox ticked or not.
  else if (/^card\.field_/.test(entry.kind)) {
    detail = after.name ?? before.name ?? '…';
    if ((after.kind ?? before.kind) === 'checkbox') key = entry.kind === 'card.field_cleared' ? 'didCardFieldUnchecked' : 'didCardFieldChecked';
    else extra = valueWords({ kind: after.kind }, after.value, { option: after.option });
  }
  else if (entry.kind === 'board.setting') { const [name, value] = Object.entries(after)[0] ?? []; detail = name ? t(settingWords[name]?.[0] ?? 'boardSettings') : ''; extra = name ? settingValue(name, value) : ''; }
  const person = entry.person?.name ?? '…';
  return t(key, person, card, list, detail, extra);
}
export function drawActivity(body) {
  body.append(el('div', { class: 'tabs', role: 'tablist', 'aria-label': t('activityTitle') }, ['all', 'comments'].map(one => el('button', { type: 'button', role: 'tab', id: `activity-${one}`,
    'aria-selected': String(held.activityTab === one), 'aria-controls': 'activity-list', text: t(one === 'all' ? 'activityAll' : 'activityComments'),
    onclick: () => { if (held.activityTab === one) return; held.activityTab = one; held.activity = null; readActivity(); drawBoardMenu(); document.getElementById(`activity-${one}`)?.focus(); } }))));
  const time = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });
  const list = el('ol', { class: 'activity', id: 'activity-list', role: 'tabpanel', 'aria-labelledby': `activity-${held.activityTab}` });
  if (!held.activity) list.append(el('li', { class: 'empty', text: '…' }));
  else if (!held.activity.length) list.append(el('li', { class: 'empty', text: t(held.activityTab === 'comments' ? 'noComments' : 'noActivity') }));
  else for (const entry of held.activity) list.append(el('li', { 'data-kind': entry.kind }, el('p', { dir: 'auto', text: sentenceOf(entry) }), el('time', { datetime: entry.at, text: time.format(new Date(entry.at)) })));
  body.append(list);
  if (held.activityMore) body.append(el('button', { type: 'button', id: 'activity-more', text: t('loadMore'), onclick: () => readActivity(true) }));
}

// Archived items: archived Plan cards or lists, searched by name; each restored, a card deleted for good, or many at once.
