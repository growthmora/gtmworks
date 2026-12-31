// What a notification says (#1377), in its person's words: the line of gtmworks's bell, and a desktop notification's
// title and text. Read by gtmworks's bell (app/plan-notes) and by the Add-on itself, which writes each desktop notification in
// the language its person allowed it in (../../push-out.mjs). `t` is the catalogue's words, filled in.

import { notePath } from './note-path.js';

/** The sentence of each kind: {0} who did it, {1} the Plan card (the board, for a board's), {2} and {3} what else it says. */
export const noteSentences = Object.freeze({
  mentioned: 'noteMentioned', addedToCard: 'noteAddedToCard', removedFromCard: 'noteRemovedFromCard', itemAssigned: 'noteItemAssigned',
  commented: 'noteCommented', cardAdded: 'noteCardAdded', cardMoved: 'noteCardMoved', cardArchived: 'noteCardArchived',
  cardRestored: 'noteCardRestored', cardCompleted: 'noteCardCompleted', dueChanged: 'noteDueChanged', attachmentAdded: 'noteAttachmentAdded',
  addedToBoard: 'noteAddedToBoard', boardRole: 'noteBoardRole', dueSoon: 'noteDueSoon', itemDueSoon: 'noteItemDueSoon',
  reacted: 'noteReacted', cardRenamed: 'noteCardRenamed', cardDescribed: 'noteCardDescribed', dueRemoved: 'noteDueRemoved',
  memberAddedToCard: 'noteMemberAddedToCard', memberRemovedFromCard: 'noteMemberRemovedFromCard', itemChecked: 'noteItemChecked',
  itemUnchecked: 'noteItemUnchecked', itemDueChanged: 'noteItemDueChanged', listAdded: 'noteListAdded', listArchived: 'noteListArchived',
  listRestored: 'noteListRestored', removedFromBoard: 'noteRemovedFromBoard', joinAsked: 'noteJoinAsked', memberJoined: 'noteMemberJoined',
  boardClosed: 'noteBoardClosed', boardReopened: 'noteBoardReopened', boardVisibility: 'noteBoardVisibility',
  agentAnswered: 'noteAgentAnswered', contentAnswered: 'noteContentAnswered', contentSubmitted: 'noteContentSubmitted',
});
/**
 * A name put into an English sentence: one in Arabic is kept apart in it (Unicode's own marks, which show as nothing), so a
 * sentence that starts with it is still read as English wherever it is shown. A phone's notification, a mail app and a
 * subject take their direction from the first letter: without the marks "Mona moved Report to Ready", its three names in Arabic, was laid out from
 * the right, and read "Ready to Report moved Mona". @param {string} name
 */
export const isolated = name => /[\u0590-\u08ff\ufb1d-\ufefc]/.test(name) ? `\u2068${name}\u2069` : name;

const roleWords = Object.freeze({ admin: 'roleAdmin', member: 'roleMember', observer: 'roleObserver' });
/** What each answer to a card's content is called (#5555). Every word this file asks for is in a catalogue gtmworks's Inbox and bell load (app/plan-notes.ts noteWords, #5810). */
export const answerWords = Object.freeze({ accepted: 'contentStateAccepted', changes: 'contentStateChanges', rejected: 'contentStateRejected' });
const visibilityWords = Object.freeze({ private: 'visibilityPrivate', company: 'visibilityCompany', public: 'visibilityPublic' });

/**
 * A notification's sentence, and the address it opens under the Plan board (its card's, or its board's).
 * @param {{kind:string,board:{id:string,name:string},card:{id:string,name:string|null}|null,actor:{name:string|null,agent?:boolean,for?:string|null}|null,about:Record<string,any>}} note
 * @param {(name:string,...values:string[])=>string} t
 */
export function noteSaid(note, t) {
  const about = note.about ?? {};
  // An Agent is named with the Member it acted for, as its comment shows it (#1846); to that Member, by its name alone.
  const actorName = note.actor ? isolated(note.actor.name || (note.actor.agent ? t('anAgent') : t('noteSomeone'))) : '';
  // A member Agent acting as itself (#3421) did it for nobody: its name alone.
  const who = note.actor?.agent && !note.actor.itself && note.kind !== 'agentAnswered' ? t('noteAgentFor', actorName, isolated(note.actor.for || t('noteSomeone'))) : actorName;
  // A mirror has no name of its own: it is said as one, whatever card it shows.
  const card = note.card ? note.card.name || t('mirrorOf') : note.board.name;
  const more = {
    itemAssigned: [about.item ?? ''], cardAdded: [about.list ?? ''], cardMoved: [about.to ?? ''], attachmentAdded: [about.name ?? ''],
    addedToBoard: [t(roleWords[about.role] ?? 'roleMember')], boardRole: [t(roleWords[about.role] ?? 'roleMember')], itemDueSoon: [about.item ?? ''],
    reacted: [about.emoji ?? ''], cardRenamed: [about.from ?? ''], memberAddedToCard: [about.member || t('noteSomeone')],
    memberRemovedFromCard: [about.member || t('noteSomeone')], itemChecked: [about.item ?? ''], itemUnchecked: [about.item ?? ''],
    itemDueChanged: [about.item ?? ''], listAdded: [about.list ?? ''], listArchived: [about.list ?? ''], listRestored: [about.list ?? ''],
    contentAnswered: [t(answerWords[about.answer] ?? 'contentStateAccepted')],
    boardVisibility: [t(visibilityWords[about.visibility] ?? 'visibilityCompany')],
  }[note.kind] ?? [];
  // Put on a board as a Member is said plainly; as its Admin or an Observer, with the role.
  const sentence = note.kind === 'addedToBoard' && about.role && about.role !== 'member' ? 'noteAddedToBoardAs' : noteSentences[note.kind] ?? 'noteSomething';
  // A rename says the name it was given then, not the card's name now.
  return {
    text: t(sentence, who, isolated(note.kind === 'cardRenamed' && about.into ? about.into : card), ...more.map(isolated)),
    path: notePath(note),
  };
}

/** A comment's words as a notification quotes them: each person it mentions, `[@Name](mention:<id>)`, as `@Name`. */
export const noteQuote = text => text.replace(/\[@([^\]\n]+)\]\(mention:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\)/gi, '@$1');
