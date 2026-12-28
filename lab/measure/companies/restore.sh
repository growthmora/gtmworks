#!/bin/bash
# Puts back what prepare.sh and a run of twentysecond.mjs changed, and stops the three small Companies' Engines:
#   bash lab/measure/companies/restore.sh
# With nothing to put back it does nothing.
set -euo pipefail
state=${TMPDIR:-/tmp}/gtmworks-cloud-companies
if [[ -s $state/engines.pid ]]; then
 pid=$(cat "$state/engines.pid")
 # Only if the number still is our Engines'.
 if grep -aq 'companies/engines.mjs' "/proc/$pid/cmdline" 2> /dev/null; then kill "$pid"; for _ in $(seq 1 30); do kill -0 "$pid" 2> /dev/null || break; sleep 0.3; done; fi
 rm -f "$state/engines.pid"
fi
[[ -s $state/was.sql ]] || exit 0
# Replica role, so that a membership can go as it came, and one transaction, so that a refusal leaves was.sql to run again.
{ echo 'set session_replication_role=replica;'; cat "$state/was.sql"; cat <<'SQL'
do $$
declare
 since timestamptz:=current_setting('twentysecond.since')::timestamptz;
 omar uuid:=(select id from auth.users where email='omar@example.com');
 chats uuid[]; agents uuid[]; board uuid:='9f000000-0000-4000-8000-000000000001'; part record;
begin
 -- The person's chats since prepare.sh, the Agent task 219 imports, and the Plan board seed.mjs made, each with what hangs on it.
 select coalesce(array_agg(v.id),'{}') into chats from public.conversations v join public.companies c on c.id=v.company_id
  where v.person_id=omar and v.created_at>=since and c.slug in ('copperleaf-coffee','rs-learning','rs-consultations','aleem');
 select coalesce(array_agg(a.id),'{}') into agents from public.hermes_agents a join public.companies c on c.id=a.company_id
  where c.slug='rs-consultations' and not a.is_default and a.name='Copywriter';
 for part in select o.table_name, o.column_name from information_schema.columns o join information_schema.tables t using (table_schema,table_name)
   where o.table_schema='public' and t.table_type='BASE TABLE' and o.column_name in ('conversation_id','agent_id') and o.udt_name='uuid' loop
  execute format('delete from public.%I where %I = any($1)',part.table_name,part.column_name) using case part.column_name when 'conversation_id' then chats else agents end;
 end loop;
 delete from public.conversations where id=any(chats);
 delete from public.hermes_agents where id=any(agents);
 for part in select table_name from information_schema.columns where table_schema='plan_board' and column_name='board_id' loop
  execute format('delete from plan_board.%I where board_id=$1',part.table_name) using board;
 end loop;
 delete from plan_board.boards where id=board;
end $$;
SQL
} | docker exec -i supabase_db_repo psql -X -q -1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 > /dev/null
rm -f "$state/was.sql"
