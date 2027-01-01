import { colourWords, locale, t } from './shared.js';
import { unsentWhy } from './content-parts.js';

// An entry of a board's activity told as a sentence (#1381, #1395), in the person's words: the board's Activity panel
// (activity.js) and a person's My activity (me.js) read it. It reads nothing of a board's page, so a page without a board
// tells entries too; with it, the words of what an entry names: a role, a visibility, a background, a board setting and a
// label.
export const roleWord = one => t({ admin: 'roleAdmin', member: 'roleMember', observer: 'roleObserver' }[one]);
export const visibilityWord = one => t({ private: 'visibilityPrivate', company: 'visibilityCompany', public: 'visibilityPublic' }[one]);
export const labelText = label => label.name || colourWords(label.colour);
export const backgroundGradients = ['dawn', 'ocean', 'meadow', 'dusk'];
const capital = name => `${name[0].toUpperCase()}${name.slice(1)}`;
/** A colour's or a gradient's name, in the person's words. */
export const groundWords = name => t(backgroundGradients.includes(name) ? `gradient${capital(name)}` : `colour${capital(name)}`);
export const settingWords = {
  commenting: ['settingCommenting', { disabled: 'commentingDisabled', members: 'commentingMembers', observers: 'commentingObservers', company: 'commentingCompany', public: 'commentingPublic' }],
  addingMembers: ['settingAddingMembers', { admins: 'addingAdmins', members: 'addingMembers' }],
  companyEditing: ['settingCompanyEditing'],
  showComplete: ['settingShowComplete'],
  covers: ['settingCovers'],
  cardCounts: ['settingCardCounts'],
  cardAging: ['settingCardAging', { off: 'agingOff', fade: 'agingFade', wear: 'agingWear' }],
  votingFrom: ['powerUpsVotesFrom', { members: 'powerUpsVotesMembers', company: 'powerUpsVotesCompany' }],
  votesHidden: ['powerUpsHideVotes'],
};
/** A board feature's name and what it does (#1386), in the person's words, by its name. */
export const featureWords = {
  customFields: ['featureCustomFields', 'featureCustomFieldsSaid'], voting: ['featureVoting', 'featureVotingSaid'],
  cardAging: ['featureCardAging', 'featureCardAgingSaid'], calendarSync: ['featureCalendarSync', 'featureCalendarSyncSaid'], map: ['featureMap', 'featureMapSaid'],
  listLimits: ['featureListLimits', 'featureListLimitsSaid'],
};
/** The name of a feature. */
export const featureWord = feature => t(featureWords[feature]?.[0] ?? 'boardFeatures');
export const when = iso => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
export const day = iso => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
/**
 * A Custom Field's value as a person reads it (#1386): a text as written, a number in their language's digits, a date
 * (with its time, unless `short`), a dropdown's option by its name; a ticked checkbox says nothing more than its field's
 * name. `option` is the option an activity entry recorded, for one since renamed or deleted.
 */
