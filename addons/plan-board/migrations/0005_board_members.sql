-- Who is on a Plan board and who may see it (#1370, spec #1365 stories 14-16, "Board roles"): each board's members with
-- their role on it (Admin, Member, Observer), the board's visibility (private to its members, the whole Company, or
-- public by link, read only), its invite link with the role it gives, and the requests to join it. All about people:
-- who may see and change the board (ADR 0045, vault decision 0121). A person is named by their id in gtmworks
-- (plan_board.people): no name or account is kept here.
--
-- A Company Administrator is Admin of every board of the Company and a Company Viewer is at most an Observer: both come
-- from their Role in the Company, read on each request, so neither is written here (addons/plan-board/db.mjs, access).

-- Private, the Company (every Member of it reads the board), or public (anyone with its address reads it). A board made
-- before this reads as the Company's, as every board was read until now.
alter table plan_board.boards add column visibility text not null default 'company' check (visibility in ('private','company','public'));

create table plan_board.members (
 company_id uuid not null,
 board_id uuid not null,
 person_id uuid not null,
 role text not null check (role in ('admin','member','observer')),
 added_by uuid not null,
 added_at timestamptz not null default now(),
 primary key (board_id,person_id),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index members_person on plan_board.members(company_id,person_id);
-- Whoever made a board is its Admin, as a board made from now on has its maker for its first Admin. The boards'
-- policy shows no Company's rows to a transaction that names none, as this one, so it is lifted for this read alone.
alter table plan_board.boards no force row level security;
insert into plan_board.members(company_id,board_id,person_id,role,added_by,added_at)
 select company_id,id,made_by,'admin',made_by,made_at from plan_board.boards;
alter table plan_board.boards force row level security;

-- A board's invite link: one at a time, with the role it gives whoever joins by it (never Admin). Deleting it makes
-- the address it had lead nowhere; a new one has a new address.
create table plan_board.invite_links (
 board_id uuid primary key,
 company_id uuid not null,
 token text not null unique check (token ~ '^[A-Za-z0-9_-]{32,}$'),
 role text not null check (role in ('member','observer')),
 made_by uuid not null,
 made_at timestamptz not null default now(),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);

-- A Member of the Company asking to be on a board, until a board Admin answers.
create table plan_board.join_requests (
 company_id uuid not null,
 board_id uuid not null,
 person_id uuid not null,
 asked_at timestamptz not null default now(),
 primary key (board_id,person_id),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);

-- Each change to who is on a board, its visibility, its link and the requests to join it is in the activity too.
alter table plan_board.activity drop constraint activity_kind_check;
alter table plan_board.activity add constraint activity_kind_check check (kind in ('board.created','list.created','list.renamed','list.moved',
 'list.archived','list.restored','card.created','card.moved','card.renamed','list.copied','list.sorted','list.colourChanged',
 'list.collapsed','list.expanded','list.pinned','list.unpinned','list.watched','list.unwatched','list.limitChanged',
 'card.archived','board.visibility','member.added','member.role','member.removed','member.left',
 'member.joined','link.made','link.deleted','join.asked','join.declined'));

do $$ declare t text; begin
 foreach t in array array['members','invite_links','join_requests'] loop
  execute format('alter table plan_board.%I enable row level security',t);
  execute format('alter table plan_board.%I force row level security',t);
  execute format($p$create policy own_company on plan_board.%I using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
   with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)$p$,t);
 end loop;
end $$;
