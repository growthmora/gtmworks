// The year-old Company (lab): `node lab/year/seed.mjs`, with the local app up (npm run cloud:up) and lab/year/hermes.mjs in
// place of its fake Engine. It starts from the demo Company (scripts/demo-seed.mjs) and may be run again: every row has a
// fixed id, and what the script wrote before is taken out first. Sign in as year0@example.com / local-seed-password.
import pg from 'pg';
import { profileConfig } from '../../lib/agent-toolsets.mjs';
import { sharedSkillNames } from '../../lib/shared-skills.mjs';
import { seedDemo } from '../../scripts/demo-seed.mjs';
import { agents, boards, chats, people, sizes } from './plan.mjs';
import { answer, dice, hex, now, span, topics, uuid, words } from './words.mjs';

const sql = new pg.Client({ connectionString: process.env.GTMWORKS_DATABASE_URL ?? 'postgresql://supabase_admin:postgres@127.0.0.1:24322/postgres' }); await sql.connect();
// A restarted fake Engine forgot the profiles the database still names: it is told them, but for the forty it is
// given whole below, before anything is asked of it.
const fake = body => fetch('http://127.0.0.110:8999/fill', { method: 'POST', body: JSON.stringify(body) }).then(async answer => answer.ok ? answer.json() : Promise.reject(new Error(await answer.text())));
await fake({ profiles: (await sql.query('select profile from public.company_profiles union select profile from public.hermes_agents where profile is not null and profile<>all($1)', [agents.map(agent => agent.profile)])).rows.map(row => row.profile) });
// The shared space is made again with its Skills, which the Agents' locks need.
await sql.query("delete from public.company_shared_spaces where company_id=(select id from public.companies where slug='copperleaf-coffee')");
const demo = await seedDemo(); const company = demo.company.id;
const { companyEngine } = await import('../../lib/engine/handle.mjs');
const at = seconds => new Date(seconds * 1000).toISOString();
/** Many rows in one insert: `rows` as JSON, `columns` as `name type`. */
const insert = async (table, columns, rows, end = 'on conflict do nothing') => { for (let from = 0; from < rows.length; from += 5000) await sql.query(`insert into ${table}(${columns.map(one => one.split(' ')[0]).join(',')}) select ${columns.map(one => one.split(' ')[0]).join(',')} from jsonb_to_recordset($1::jsonb) as x(${columns.join(',')}) ${end}`, [JSON.stringify(rows.slice(from, from + 5000))]); };

// People: accounts that share the demo Owner's password, then their rows, their Roles and the thirty who left.
await sql.query(`insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change,email_change_token_new)
 select u.instance_id,x.id,u.aud,u.role,x.email,u.encrypted_password,now(),u.raw_app_meta_data,'{}',now(),now(),'','','','' from auth.users u, jsonb_to_recordset($2::jsonb) as x(id uuid,email text) where u.id=$1 on conflict do nothing`, [demo.people.owner.id, JSON.stringify(people)]);
await sql.query(`insert into auth.identities(id,user_id,provider_id,provider,identity_data,created_at,updated_at) select gen_random_uuid(),x.id,x.id::text,'email',jsonb_build_object('sub',x.id::text,'email',x.email),now(),now()
 from jsonb_to_recordset($1::jsonb) as x(id uuid,email text) on conflict do nothing`, [JSON.stringify(people)]);
await insert('public.people', ['id uuid', 'name text', 'language text'], people.map(({ id, name }) => ({ id, name, language: 'en' })));
// Those of one name have a username, but for the last of three, as in a real Company where not everyone chose one.
for (const [at, one] of people.entries()) { const before = people.slice(0, at).filter(each => each.name === one.name).length, after = people.slice(at + 1).some(each => each.name === one.name);
 if (after || before === 1) await sql.query('update public.people set username=$2 where id=$1', [one.id, `year_${at}`]); }
await insert('public.members', ['company_id uuid', 'person_id uuid', 'role public.member_role'], people.map(({ id, role }) => ({ company_id: company, person_id: id, role })));
for (const one of people.filter(one => one.left)) await sql.query('update public.members set removed_at=$3 where company_id=$1 and person_id=$2 and removed_at is null', [company, one.id, at(one.left)]);

