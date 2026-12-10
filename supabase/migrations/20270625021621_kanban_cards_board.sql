-- #2162: a Task's id is the Engine's within its board, not within the Company: an imported board may hold a Task with the
-- same id as the board it was imported from. The row gtmworks keeps beside a Task is therefore keyed by its board too, so
-- a publishing date or a Member Assignee set on one board never changes a Task of another.
alter table public.kanban_cards add column board text not null default 'default';
alter table public.kanban_cards add constraint kanban_cards_board_check check (board ~ '^[a-z0-9][a-z0-9_-]{0,63}$');
alter table public.kanban_cards drop constraint kanban_cards_pkey;
alter table public.kanban_cards add constraint kanban_cards_pkey primary key (company_id, board, task_id);

-- The old worker reads the default board alone, so its census sees only that board's rows (#2162). Its forgetting is
-- narrowed the same way, so a rollback or a worker of the previous release never deletes another board's rows.
create or replace function public.kanban_card_tasks() returns table(company_id uuid, tasks text[])
    language sql stable security definer
    set search_path to ''
    as $$
 select k.company_id,array_agg(k.task_id order by k.task_id) from public.kanban_cards k
  where k.board='default' group by k.company_id order by k.company_id;
$$;

alter function public.kanban_card_tasks() owner to postgres;

create or replace function public.forget_kanban_cards(c uuid, tasks text[]) returns integer
    language sql security definer
    set search_path to ''
    as $$
 with gone as (delete from public.kanban_cards k where k.company_id=c and k.board='default' and k.task_id=any(tasks) returning 1)
  select count(*)::integer from gone;
$$;

alter function public.forget_kanban_cards(c uuid, tasks text[]) owner to postgres;

-- Every row's board, for this release's worker: each board's rows are checked against that board's own Tasks.
create function public.kanban_card_boards() returns table(company_id uuid, board text, tasks text[])
    language sql stable security definer
    set search_path to ''
    as $$
 select k.company_id,k.board,array_agg(k.task_id order by k.task_id) from public.kanban_cards k
  group by k.company_id,k.board order by k.company_id,k.board;
$$;

alter function public.kanban_card_boards() owner to postgres;

-- A board's rows alone whose Tasks that board no longer holds.
create function public.forget_kanban_cards(c uuid, board text, tasks text[]) returns integer
    language sql security definer
    set search_path to ''
    as $$
 with gone as (delete from public.kanban_cards k
  where k.company_id=c and k.board=forget_kanban_cards.board and k.task_id=any(tasks) returning 1)
  select count(*)::integer from gone;
$$;

alter function public.forget_kanban_cards(c uuid, board text, tasks text[]) owner to postgres;

revoke all on function public.kanban_card_boards() from public;
grant all on function public.kanban_card_boards() to service_role;
revoke all on function public.forget_kanban_cards(c uuid, board text, tasks text[]) from public;
grant all on function public.forget_kanban_cards(c uuid, board text, tasks text[]) to service_role;
