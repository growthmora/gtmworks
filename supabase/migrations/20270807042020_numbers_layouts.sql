-- #4202: how a Company lays out its Numbers page: its tiles in their order, and those taken off the page. One layout for
-- everyone who may see the page's figures, who are the Administrators and the Managers. About people (ADR 0033): the
-- Engine keeps no page of gtmworks. No row, or one with no tile named, is the first layout (lib/numbers-tiles.mjs).
--
-- Only adds (ADR 0023): the previous release reads nothing of this table and draws the first layout.
create table public.numbers_layouts (
 company_id uuid primary key references public.companies(id) on delete cascade,
 tiles text[] not null default '{}',
 hidden text[] not null default '{}',
 revision bigint not null default 0,
 constraint numbers_layouts_known check (
  tiles <@ array['spend','leads','sales','costPerSale','revenue','costPerLead','days','channels','campaigns'] and cardinality(tiles) <= 9
  and hidden <@ array['spend','leads','sales','costPerSale','revenue','costPerLead','days','channels','campaigns'] and cardinality(hidden) <= 9)
);
comment on table public.numbers_layouts is 'How a Company lays out its Numbers page (#4202): its tiles in their order and those taken off it, with a revision each change raises.';

alter table public.numbers_layouts enable row level security;
revoke all on table public.numbers_layouts from anon, authenticated, service_role;
grant select on table public.numbers_layouts to authenticated;
create policy numbers_layouts_read on public.numbers_layouts for select to authenticated using (public.can_manage_company(company_id));

-- An Administrator or a Manager keeps the layout over the revision they made it on, and is answered the new revision; null
-- when another person kept one since, and nothing is written.
create function public.set_numbers_layout(c uuid, tiles text[], hidden text[], was bigint) returns bigint
language plpgsql security definer set search_path='' as $$
declare
 kept bigint;
begin
 if c is null or not public.can_manage_company(c) then raise exception 'numbersNotAllowed' using errcode='42501'; end if;
 -- A first change has a row to compare with: none kept is the revision 0.
 insert into public.numbers_layouts(company_id) values (c) on conflict (company_id) do nothing;
 -- Two changes over one revision: the row's lock makes the second wait, and it then finds the revision raised.
 update public.numbers_layouts l set tiles=set_numbers_layout.tiles, hidden=set_numbers_layout.hidden, revision=l.revision+1
  where l.company_id=c and l.revision=was returning l.revision into kept;
 return kept;
end $$;
revoke all on function public.set_numbers_layout(uuid,text[],text[],bigint) from public, anon, authenticated, service_role;
grant execute on function public.set_numbers_layout(uuid,text[],text[],bigint) to authenticated;
