-- A Plan card's location and the board's Map view (#1389, spec #1365 stories 49 and 73). A location is a place a person
-- found in the install's place search or pressed on the map: its name, its address ('' when it has none) and its point,
-- all four or none. It is the Map board feature's (0020_custom_fields_features.sql): a card keeps its location while the
-- board has the Map off. About people: where a person says their work happens (ADR 0045).
alter table plan_board.cards add column location_name text check (location_name=btrim(location_name) and char_length(location_name) between 1 and 200);
alter table plan_board.cards add column location_address text check (char_length(location_address)<=500);
alter table plan_board.cards add column location_lat double precision check (location_lat between -90 and 90);
alter table plan_board.cards add column location_lng double precision check (location_lng between -180 and 180);
alter table plan_board.cards add constraint cards_location_whole check (
 (location_name is null)=(location_lat is null) and (location_lat is null)=(location_lng is null) and (location_lat is null)=(location_address is null));
-- The cards with a location on a board, which its Map view draws.
create index cards_located on plan_board.cards(board_id) where location_lat is not null;
-- The Map is a view a person may leave a board in (0021_views.sql).
alter table plan_board.board_views drop constraint board_views_view_check;
alter table plan_board.board_views add constraint board_views_view_check check (view in ('board','table','calendar','timeline','dashboard','map'));
-- A location set on a card and one taken off are each an entry of its activity.
alter table plan_board.activity drop constraint activity_kind_check;
alter table plan_board.activity add constraint activity_kind_check check (kind in ('board.created','list.created','list.renamed','list.moved',
 'list.archived','list.restored','card.created','card.moved','card.renamed','list.copied','list.sorted','list.colourChanged',
 'list.collapsed','list.expanded','list.pinned','list.unpinned','list.watched','list.unwatched','list.limitChanged',
 'card.archived','board.visibility','member.added','member.role','member.removed','member.left',
 'member.joined','link.made','link.deleted','join.asked','join.declined',
 'card.member_added','card.member_removed','card.label_added','card.label_removed','label.created','label.changed','label.deleted',
 'card.start_changed','card.due_changed','card.completed','card.repeat_changed','card.reminder_changed','card.repeated',
 'board.renamed','board.described','board.setting','board.closed','board.reopened','board.deleted','board.watched','board.unwatched',
 'checklist.added','checklist.renamed','checklist.moved','checklist.deleted',
 'item.added','item.renamed','item.checked','item.unchecked','item.moved','item.deleted','item.member_changed','item.due_changed','item.converted',
 'card.described','card.file_added',
 'card.restored','card.deleted','guest.invited',
 'card.attachment_added','card.attachment_renamed','card.attachment_deleted','card.cover_changed',
 'card.sticker_placed','card.sticker_moved','card.sticker_removed',
 'comment.added','comment.edited','comment.deleted','comment.reacted','comment.unreacted','card.watched','card.unwatched',
 'card.template','card.merged','card.voted','card.unvoted','board.background','board.template',
 'board.feature','field.created','field.changed','field.moved','field.deleted','card.field_set','card.field_changed','card.field_cleared',
 'board.imported',
 'card.location_set','card.location_removed'));
