-- #5809: a card's content submitted for review tells the board's reviewer (`contentSubmitted`, store/notifications.mjs).
-- staged: it adds a kind beside the ones the version before writes.
-- The notifications' kinds (store/notifications.mjs noteKinds): 0046_content's, and the reviewer's of a submission.
alter table plan_board.notifications drop constraint notifications_kind_check;
alter table plan_board.notifications add constraint notifications_kind_check check (kind in ('mentioned','addedToCard','removedFromCard','itemAssigned','commented','cardAdded','cardMoved',
 'cardArchived','cardRestored','cardCompleted','dueChanged','attachmentAdded','addedToBoard','boardRole','dueSoon','itemDueSoon',
 'reacted','cardRenamed','cardDescribed','dueRemoved','memberAddedToCard','memberRemovedFromCard','itemChecked','itemUnchecked',
 'itemDueChanged','listAdded','listArchived','listRestored','removedFromBoard','joinAsked','memberJoined','boardClosed','boardReopened',
 'boardVisibility','agentAnswered','contentAnswered','contentSubmitted'));
