-- Automation (#1392, spec #1365 stories 29, 66, 78 and 81): a board's rules, each made by one of its Admins, run by the
-- Add-on on its own clock as the person who made it. Every row carries its Company and the forced policy of
-- 0002_lists_cards_activity.sql; a person is named by their id in gtmworks (plan_board.people), an Agent by its id
-- (plan_board.agents).

-- A board's rules, in the order they were made: one trigger and the actions it sets going, each kept as JSON the store
-- checks (store/automation.mjs, `triggerOf` and `actionsOf`). `maker` is the person it runs as; a rule whose maker left
-- the board or the Company is stopped (`stopped`, why: 'leftBoard' or 'leftCompany') until an Admin turns it on again,
-- becoming its maker. `list` is the list its trigger names, if any, so a list's menu finds its own rules. `seen` is the
-- last activity entry of its board a card rule has read: it starts at the newest when the rule is made, so it acts on
-- what happens from then on. `next_at` is when a calendar rule runs next.
create table plan_board.rules (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 board_id uuid not null,
 name text not null check (name=btrim(name) and char_length(name) between 1 and 100),
 trigger jsonb not null check (jsonb_typeof(trigger)='object'),
 actions jsonb not null check (jsonb_typeof(actions)='array' and jsonb_array_length(actions) between 1 and 10),
 list_id uuid,
 maker uuid not null,
 enabled boolean not null default true,
 stopped text check (stopped in ('leftBoard','leftCompany')),
 seen bigint not null default 0,
 next_at timestamptz,
 made_at timestamptz not null default now(),
 changed_at timestamptz not null default now(),
 unique (id,board_id),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index rules_board on plan_board.rules(board_id,made_at);
create index rules_due on plan_board.rules(next_at) where enabled and stopped is null and next_at is not null;

-- Each time a rule ran (spec #1365 story 81, the automation log): on which card (none for a calendar rule's sort), how
-- it went (`done`, `failed` with why, or `stopped` when its maker left), and the actions it took. No quota counts them.
create table plan_board.rule_runs (
 id bigint generated always as identity primary key,
 company_id uuid not null,
 board_id uuid not null,
 rule_id uuid not null,
 card_id uuid,
 -- The card's name when the rule ran on it: the log says it after the card moved to a board the reader may not see.
 card_name text check (char_length(card_name)<=16384),
 at timestamptz not null default now(),
 outcome text not null check (outcome in ('done','failed','stopped')),
 why text check (char_length(why) between 1 and 64),
 did jsonb not null default '[]' check (jsonb_typeof(did)='array'),
 foreign key (rule_id,board_id) references plan_board.rules(id,board_id) on delete cascade,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index rule_runs_rule on plan_board.rule_runs(rule_id,id desc);
create index rule_runs_board on plan_board.rule_runs(board_id,id desc);

-- A due date a rule "when a card is due" acted on: once for each card and due date, so a pass that sees it again, or a
-- due date put back, acts no more.
create table plan_board.rule_dues (
 company_id uuid not null,
 board_id uuid not null,
 rule_id uuid not null,
 card_id uuid not null,
 due_at timestamptz not null,
 at timestamptz not null default now(),
 primary key (rule_id,card_id,due_at),
 foreign key (rule_id,board_id) references plan_board.rules(id,board_id) on delete cascade,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);

-- A change a rule made names the rule beside the person it ran as; a rule's change starts no rule (no loops).
alter table plan_board.activity add column rule_id uuid;

do $$
declare t text;
begin
 foreach t in array array['rules','rule_runs','rule_dues'] loop
  execute format('alter table plan_board.%I enable row level security',t);
  execute format('alter table plan_board.%I force row level security',t);
  execute format($p$create policy own_company on plan_board.%I using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
   with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)$p$,t);
 end loop;
end $$;

-- Every change is an entry of the board's activity (contract.mjs activityKinds holds the same list): 0022_board_import's
-- kinds, and a rule made, changed, deleted and stopped.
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
 'board.imported','rule.made','rule.changed','rule.deleted','rule.stopped'));

-- Each table's reason, beside the tables it made (#1821).
comment on table plan_board.rules is 'A Plan board''s automation rules: the trigger and actions its Admin set, who made it and runs as, and whether it stopped because they left (#1392): people''s own organisation of their board.';
comment on table plan_board.rule_runs is 'Each time a Plan board''s rule ran, on which card and how it went (#1392): the automation log people read.';
comment on table plan_board.rule_dues is 'The due dates a Plan board''s "when a card is due" rule already acted on, once each (#1392).';
