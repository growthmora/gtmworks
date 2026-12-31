-- #5840: the channels of a Plan card's Content section, which the team writes before a submission and after it
-- (store/content-channels.mjs).
-- staged: it adds a table, a trigger on each of two others and a new kind beside the ones the version before writes. That
-- version submits as it did, and the section follows it.
-- No card is moved and no submission or answer is changed: a card already submitted has its newest version as its section.

create table plan_board.content_channels (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 card_id uuid not null references plan_board.cards(id) on delete cascade,
 name text not null check (name=btrim(name) and char_length(name) between 1 and 60),
 platform text,
 text text not null default '' check (char_length(text)<=16384),
 -- The card's attachments it shows, by their ids in their order: a file in two versions is the one attachment.
 attachments uuid[] not null default '{}' check (cardinality(attachments)<=20),
 position integer not null,
 unique (card_id,name)
);
comment on table plan_board.content_channels is 'What a Plan board''s team writes for each marketing channel of a card, one row a channel, before it is submitted to the board''s reviewer and after (#5840): what people made together, about people (ADR 0033).';

-- The section of a card submitted before this: the channels of its newest version, without a file deleted from the card
-- since. Read as the tables' owner across every Company, with the policies' forcing put back at once (0021_aging_style_backfill.sql).
alter table plan_board.content_submissions no force row level security;
alter table plan_board.attachments no force row level security;
insert into plan_board.content_channels(company_id,card_id,name,platform,text,attachments,position)
select s.company_id,s.card_id,x.value->>'name',x.value->>'platform',x.value->>'text',
 array(select a.id from jsonb_array_elements_text(x.value->'attachments') with ordinality f join plan_board.attachments a on a.id=f.value::uuid and a.card_id=s.card_id order by f.ordinality),x.ordinality
 from plan_board.content_submissions s, jsonb_array_elements(s.channels) with ordinality x
 where not exists(select 1 from plan_board.content_submissions newer where newer.card_id=s.card_id and newer.version>s.version);
alter table plan_board.content_submissions force row level security;
alter table plan_board.attachments force row level security;

alter table plan_board.content_channels enable row level security;
alter table plan_board.content_channels force row level security;
create policy own_company on plan_board.content_channels using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);

-- Once submitted, the section says what the version says, whoever submitted it and by whatever version of the Add-on: a
-- channel of the same name keeps its row.
create function plan_board.content_section_submitted() returns trigger language plpgsql as $$
begin
 delete from plan_board.content_channels c where c.card_id=new.card_id and not exists(select 1 from jsonb_array_elements(new.channels) x where x->>'name'=c.name);
 insert into plan_board.content_channels(company_id,card_id,name,platform,text,attachments,position)
 select new.company_id,new.card_id,x.value->>'name',x.value->>'platform',x.value->>'text',
  array(select f.value::uuid from jsonb_array_elements_text(x.value->'attachments') with ordinality f order by f.ordinality),x.ordinality
  from jsonb_array_elements(new.channels) with ordinality x
 on conflict (card_id,name) do update set platform=excluded.platform,text=excluded.text,attachments=excluded.attachments,position=excluded.position;
 return null;
end $$;
create trigger content_section_submits after insert on plan_board.content_submissions for each row execute function plan_board.content_section_submitted();

-- A file deleted from the card, or moved to another, leaves the section by itself; a version goes on naming what it held.
create function plan_board.content_section_file_gone() returns trigger language plpgsql as $$
begin
 update plan_board.content_channels set attachments=array_remove(attachments,old.id) where card_id=old.card_id and old.id=any(attachments);
 return null;
end $$;
create trigger content_section_file_goes after delete on plan_board.attachments for each row execute function plan_board.content_section_file_gone();
create trigger content_section_file_moves after update of card_id on plan_board.attachments for each row
 when (old.card_id is distinct from new.card_id) execute function plan_board.content_section_file_gone();

-- The activity's kinds (contract.mjs activityKinds holds the same list): 0048_focus's, and the section's.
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
 'card.location_set','card.location_removed',
 'rule.made','rule.changed','rule.deleted','rule.stopped',
 'board.content_reviewer','card.content_submitted','card.content_withdrawn','card.content_answered','card.content_allowed',
 'member.manages_given','member.manages_taken',
 'board.schedule_list','card.content_held','card.content_released','card.piece_joined','card.piece_left',
 'card.content_written'));
