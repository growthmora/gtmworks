-- A board's background (#1382, spec #1365 story 19): a colour or a gradient of gtmworks's palette, an image a Member
-- uploaded (a file in the install's storage under the Company, which gtmworks's gate keeps, contract.mjs), or a photo of
-- the install's photo library, kept as the gate vetted it with the install owner's key: its id, its image's addresses and
-- whom it is by, which the board shows as its attribution. A board has one of them at most; none is gtmworks's own ground.
alter table plan_board.boards
 add column background_colour text check (background_colour in ('green','amber','red','violet','blue','sky','teal','rose','indigo','slate',
  'dawn','ocean','meadow','dusk')),
 add column background_file uuid,
 add column background_type text check (background_type in ('image/png','image/jpeg','image/gif','image/webp')),
 add column background_photo jsonb check (background_photo is null or jsonb_typeof(background_photo)='object'),
 add constraint boards_one_background check (num_nonnulls(background_colour,background_file,background_photo)<=1),
 add constraint boards_background_typed check ((background_file is null)=(background_type is null));
create index if not exists boards_background_file on plan_board.boards(background_file) where background_file is not null;

-- A background changed is an entry of the board's activity (contract.mjs activityKinds holds the same list).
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
 'card.template','card.merged','card.voted','card.unvoted','board.background','board.template'));
