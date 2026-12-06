-- The Plan board's notifications (#1377, spec #1365 story 89): what reaches a person about a change someone else made on a
-- board they read (a mention, being put on a Plan card, a comment on a card they follow, a card they follow moved, a due
-- date coming), shown in the Plan board's own bell, grouped by card, unread until they mark it read; and the browsers a
-- person allowed to show them as desktop notifications, by the browser's own push. Both are about people: who is told
-- what, and where they asked to be told (ADR 0045, vault decision 0121). Every row carries its Company and the same forced
-- policy as 0002_lists_cards_activity.sql; a person is named by their id in gtmworks (plan_board.people).

-- A notification: for one person, about one change of the board's activity (`activity_id`, who made it `actor_id`) or a
-- reminder of a due date (no activity, no actor). `about` holds what the bell says besides the card: the comment it is
-- about, the lists a card moved between, the due date, a checklist item's name, a person's name, a list's name, a board role or visibility. A card's notifications follow
-- it to another board, and go with it; a board's go with the board.
create table plan_board.notifications (
 id bigint generated always as identity primary key,
 company_id uuid not null,
 person_id uuid not null,
 board_id uuid not null,
 card_id uuid,
 activity_id bigint,
 actor_id uuid,
 kind text not null check (kind in ('mentioned','addedToCard','removedFromCard','itemAssigned','commented','cardAdded','cardMoved',
  'cardArchived','cardRestored','cardCompleted','dueChanged','attachmentAdded','addedToBoard','boardRole','dueSoon','itemDueSoon',
  'reacted','cardRenamed','cardDescribed','dueRemoved','memberAddedToCard','memberRemovedFromCard','itemChecked','itemUnchecked',
  'itemDueChanged','listAdded','listArchived','listRestored','removedFromBoard','joinAsked','memberJoined','boardClosed','boardReopened',
  'boardVisibility')),
 about jsonb not null default '{}'::jsonb,
 made_at timestamptz not null default now(),
 read_at timestamptz,
 -- One notification for each person about each change: the most telling kind of it (store/notifications.mjs).
 unique (activity_id,person_id),
 foreign key (card_id,board_id) references plan_board.cards(id,board_id) on update cascade on delete cascade,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index notifications_person on plan_board.notifications(company_id,person_id,id desc);
create index notifications_unread on plan_board.notifications(company_id,person_id) where read_at is null;

-- A browser a person allowed to show the Plan board's notifications on their desktop or phone (Web Push, RFC 8030): the
-- address its push service gave it and the keys its messages are encrypted to (RFC 8291). One browser is one person's: a
-- browser that subscribes again for another person is theirs from then on. The language its person had when they
-- allowed it, which its notifications are written in. When it was made, so erasing a Company's Plan board data takes
-- those made before the request (store/erase.mjs).
create table plan_board.push_subscriptions (
 company_id uuid not null references public.companies(id) on delete cascade,
 person_id uuid not null,
 endpoint text not null check (endpoint ~ '^https://' and char_length(endpoint)<=2048),
 p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
 auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,32}$'),
 language text not null check (language in ('en','ar')),
 made_at timestamptz not null default now(),
 primary key (company_id,endpoint)
);
create index push_subscriptions_person on plan_board.push_subscriptions(company_id,person_id);

do $$ declare t text; begin
 foreach t in array array['notifications','push_subscriptions'] loop
  execute format('alter table plan_board.%I enable row level security',t);
  execute format('alter table plan_board.%I force row level security',t);
  execute format($p$create policy own_company on plan_board.%I using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
   with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)$p$,t);
 end loop;
end $$;
