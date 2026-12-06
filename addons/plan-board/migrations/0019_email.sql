-- The Plan board's email (#1396, spec #1365 stories 90 and 98): how often each person is sent their notifications by
-- email and of which events, which of their notifications are still to be sent, and each person's own address for
-- emailing Plan cards into a board, with the list and the place there they land. All about people: who is told what, and
-- how, and what a person sends in (ADR 0045, vault decision 0121). Every row carries its Company and the same forced
-- policy as 0002_lists_cards_activity.sql; a person is named by their id in gtmworks (plan_board.people).

-- A person's email notifications: never, periodically (at most about once an hour, all that came since in one email) or
-- instantly (each by itself within moments), and the events they choose to be emailed of (store/notifications.mjs
-- emailEventKinds; any other kind is emailed whenever they are emailed at all). A person with no row is sent them
-- periodically, of every event.
create table plan_board.email_settings (
 company_id uuid not null references public.companies(id) on delete cascade,
 person_id uuid not null,
 frequency text not null default 'periodically' check (frequency in ('never','periodically','instantly')),
 events text[] not null default array['mentions','comments','dueDates','removedFromCard','attachments','cardsCreated','cardsMoved','cardsArchived']
  check (events <@ array['mentions','comments','dueDates','removedFromCard','attachments','cardsCreated','cardsMoved','cardsArchived']),
 changed_at timestamptz not null default now(),
 primary key (company_id,person_id)
);

-- A notification still to be sent by email: marked when it is made, while the install sends email and its person is sent
-- that event at all; cleared once it is sent, read, or no longer theirs to read (store/email.mjs).
alter table plan_board.notifications add column mail_pending boolean not null default false;
create index notifications_mail_pending on plan_board.notifications(company_id,person_id,id) where mail_pending;

-- A person's own address for emailing Plan cards into a board (Email-to-board): its secret part (`token`, the local part
-- of the address at the install's receiving domain), and the list and place (its top or its bottom) the cards land in;
-- the board's first open list when its list is gone. A new address replaces the token, and the old one is refused.
create table plan_board.board_emails (
 company_id uuid not null,
 board_id uuid not null,
 person_id uuid not null,
 token text not null unique check (token ~ '^[a-z2-7]{24}$'),
 list_id uuid references plan_board.lists(id) on delete set null,
 position text not null default 'bottom' check (position in ('top','bottom')),
 made_at timestamptz not null default now(),
 primary key (board_id,person_id),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);

do $$ declare t text; begin
 foreach t in array array['email_settings','board_emails'] loop
  execute format('alter table plan_board.%I enable row level security',t);
  execute format('alter table plan_board.%I force row level security',t);
  execute format($p$create policy own_company on plan_board.%I using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
   with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)$p$,t);
 end loop;
end $$;

comment on table plan_board.email_settings is 'How often a person is sent their Plan board notifications by email, never, periodically or instantly, and of which events (#1396): how a person asked to be told, about people (ADR 0045).';
comment on table plan_board.board_emails is 'A person''s own address for emailing Plan cards into a board, and the list and place they land in (#1396): what a person sends in and where, about people (ADR 0045).';
