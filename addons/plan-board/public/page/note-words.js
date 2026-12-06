// What a notification says (#1377), in its person's words: the line of the Plan board's bell, and a desktop notification's
// title and text. Read by the page's bell (bell.js) and by the Add-on itself, which writes each desktop notification in
// the language its person allowed it in (../../push-out.mjs). `t` is the catalogue's words, filled in.

/** The sentence of each kind: {0} who did it, {1} the Plan card (the board, for a board's), {2} and {3} what else it says. */
export const noteSentences = Object.freeze({
  mentioned: 'noteMentioned', addedToCard: 'noteAddedToCard', removedFromCard: 'noteRemovedFromCard', itemAssigned: 'noteItemAssigned',
  commented: 'noteCommented', cardAdded: 'noteCardAdded', cardMoved: 'noteCardMoved', cardArchived: 'noteCardArchived',
  cardRestored: 'noteCardRestored', cardCompleted: 'noteCardCompleted', dueChanged: 'noteDueChanged', attachmentAdded: 'noteAttachmentAdded',
  addedToBoard: 'noteAddedToBoard', boardRole: 'noteBoardRole', dueSoon: 'noteDueSoon', itemDueSoon: 'noteItemDueSoon',
});
const roleWords = Object.freeze({ admin: 'roleAdmin', member: 'roleMember', observer: 'roleObserver' });

/**
 * A notification's sentence, and the address it opens under the Plan board (its card's, or its board's).
 * @param {{kind:string,board:{id:string,name:string},card:{id:string,name:string|null}|null,actor:{name:string|null}|null,about:Record<string,any>}} note
 * @param {(name:string,...values:string[])=>string} t
 */
export function noteSaid(note, t) {
  const about = note.about ?? {};
  const who = note.actor ? note.actor.name || t('noteSomeone') : '';
  const card = note.card ? note.card.name || '' : note.board.name;
  const more = {
    itemAssigned: [about.item ?? ''], cardAdded: [about.list ?? ''], cardMoved: [about.to ?? ''], attachmentAdded: [about.name ?? ''],
    addedToBoard: [t(roleWords[about.role] ?? 'roleMember')], boardRole: [t(roleWords[about.role] ?? 'roleMember')], itemDueSoon: [about.item ?? ''],
  }[note.kind] ?? [];
  return {
    text: t(noteSentences[note.kind] ?? 'noteSomething', who, card, ...more),
    path: note.card ? `c/${note.card.id}` : `b/${note.board.id}`,
  };
}

/** A comment's words as a notification quotes them: each person it mentions, `[@Name](mention:<id>)`, as `@Name`. */
export const noteQuote = text => text.replace(/\[@([^\]\n]+)\]\(mention:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\)/gi, '@$1');