// Agents, each a profile of the fake Engine, seen by every Member who is no Administrator: 60 people times 40 Agents.
const engine = await companyEngine(company); const folder = (await sql.query('select folder from public.company_shared_spaces where company_id=$1', [company])).rows[0].folder;
for (const agent of agents) {
 const made = await engine.on('default').agents.provide({ name: agent.profile, soul: `You are ${agent.name}.`, config: profileConfig(agent.profile), shared: { folder, skills: sharedSkillNames }, displayName: agent.name });
 if (made.state !== 'configured') throw new Error(`${agent.name}: ${made.state}`);
}
await sql.query("select set_config('session_replication_role','replica',false)");
await insert('public.hermes_agents', ['id uuid', 'company_id uuid', 'name text', 'profile text', 'is_default boolean', 'created_at timestamptz'], agents.map(agent => ({ id: agent.id, company_id: company, name: agent.name, profile: agent.profile, is_default: false, created_at: at(now - span + agent.n * 86400) })));
await sql.query(`insert into public.agent_looks(agent_id,company_id,auto_shape,auto_colour,auto_temperament) select a.id,a.company_id,l.auto_shape,l.auto_colour,l.auto_temperament
 from public.hermes_agents a, (select * from public.agent_looks limit 1) l where a.company_id=$1 on conflict do nothing`, [company]);
await sql.query(`insert into public.member_agent_access(company_id,person_id,agent_id) select $1,m.person_id,a.id from public.members m join public.hermes_agents a on a.company_id=m.company_id and not a.is_default where m.company_id=$1 and m.removed_at is null and m.role<>'owner' on conflict do nothing`, [company]);

// The first-run question was answered long ago.
await sql.query("update public.companies set work_mode='team' where id=$1 and work_mode is null", [company]);

// A year of changes to who may use which Agent, for the log on Settings › Members.
await sql.query(`insert into public.member_audit(company_id,actor_id,actor_name,person_id,person_name,action,agent_id,created_at)
 select a.company_id,o.id,o.name,a.person_id,p.name,'SHOW_AGENT',a.agent_id,now()-(row_number() over (order by a.person_id,a.agent_id))*interval '4 hours' from public.member_agent_access a join public.people p on p.id=a.person_id join public.people o on o.id=$2
 where a.company_id=$1 and not exists(select 1 from public.member_audit m where m.company_id=$1 and m.action='SHOW_AGENT' offset 100)`, [company, people[0].id]);

// Chats: gtmworks's row of each, the words being the Engine's.
await insert('public.conversations', ['id uuid', 'company_id uuid', 'person_id uuid', 'agent_id uuid', 'agent_name text', 'hermes_session_id text', 'created_at timestamptz', 'last_message_at timestamptz', 'session_archived boolean', 'pinned_at timestamptz', 'read_at timestamptz'], chats.map(chat => { const last = chat.started + (chat.count - 1) * (chat.n === 0 ? 3000 : 90);
 return { id: chat.id, company_id: company, person_id: people[chat.person].id, agent_id: agents[chat.agent].id, agent_name: agents[chat.agent].name, hermes_session_id: chat.session, created_at: at(chat.started), last_message_at: at(last), session_archived: chat.archived, pinned_at: chat.pinned ? at(now) : null, read_at: chat.n % 5 ? at(now) : null }; }));
const team = dice('team:lead'); const lead = demo.agents.lead.id; const writers = [];
for (let n = 0; n < sizes.team; n++) { if (n % 2) { answer(team); continue; } const who = people[team.int(45)]; words(team); writers.push({ company_id: company, agent_id: lead, person_id: who.id, delivery_id: hex(`delivery:lead:${n}`), created_at: at(now - 400 * 86400 + n * 2300) }); }
await insert('public.team_chat_writers', ['company_id uuid', 'agent_id uuid', 'person_id uuid', 'delivery_id text', 'created_at timestamptz'], writers);

