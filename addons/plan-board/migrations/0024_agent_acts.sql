-- The AI acts on a Plan card, done by the Company's main Agent and offered as suggestions (#1385, spec #1365, ADR 0045
-- item 5): summarise a card, suggest a checklist, make a cover image, make a card from an image. A person asks one; it is
-- written here and in public.plan_board_acts in one transaction, and gtmworks's worker starts the main Agent's Run for it
-- (lib/plan-board-acts.mjs). The Agent hands its result through its tool (gtmworks-plugin/plan.py), and it waits here,
-- offered to the person who asked and to no one else, until they add it or dismiss it. Adding it is the person's own
-- change, recorded under their name; dismissing it changes nothing. Once decided, nothing of what the Agent suggested is
-- kept: its words are cleared and a file not added is deleted. The Run itself is in the Engine's session.

-- One act a person asked (`id` is its row of public.plan_board_acts): on a card, or in a list for a card made from an
-- image (`image`, the picture the person sent, stored by gtmworks's gate in the Company's folder). `suggestion` is what
-- the Agent offers, as the Add-on checked it: {"text"} a summary, {"name","items"} a checklist, {"name","description"} a
-- card; `suggestion_file` the cover image it made. `decision` is the person's: `added` or `dismissed`.
create table plan_board.agent_acts (
 id uuid primary key,
 company_id uuid not null,
 board_id uuid not null,
 card_id uuid,
 list_id uuid,
 person_id uuid not null,
 act text not null check (act in ('summary','checklist','cover','card')),
 image uuid unique,
 image_type text check (image_type in ('image/png','image/jpeg','image/gif','image/webp')),
 image_size bigint check (image_size between 0 and 10485760),
 suggestion jsonb check (suggestion is null or jsonb_typeof(suggestion)='object'),
 suggestion_file uuid unique,
 suggestion_type text check (suggestion_type in ('image/png','image/jpeg','image/gif','image/webp')),
 suggestion_size bigint check (suggestion_size between 0 and 10485760),
 suggested_at timestamptz,
 asked_at timestamptz not null default now(),
 decided_at timestamptz,
 decision text check (decision in ('added','dismissed')),
 constraint agent_acts_where check (case when act='card' then card_id is null and list_id is not null and (image is not null or decided_at is not null) else card_id is not null and list_id is null and image is null end),
 constraint agent_acts_decided check ((decided_at is null)=(decision is null)),
 constraint agent_acts_file check ((suggestion_file is null)=(suggestion_type is null) and (suggestion_file is null)=(suggestion_size is null)
  and (image is null)=(image_type is null) and (image is null)=(image_size is null)),
 foreign key (card_id,board_id) references plan_board.cards(id,board_id) on update cascade on delete cascade,
 foreign key (list_id,board_id) references plan_board.lists(id,board_id) on update cascade on delete cascade,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index agent_acts_person on plan_board.agent_acts(person_id,board_id,asked_at);

-- An act's files go with its row, however the row goes (its card, list or board deleted, the Company's boards erased):
-- listed for gtmworks's worker to delete from storage (lib/plan-board-files.mjs), in the same transaction. A decision
-- clears them itself (store/acts.mjs): a file the person added becomes an attachment's, and one they did not is listed.
create function plan_board.agent_act_files_go() returns trigger language plpgsql as $$
begin
 insert into public.plan_board_file_drops(company_id,file)
  select old.company_id,f from unnest(array[old.image,old.suggestion_file]) f where f is not null on conflict do nothing;
 return null;
end $$;
create trigger agent_acts_files_go after delete on plan_board.agent_acts for each row execute function plan_board.agent_act_files_go();

do $$ begin
 execute 'alter table plan_board.agent_acts enable row level security';
 execute 'alter table plan_board.agent_acts force row level security';
 execute $p$create policy own_company on plan_board.agent_acts using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
  with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)$p$;
end $$;

comment on table plan_board.agent_acts is 'The AI acts a person asked of the Company''s main Agent on a Plan card (summarise, suggest a checklist, make a cover image, make a card from an image) and what it suggests, offered to that person alone until they add it or dismiss it (#1385): who asked, and whether they added it, is about people (ADR 0045).';
