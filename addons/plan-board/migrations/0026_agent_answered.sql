-- #1846 (ADR 0045 item 4): an Agent's comment on a Plan card answers the Member who mentioned it, and that Member is told
-- so (`agentAnswered`), as a reply tells the person replied to. The note names the Agent through its activity entry's
-- `agent_id` (0021_agent_comments.sql); who is told, and of what, is store/notifications.mjs.
alter table plan_board.notifications drop constraint notifications_kind_check;
alter table plan_board.notifications add constraint notifications_kind_check check (kind in ('mentioned','addedToCard','removedFromCard','itemAssigned','commented','cardAdded','cardMoved',
 'cardArchived','cardRestored','cardCompleted','dueChanged','attachmentAdded','addedToBoard','boardRole','dueSoon','itemDueSoon',
 'reacted','cardRenamed','cardDescribed','dueRemoved','memberAddedToCard','memberRemovedFromCard','itemChecked','itemUnchecked',
 'itemDueChanged','listAdded','listArchived','listRestored','removedFromBoard','joinAsked','memberJoined','boardClosed','boardReopened',
 'boardVisibility','agentAnswered'));