// The Activity log: 40,000 rows over fourteen months, a hundred at one same moment.
const roll = dice('log'); await sql.query("delete from public.company_log where company_id=$1 and source='outside_assistant'", [company]);
const acts = [['agent_setting_changed', 'agent', () => ({ setting: 'about' })], ['routine_run', 'agent', () => ({ title: roll.of(topics) })], ['skill_written', 'agent', () => ({ skill: `skill-${roll.int(200)}` })], ['agent_library_uploaded', 'agent', () => ({ title: 'report.csv' })], ['company_changed', 'company', () => ({})], ['conversation_archived', 'agent', () => ({ title: roll.of(topics) })]];
await insert('public.company_log', ['company_id uuid', 'actor_id uuid', 'actor_kind text', 'actor_name text', 'subject text', 'agent_id uuid', 'action text', 'details jsonb', 'source text', 'source_id bigint', 'created_at timestamptz'], Array.from({ length: sizes.log }, (_, n) => { const [action, subject, details] = roll.of(acts); const who = roll.of(people); const agent = roll.of(agents); const byAgent = subject === 'agent' && roll.int(3) === 0;
 return { company_id: company, actor_id: byAgent ? agent.id : who.id, actor_kind: byAgent ? 'agent' : 'person', actor_name: byAgent ? agent.name : who.name, subject, agent_id: subject === 'agent' ? agent.id : null, action, details: { ...details(), agent_name: agent.name }, source: 'outside_assistant', source_id: n + 1, created_at: at(n < 100 ? now - 86400 : Math.round(now - span * n / sizes.log)) }; }));

// The Plan board: 4,000 cards over 25 boards, one of 1,200, with their history, and 500 notifications for person 0.
const me = people[0].id; await sql.query("select set_config('session_replication_role','origin',false)");
await sql.query('delete from plan_board.boards where company_id=$1 and id=any($2::uuid[])', [company, boards.map(board => board.id)]);
await sql.query("select set_config('session_replication_role','replica',false)");
const cards = []; const lists = []; const labels = []; const members = []; const labelled = []; const joined = [];
for (const board of boards) { const deal = dice(`board:${board.n}`);
 for (let n = 0; n < 6; n++) { lists.push({ id: uuid(`list:${board.n}:${n}`), company_id: company, board_id: board.id, name: ['أفكار', 'To write', 'Writing', 'مراجعة', 'Scheduled', 'Published'][n], position: (n + 1) * 65536, created_by: people[board.by].id });
  labels.push({ id: uuid(`label:${board.n}:${n}`), company_id: company, board_id: board.id, name: ['Facebook', 'إنستجرام', 'Email', 'عاجل', 'Paid', ''][n], colour: ['blue', 'pink', 'green', 'red', 'orange', 'purple'][n], created_by: people[board.by].id }); }
 for (const one of people.slice(0, 45)) if (board.n === 0 || one.n % 3 === board.n % 3 || one.n < 5) joined.push({ company_id: company, board_id: board.id, person_id: one.id, role: one.n < 5 ? 'admin' : 'member', added_by: people[board.by].id });
 for (let n = 0; n < board.cards; n++) { const id = uuid(`card:${board.n}:${n}`); const made = Math.round(now - deal() * span); const due = deal.int(3) ? Math.round(made + deal() * 60 * 86400) : null; const list = n % 5 === 0 ? 5 : deal.int(6);
  cards.push({ id, company_id: company, board_id: board.id, list_id: uuid(`list:${board.n}:${list}`), name: board.n === 7 && n === 60 ? 'صور الرمان للموسم' : `${deal.of(topics)} ${n}`, position: (n + 1) * 1024, archived_at: n % 11 === 10 ? at(made + 90000) : null, created_by: people[deal.int(45)].id, created_at: at(made), due_at: due && at(due), complete: Boolean(due) && due < now && deal.int(8) > 0, description: n % 4 ? '' : words(deal), number: n + 1 });
  if (n % 2) members.push({ company_id: company, board_id: board.id, card_id: id, person_id: people[n % 6 === 1 ? 0 : deal.int(45)].id, added_by: people[board.by].id });
  labelled.push({ company_id: company, board_id: board.id, card_id: id, label_id: uuid(`label:${board.n}:${deal.int(6)}`) }); } }
