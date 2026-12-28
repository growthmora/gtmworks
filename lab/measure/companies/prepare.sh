#!/bin/bash
# What lab/measure/twentysecond.mjs needs before each run, after up.sh and team.sh:
#   bash lab/measure/companies/prepare.sh <repository>
# The person is omar@example.com, made an Administrator of copperleaf-coffee too, so a Member of four Companies. The three small
# ones get a fake Engine each (engines.mjs, this repository's) and a little invented work (seed.mjs), all of it beginning "Qv".
# What it changes is written down first: restore.sh, run beside it, puts it back. A second prepare restores before it begins.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); cd "${1:-.}"
export ORIGIN=${ORIGIN:-http://127.0.0.1:3000} NODE_PATH="$PWD/node_modules${NODE_PATH:+:$NODE_PATH}"
bash "$here/restore.sh"
state=${TMPDIR:-/tmp}/gtmworks-cloud-companies; mkdir -p "$state"
sql() { docker exec -i supabase_db_repo psql -X -q -At -U supabase_admin -d postgres -v ON_ERROR_STOP=1; }

# ---------- how the database stands now, as the statements that bring it back ----------
sql > "$state/was.sql" <<'SQL'
select format('update public.company_engines set address=%L where id=%L;',e.address,e.id)
 from public.companies c join public.company_engines e on e.id=c.engine_id where c.slug in ('rs-learning','rs-consultations','aleem');
-- The two memberships a run makes: omar's in the fourth Company, and the teammate task 218 adds.
select case when m.person_id is null then format('delete from public.member_agent_access where company_id=%1$L and person_id=%2$L; delete from public.members where company_id=%1$L and person_id=%2$L;',c.id,u.id)
  else format('update public.members set role=%L, removed_at=%L where company_id=%L and person_id=%L;',m.role,m.removed_at,c.id,u.id) end
 from (values ('omar@example.com','copperleaf-coffee'),('jonah.reed@example.com','rs-consultations')) w(email,slug)
 join auth.users u on u.email=w.email join public.companies c on c.slug=w.slug left join public.members m on m.company_id=c.id and m.person_id=u.id;
select format('select set_config(''twentysecond.since'',%L,false);',now());
SQL

# ---------- the setting ----------
sql <<'SQL'
insert into public.members(company_id,person_id,role)
 select c.id,u.id,'owner' from public.companies c, auth.users u where c.slug='copperleaf-coffee' and u.email='omar@example.com'
 on conflict (company_id,person_id) do update set removed_at=null, role='owner';
update public.company_engines e set address=w.address
 from (values ('rs-learning','http://127.0.0.121:8642'),('rs-consultations','http://127.0.0.122:8642'),('aleem','http://127.0.0.123:8642')) w(slug,address)
 join public.companies c on c.slug=w.slug where e.id=c.engine_id;
SQL
setsid nohup node "$here/engines.mjs" "$PWD" > "$state/engines.log" 2>&1 < /dev/null & echo $! > "$state/engines.pid"
for _ in $(seq 1 100); do grep -q '^ready' "$state/engines.log" && break; sleep 0.3; done
grep -q '^ready' "$state/engines.log" || { tail -20 "$state/engines.log" >&2; exit 1; }
node "$here/seed.mjs"
