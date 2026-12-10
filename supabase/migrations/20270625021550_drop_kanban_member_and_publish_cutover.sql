-- #2155: nothing about publishing or people's own work is on the board (ADR 0050 items 4 and 5). The row gtmworks keeps
-- beside a Task keeps only who made it: the Member Assignee and the publishing date leave, and the 2 dates and 1 Member
-- Assignee they hold are dropped, not moved. A Task is given to an Agent only.
--
-- A cutover (ADR 0023): the release an update replaces still reads these two columns while it serves, so they, their
-- grant and the policies that wrote them go only once this release's app and worker answer.
drop policy kanban_cards_insert on public.kanban_cards;
drop policy kanban_cards_update on public.kanban_cards;
revoke update on public.kanban_cards from authenticated;
alter table public.kanban_cards drop column assignee, drop column publish_on;

-- Who made a Task is written once and never rewritten: any Member reads the Company's rows, an Owner, a Manager or a
-- Contributor writes one, and the maker is the writer, or nobody (a Task an Agent made).
create policy kanban_cards_insert on public.kanban_cards for insert to authenticated with check (public.work_can_edit(company_id)
 and (made_by is null or made_by=auth.uid()));