await insert('plan_board.boards', ['id uuid', 'company_id uuid', 'name text', 'made_by uuid', 'made_at timestamptz', 'visibility text', 'cards_numbered int'], boards.map(board => ({ id: board.id, company_id: company, name: board.name, made_by: people[board.by].id, made_at: at(now - span), visibility: board.n % 4 === 3 ? 'private' : 'company', cards_numbered: board.cards })));
await insert('plan_board.lists', ['id uuid', 'company_id uuid', 'board_id uuid', 'name text', 'position float8', 'created_by uuid'], lists);
await insert('plan_board.labels', ['id uuid', 'company_id uuid', 'board_id uuid', 'name text', 'colour text', 'created_by uuid'], labels);
await insert('plan_board.members', ['company_id uuid', 'board_id uuid', 'person_id uuid', 'role text', 'added_by uuid'], joined);
await insert('plan_board.cards', ['id uuid', 'company_id uuid', 'board_id uuid', 'list_id uuid', 'name text', 'position float8', 'archived_at timestamptz', 'created_by uuid', 'created_at timestamptz', 'due_at timestamptz', 'complete boolean', 'description text', 'number int'], cards);
await insert('plan_board.card_members', ['company_id uuid', 'board_id uuid', 'card_id uuid', 'person_id uuid', 'added_by uuid'], members);
await insert('plan_board.card_labels', ['company_id uuid', 'board_id uuid', 'card_id uuid', 'label_id uuid'], labelled);
await insert('plan_board.activity', ['company_id uuid', 'board_id uuid', 'list_id uuid', 'card_id uuid', 'person_id uuid', 'at timestamptz', 'kind text', 'after jsonb'], cards.flatMap(card => [{ company_id: company, board_id: card.board_id, list_id: card.list_id, card_id: card.id, person_id: card.created_by, at: card.created_at, kind: 'card.created', after: { name: card.name, list: card.list_id } },
 ...Array.from({ length: 5 }, (_, n) => ({ company_id: company, board_id: card.board_id, list_id: card.list_id, card_id: card.id, person_id: card.created_by, at: card.created_at, kind: 'card.renamed', after: { name: `${card.name} ${n}` } }))]));
const mine = cards.filter(card => card.board_id === boards[0].id); const talk = dice('comments');
await insert('plan_board.comments', ['id uuid', 'company_id uuid', 'board_id uuid', 'card_id uuid', 'person_id uuid', 'body text', 'made_at timestamptz'], Array.from({ length: 1500 }, (_, n) => { const card = n < 300 ? mine[1] : talk.of(cards); return { id: uuid(`comment:${n}`), company_id: company, board_id: card.board_id, card_id: card.id, person_id: people[talk.int(45)].id, body: words(talk).trim(), made_at: at(Math.round(now - 300 * 86400 * (1 - n / 1500))) }; }));
await insert('plan_board.notifications', ['company_id uuid', 'person_id uuid', 'board_id uuid', 'card_id uuid', 'actor_id uuid', 'kind text', 'about jsonb', 'made_at timestamptz'], Array.from({ length: sizes.notes }, (_, n) => { const card = talk.of(mine); return { company_id: company, person_id: me, board_id: card.board_id, card_id: card.id, actor_id: people[1 + talk.int(40)].id, kind: talk.of(['addedToCard', 'cardCompleted', 'dueChanged', 'cardMoved']), about: {}, made_at: at(Math.round(now - span * (1 - n / sizes.notes))) }; }));
await sql.query("select set_config('session_replication_role','origin',false)"); await sql.query('analyze');
const filled = await fake({ lead: demo.leadProfile });
const count = async (table, where = 'company_id=$1') => Number((await sql.query(`select count(*) from ${table} where ${where}`, [company])).rows[0].count);
console.log(JSON.stringify({ company, slug: demo.company.slug, signIn: people[0].email, members: await count('public.members', 'company_id=$1 and removed_at is null'), left: await count('public.members', 'company_id=$1 and removed_at is not null'), agents: await count('public.hermes_agents'), access: await count('public.member_agent_access'), chats: await count('public.conversations'), log: await count('public.company_log'),
 boards: await count('plan_board.boards'), cards: await count('plan_board.cards'), activity: await count('plan_board.activity'), notes: await count('plan_board.notifications'), engine: filled }, null, 1));
await sql.end(); process.exit(0);
