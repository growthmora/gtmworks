// The activity kinds undo (Z) and repeat (R) act on (#1391), read by the store (store/undo.mjs), which writes them, and by
// the page, which offers to undo them once they are made. Each is a change of a Plan card (the reading: "your last action
// on a card"); removing an attachment, deleting a label from the board and removing a location are never undone, as
// recorded.
export const dateKinds = Object.freeze({ 'card.start_changed': 'start', 'card.due_changed': 'due', 'card.repeat_changed': 'repeat', 'card.reminder_changed': 'reminder' });
/** The kinds that are undone, each by writing its values before again. */
export const undoable = Object.freeze(['card.renamed', 'card.described', 'card.moved', 'card.archived', 'card.restored', 'card.completed', 'card.repeated',
  ...Object.keys(dateKinds), 'card.label_added', 'card.label_removed', 'card.member_added', 'card.member_removed', 'card.voted', 'card.unvoted',
  'card.watched', 'card.unwatched', 'card.template', 'card.cover_changed']);
/** The kinds that are done again to another Plan card: what a card is given or takes, not its own words. */
export const repeatable = Object.freeze(['card.moved', 'card.archived', 'card.completed', ...Object.keys(dateKinds), 'card.label_added', 'card.label_removed',
  'card.member_added', 'card.member_removed', 'card.voted', 'card.unvoted', 'card.watched', 'card.unwatched', 'card.template', 'card.cover_changed']);