export function valueWords(field, value, { short = false, option } = {}) {
  if (value === null || value === undefined) return '';
  switch (field.kind) {
    case 'number': {
      const number = Number(value), plain = new Intl.NumberFormat(locale, { maximumFractionDigits: 20 });
      // A value too small for twenty decimals, which would read as 0, is written in scientific notation.
      return number !== 0 && Math.abs(number) < 1e-20 ? new Intl.NumberFormat(locale, { notation: 'scientific', maximumFractionDigits: 20 }).format(number) : plain.format(number);
    }
    case 'date': return short ? day(value) : when(value);
    case 'dropdown': return option?.name ?? field.options?.find(one => one.id === value)?.name ?? '…';
    case 'checkbox': return '';
    default: return String(value);
  }
}
export const settingValue = (name, value) => typeof value === 'boolean' ? t(value ? 'settingOn' : 'settingOff') : t(settingWords[name]?.[1]?.[value] ?? 'settingOn');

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
  'board.content_reviewer': 'didContentReviewer', 'card.content_submitted': 'didContentSubmitted', 'card.content_withdrawn': 'didContentWithdrawn', 'card.content_answered': 'didContentAccepted', 'card.content_allowed': 'didContentAllowed',
  // Focus's (#5556): the schedule list, a submission on hold, and a channel of a piece.
  'board.schedule_list': 'didScheduleList', 'card.content_held': 'didContentHeld', 'card.content_released': 'didContentReleased', 'card.content_written': 'didContentWritten', 'card.content_unsent': 'didContentUnsent', 'card.piece_joined': 'didPieceJoined', 'card.piece_left': 'didPieceLeft',
  // Board features and Custom Fields (#1386).
  'board.feature': 'didFeatureOn', 'field.created': 'didFieldCreated', 'field.changed': 'didFieldRenamed', 'field.moved': 'didFieldMoved',
  'field.deleted': 'didFieldDeleted', 'card.field_set': 'didCardFieldSet', 'card.field_changed': 'didCardFieldChanged', 'card.field_cleared': 'didCardFieldCleared',
  // Automation rules (#1392).
  'member.manages_given': 'didManagesGiven', 'member.manages_taken': 'didManagesTaken',
  'rule.made': 'didRuleMade', 'rule.changed': 'didRuleChanged', 'rule.deleted': 'didRuleDeleted', 'rule.stopped': 'didRuleStopped',
  // A board brought in from another product's export (#1398).
  'board.imported': 'didBoardImported',
  // A card's location (#1389).
  'card.location_set': 'didLocationSet', 'card.location_removed': 'didLocationRemoved',
};
/** The kinds whose entry's name is a label's, not the Plan card's (#1372). */
const labelKinds = ['card.label_added', 'card.label_removed', 'label.created', 'label.changed', 'label.deleted'];
/** One activity entry as a sentence: {0} who, {1} the Plan card, {2} the list, {3} and {4} what changed. */
export function sentenceOf(entry) {
  const before = entry.before ?? {}, after = entry.after ?? {};
  // A list or card moved to another board is named by what its entry recorded.
  // A checklist's or an item's entry names the checklist or item (#1374), not the Plan card.
  const ofChecklist = /^(checklist|item)\./.test(entry.kind);
  // An attachment's, a cover's or a sticker's entry (#1375) names its Plan card by the card alone.
  const ofCardPart = /^card\.(attachment|cover|sticker|field|location)_/.test(entry.kind);
  // A board feature's entry (#1386) names the feature; a Custom Field's, the field.
  const ofBoardPart = /^(field|board\.feature)/.test(entry.kind);
  const named = labelKinds.includes(entry.kind) || ofChecklist || ofCardPart || ofBoardPart ? '…' : after.name ?? before.name ?? '…';
  const card = entry.cardName ?? named, list = entry.listName ?? (entry.card ? '…' : named), subject = entry.subjectName ?? '…';
  let key = sentenceKeys[entry.kind] ?? 'didSomething', detail = '', extra = '';
  if (entry.kind === 'board.created' && after.copiedFrom) key = 'didBoardCopied';
  if (entry.kind === 'board.created' && after.fromTemplate) key = 'didBoardFromTemplate';
  if (entry.kind === 'board.template' && after.template === false) key = 'didBoardUntemplated';
  if (entry.kind === 'card.created' && after.emailed) key = 'didCardEmailed';
  if (['list.renamed', 'card.renamed', 'board.renamed'].includes(entry.kind)) detail = before.name ?? '';
  else if (entry.kind === 'list.copied') detail = before.name ?? '';
  else if (entry.kind === 'board.visibility') detail = visibilityWord(after.visibility);
  else if (['member.added', 'member.removed', 'member.manages_given', 'member.manages_taken', 'join.declined', 'card.member_added', 'card.member_removed'].includes(entry.kind)) detail = subject;
  else if (labelKinds.includes(entry.kind)) { const was = entry.kind === 'card.label_added' || entry.kind === 'label.created' ? after : before; detail = was.colour ? labelText(was) : ''; if (entry.kind === 'label.changed') extra = after.colour ? labelText(after) : ''; }
  else if (ofChecklist) detail = after.name ?? before.name ?? '…';
  // An attachment's entry names it (#1375): as attached, or as it was called before a change.
  else if (entry.kind === 'card.attachment_added') detail = after.attachment?.name ?? '…';
  else if (entry.kind === 'card.attachment_renamed') { detail = before.name ?? '…'; extra = after.name ?? '…'; }
  else if (entry.kind === 'card.attachment_deleted') detail = before.name ?? '…';
  else if (entry.kind === 'card.completed' && after.complete === false) key = 'didCardReopened';
  else if (entry.kind === 'card.template' && after.template === false) key = 'didCardUntemplated';
  // With Hide votes on, another's vote names nobody (#3074): it is told as someone's.
  else if ((entry.kind === 'card.voted' || entry.kind === 'card.unvoted') && !entry.person) key = entry.kind === 'card.voted' ? 'didCardVotedHidden' : 'didCardUnvotedHidden';
  // A board's content reviewer named or removed, and an answer by what it is (#5555).
  else if (entry.kind === 'board.content_reviewer') { detail = subject; if (!after.person) key = 'didContentReviewerNone'; }
  else if (entry.kind === 'card.content_unsent') detail = unsentWhy(after);
  else if (entry.kind === 'card.content_answered') key = { changes: 'didContentChanges', rejected: 'didContentRejected' }[after.answer] ?? key;
  else if (entry.kind === 'board.schedule_list' && !after.list) key = 'didScheduleNone';
  else if (entry.kind === 'card.piece_joined') detail = after.ofName ?? '…';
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
  else if (entry.kind === 'board.imported') detail = after.from ?? '…';
  else if (entry.kind === 'card.location_set') detail = after.location?.name ?? '…';
  else if (entry.kind === 'card.location_removed') detail = before.location?.name ?? '…';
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
  // A rule (#1392): its name; turned on or off, or stopped because its maker left, or no longer manages the board (#5563).
  else if (/^rule\./.test(entry.kind)) {
    detail = after.name ?? before.name ?? '…';
    if (entry.kind === 'rule.changed' && !after.redone && after.name === before.name && after.enabled !== before.enabled) key = after.enabled ? 'didRuleOn' : 'didRuleOff';
    if (entry.kind === 'rule.stopped') extra = t({ leftBoard: 'ruleLeftBoard', agentNotManager: 'ruleNoLongerManages' }[after.why] ?? 'ruleLeftCompany');
  }
  else if (entry.kind === 'board.setting') { const [name, value] = Object.entries(after)[0] ?? []; detail = name ? t(settingWords[name]?.[0] ?? 'boardSettings') : ''; extra = name ? settingValue(name, value) : ''; }
  const person = entry.person?.name ?? '…';
  const said = t(key, person, card, list, detail, extra);
  // A change a rule made as its maker names the rule (#1392).
  return entry.rule ? t('byRuleSaid', said, entry.rule.name ?? '…') : said;
}
