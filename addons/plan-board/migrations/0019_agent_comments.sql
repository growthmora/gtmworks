-- An Agent mentioned in a Plan card's comment, and the comment it answers with (#1384, spec #1365, ADR 0045 item 4). A
-- Member mentions an Agent picked for them (plan_board.agent_picks, gtmworks's view) as a comment mentions a person,
-- written [@Name](agent:<the Agent's id>); gtmworks's worker starts the Agent's Run for each one
-- (public.plan_board_mentions, which the comment's transaction writes), and the Agent comments on the card through its
-- tool, acting for the Member who mentioned it. Who wrote is about people (ADR 0039 home 3): the Agent, for whom, in which
-- Run. Nothing the Agent did in its Run is kept here: the Engine's session holds it, and the comment opens it.

-- A comment's author is a person, or an Agent acting for the person who mentioned it (`person_id`, that Member), in the
-- mention its Run answers (`mention_id`, a row of public.plan_board_mentions). The Agents a comment mentions are kept as
-- its people are.
alter table plan_board.comments
 add column agent_id uuid,
 add column mention_id uuid,
 add column agents uuid[] not null default '{}',
 add constraint comments_agent_in_a_mention check ((agent_id is null)=(mention_id is null));
create index comments_mention on plan_board.comments(mention_id) where mention_id is not null;

-- The files an Agent hands with its comment: each stored by gtmworks's gate in the Company's folder, as an attachment's is
-- (0011_attachments.sql), and read by whoever reads the board. They go with their comment.
create table plan_board.comment_files (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 board_id uuid not null,
 comment_id uuid not null,
 name text not null check (name=btrim(name) and char_length(name) between 1 and 256),
 file uuid not null unique,
 type text not null check (char_length(type) between 3 and 191),
 size bigint not null check (size between 0 and 10485760),
 created_at timestamptz not null default now(),
 foreign key (comment_id,board_id) references plan_board.comments(id,board_id) on update cascade on delete cascade,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index comment_files_comment on plan_board.comment_files(comment_id,created_at);

-- An activity entry an Agent's comment made names the Agent beside the Member it acted for.
alter table plan_board.activity add column agent_id uuid;

do $$ begin
 execute 'alter table plan_board.comment_files enable row level security';
 execute 'alter table plan_board.comment_files force row level security';
 execute $p$create policy own_company on plan_board.comment_files using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
  with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)$p$;
end $$;

comment on table plan_board.comments is 'What people write on a Plan card, its Markdown and the board members and Agents it mentions, with who wrote it and when it was last edited (#1376), or the Agent that wrote it for the Member who mentioned it (#1384): about people (ADR 0045).';
comment on table plan_board.comment_files is 'The files an Agent handed with the comment it wrote on a Plan card when a Member mentioned it (#1384): each stored in the Company''s folder as an attachment''s file is.';
