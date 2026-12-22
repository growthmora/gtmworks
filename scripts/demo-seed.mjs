// The demo command (#3921): one believable marketing team, filled into a local `npm run cloud:up` app with no model
// call and no provider key. Everything an Agent owns lives in the Engine (Hermes): its profile and About, its sessions
// (the Engine's own POST /api/sessions/import), the Kanban Tasks and the Routines. gtmworks's database gets only the
// Company, its people and their Roles, plus the Plan board Add-on's own seeded board; a Conversation row and a
// team_chat_writers row keep no words (ADR 0033). Running it again leaves one copy: every record has a fixed identity.
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { companyProfile, profileConfig } from '../lib/agent-toolsets.mjs';
import { leadSoul } from '../lib/company-profiles.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { makeSharedSpace, sharedSkillNames } from '../lib/shared-skills.mjs';
import { boardStore } from '../addons/plan-board/db.mjs';
import { seedResults, seedStudio } from './demo-studio.mjs';

const { Client } = pg;
const execFileP = promisify(execFile);
const repoRoot = process.cwd();
const DEMO_PASSWORD = 'local-seed-password';

/** Fixed identities make every run the same records. Each is a valid UUID. */
const stableUuid = seed => {
  const hex = createHash('sha256').update(`gtmworks-demo:${seed}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};
const hex32 = seed => createHash('sha256').update(`gtmworks-demo:${seed}`).digest('hex').slice(0, 32);
const epoch = iso => Math.floor(Date.parse(iso) / 1000);

const people = [
  { key: 'owner', name: 'Maya Chen', email: 'maya.chen@example.com', role: 'owner' },
  { key: 'manager', name: 'Jonah Reed', email: 'jonah.reed@example.com', role: 'manager' },
  { key: 'contributor', name: 'Layla Haddad', email: 'layla.haddad@example.com', role: 'contributor' },
  { key: 'viewer', name: 'Theo Park', email: 'theo.park@example.com', role: 'viewer' },
];

const company = {
  slug: 'copperleaf-coffee',
  name: 'Copperleaf Coffee',
  shortName: 'copperleaf',
  website: 'https://copperleaf.example.com',
  description: 'A small-batch coffee roaster sharing seasonal roasts, brew guides and a monthly subscription box.',
};

const leadAbout = 'Leads Copperleaf Coffee\'s marketing team: plans the week, runs the team chat and turns briefs into clear next steps.';
const agents = [
  {
    key: 'copywriter', id: 'c0a1eaf0-0000-4000-8000-000000000001', name: 'Copywriter',
    about: 'Writes launch emails, landing pages and social captions in a warm, plain voice.',
    soul: 'You are Copywriter, a marketing Agent at Copperleaf Coffee. You draft emails, landing pages and social captions in a warm, plain voice. Keep sentences short, lead with the reader\'s morning, and leave every send for a person to approve.',
  },
  {
    key: 'ads', id: 'c0a1eaf0-0000-4000-8000-000000000002', name: 'Ads Analyst',
    about: 'Plans paid social budgets, watches cost per lead and flags campaigns that need a pause.',
    soul: 'You are Ads Analyst, a marketing Agent at Copperleaf Coffee. You plan paid social budgets, read spend and cost per lead, and name the one change a person should approve. Never change a live budget without a person\'s say-so.',
  },
  {
    key: 'seo', id: 'c0a1eaf0-0000-4000-8000-000000000003', name: 'SEO Writer',
    about: 'Finds the searches coffee lovers make and drafts helpful articles and product pages for them.',
    soul: 'You are SEO Writer, a marketing Agent at Copperleaf Coffee. You research the searches coffee lovers type, then draft helpful brew guides and product pages with clear headings and no fluff. Leave publishing to a person.',
  },
  {
    key: 'designer', id: 'c0a1eaf0-0000-4000-8000-000000000004', name: 'Content Designer',
    about: 'Turns briefs into simple visuals, photo shot lists and short video concepts.',
    soul: 'You are Content Designer, a marketing Agent at Copperleaf Coffee. You turn briefs into simple visual ideas, photo shot lists and short video storyboards that a small team can make in a day.',
  },
];

const sessionMessages = (messages, startIso) => {
  const start = epoch(startIso);
  return messages.map((message, index) => ({ role: message[0], content: message[1], timestamp: start + index * 180 }));
};

const privateConversations = [
  {
    key: 'launch-email', conversation: 'd0c0ffee-0000-4000-8000-000000000001',
    session: 'copperleaf-launch-email', title: 'Autumn launch email', agent: 'copywriter', person: 'owner',
    started: '2026-12-18T10:00:00Z',
    messages: sessionMessages([
      ['user', 'We are launching the autumn roast on 2 October. Can you draft a launch email for subscribers that feels warm and grounded, not salesy?'],
      ['assistant', 'Of course. I would open with the first cool morning of the season, then introduce the autumn roast as the coffee for slow weekends. For the offer, a simple 15% pre-order discount for subscribers fits the tone.'],
      ['user', 'I like that. Keep the subject line under 45 characters and give me two options, one playful and one calm.'],
      ['assistant', 'Here are two: "Autumn is in the cup" (19 characters) and "Meet the autumn roast" (21 characters). I would pair either with a preview line about limited bags.'],
    ], '2026-12-18T10:00:00Z'),
  },
  {
    key: 'ad-spend', conversation: 'd0c0ffee-0000-4000-8000-000000000002',
    session: 'copperleaf-ad-spend', title: 'Last week\'s ad spend', agent: 'ads', person: 'owner',
    started: '2026-12-19T08:30:00Z',
    messages: sessionMessages([
      ['user', 'Can you look at last week\'s Meta spend? I think cost per lead went up after we raised the budget.'],
      ['assistant', 'It did: spend rose 22% while leads rose 8%, so cost per lead moved from EGP 38 to EGP 43. The two carousel ads in the 30-44 audience drove most of the increase.'],
      ['user', 'What would you change first?'],
      ['assistant', 'Pause the weaker carousel and move EGP 1,500 a day into the brew-guide video, which still leads at EGP 31. Then wait five days before changing the budget again.'],
    ], '2026-12-19T08:30:00Z'),
  },
  {
    key: 'arabic-search', conversation: 'd0c0ffee-0000-4000-8000-000000000003',
    session: 'copperleaf-arabic-search', title: 'Arabic brew guide keywords', agent: 'seo', person: 'owner',
    started: '2026-12-20T11:00:00Z',
    messages: sessionMessages([
      ['user', 'ممكن تقترح كلمات بحث عربية لصفحة دليل التحضير؟'],
      ['assistant', 'I would build the page around three searches: "طريقة تحضير القهوة المقطرة" (pour-over), "أدوات القهوة المختصة" (specialty coffee gear) and "قهوة مختصة" (specialty coffee). Each has steady monthly volume and low competition for Arabic pages.'],
      ['user', 'Perfect. Keep the title short and clear.'],
      ['assistant', 'Then I recommend the H1 "دليل تحضير القهوة المختصة خطوة بخطوة" (specialty coffee brewing guide, step by step). It includes the main term and fits a short meta description. I would also add an FAQ block with two questions people search often.'],
    ], '2026-12-20T11:00:00Z'),
  },
];

const teamChatSession = 'copperleaf-team-chat';
const teamChatStarted = '2026-12-19T14:00:00Z';
// Titled Bot Chat and unrouted local history, as the pinned Engine's peer door accepts it: a signed-in local subject
// keeps the row local so a Run on the imported chat is admitted to it instead of moving it aside.
const demoSubject = 'auth:v1:["local","","gtmworks-demo"]';
const teamChat = {
  id: teamChatSession, title: 'Bot Chat', source: 'cli', user_id: demoSubject, started: teamChatStarted,
  messages: [
    ['user', 'Message from Maya Chen: Morning Lead. We are launching the autumn roast on 2 October and I would like the whole team rowing in the same direction this week.', 'owner'],
    ['assistant', 'Morning Maya. I have pulled the plan together: Copywriter is drafting the launch email, Content Designer is working on the key visual, and Ads Analyst is watching the budget. I will keep the board moving and flag anything that needs your call.'],
    ['user', 'Message from Layla Haddad: صباح الخير يا فريق، جاهزة أصور القهوة الجديدة بكرة.', 'contributor'],
    ['assistant', 'Thanks Layla. I will put the shot list on the key visual task and remind Content Designer to bring the seasonal props.'],
    ['user', 'Message from Maya Chen: Perfect. Let us keep the first email warm and simple, and save the hard sell for launch week.', 'owner'],
    ['assistant', 'Agreed. I will share the draft in the board\'s Review column before the end of the day.'],
  ].map(([role, content, person], index) => ({
    role, content, timestamp: epoch(teamChatStarted) + index * 240,
    ...(role === 'user' ? { platform_message_id: `bot:${hex32(`team-writer:${person}:${index}`)}` } : {}),
  })),
  writers: [
    { person: 'owner', delivery: hex32('team-writer:owner:0') },
    { person: 'contributor', delivery: hex32('team-writer:contributor:2') },
    { person: 'owner', delivery: hex32('team-writer:owner:4') },
  ],
};

const routines = [
  {
    agent: 'copywriter', name: 'Newsletter draft', schedule: '0 9 * * 1', timezone: 'Europe/London',
    prompt: 'Draft next week\'s newsletter for Copperleaf Coffee subscribers: one seasonal update, one brew tip and one product spotlight. Keep it under 180 words and leave the send for a person to approve.',
  },
  {
    agent: 'ads', name: 'Weekly ad spend check', schedule: '0 8 * * 1', timezone: 'Europe/London',
    prompt: 'Review last week\'s paid social spend and cost per lead for Copperleaf Coffee. Name the two weakest ads and suggest one budget change for a person to approve.',
  },
  {
    agent: 'seo', name: 'Search ranking check', schedule: '0 10 * * 3', timezone: 'Europe/London',
    prompt: 'Check Copperleaf Coffee\'s rankings for its five priority brew-guide searches and note any page that dropped.',
  },
  {
    agent: 'designer', name: 'Weekly shot list', schedule: '0 11 * * 4', timezone: 'Europe/London',
    prompt: 'Prepare a short shot list for next week\'s social posts for Copperleaf Coffee. Keep it to five shots a small team can photograph in one morning.',
  },
];

const planBoard = {
  name: 'Autumn Campaign',
  labels: [
    { name: 'Launch', colour: 'green' }, { name: 'Email', colour: 'yellow' }, { name: 'Social', colour: 'orange' },
    { name: 'SEO', colour: 'red' }, { name: 'Design', colour: 'purple' }, { name: 'Paid', colour: 'blue' },
  ],
  lists: ['Ideas', 'Brief & Copy', 'Design', 'Review', 'Published'],
  cards: [
    {
      name: 'Tasting box for subscribers', list: 'Ideas', description: 'A small three-roast tasting box for subscribers: two single-origin bags and a card explaining each roast. Keep the packaging simple and recyclable.',
      start: '2026-12-21T09:00:00.000Z', due: '2027-01-08T12:00:00.000Z', labels: ['Launch', 'Design'], members: ['owner', 'contributor'],
      checklist: { name: 'Plan the box', items: [{ name: 'Choose the three roasts', checked: true }, { name: 'Price the box', checked: false }, { name: 'Sketch the insert card', checked: false }] },
      comments: [{ person: 'owner', body: 'Love this. Let us keep the first run to 100 boxes so we can test demand.' }],
    },
    {
      name: 'Autumn roast launch email', list: 'Brief & Copy', description: 'The first email to subscribers for the autumn roast. Warm opening, one clear offer and a single button to pre-order.',
      start: '2026-12-21T09:00:00.000Z', due: '2026-12-22T16:00:00.000Z', labels: ['Email', 'Launch'], members: ['owner', 'contributor'],
      checklist: { name: 'Before sending', items: [{ name: 'Pick the subject line', checked: true }, { name: 'Write the preview text', checked: true }, { name: 'Check the pre-order link', checked: false }, { name: 'Proofread the plain-text version', checked: false }] },
      comments: [
        { person: 'contributor', body: 'The draft is in the shared doc. I will tighten the subject line after Maya picks her favourite.' },
        { person: 'owner', body: 'The first two paragraphs are lovely. Keep the offer sentence short.' },
      ],
    },
    {
      name: 'Three-week social caption bank', list: 'Brief & Copy', description: 'Captions for the launch week and the two weeks after: two per day, one product-led and one ritual-led.',
      start: '2026-12-22T09:00:00.000Z', due: '2026-12-28T12:00:00.000Z', labels: ['Social', 'Launch'], members: ['contributor', 'manager'],
      checklist: { name: 'Caption types', items: [{ name: 'Morning ritual captions', checked: false }, { name: 'Roast profile captions', checked: false }, { name: 'Subscriber thank-you captions', checked: false }] },
      comments: [{ person: 'manager', body: 'Can we add two captions for the tasting box as well? Even before it is priced.' }],
    },
    {
      name: 'Launch key visual: Copperleaf autumn roast', list: 'Design', description: 'One square and one story visual for the autumn roast: warm mug, falling leaves and the Copperleaf wordmark.',
      start: '2026-12-21T09:00:00.000Z', due: '2026-12-25T12:00:00.000Z', labels: ['Design', 'Launch'], members: ['contributor'],
      checklist: { name: 'Visual checklist', items: [{ name: 'Choose the mug and linen colours', checked: true }, { name: 'Test the wordmark on light and dark', checked: false }, { name: 'Export square and story sizes', checked: false }] },
      comments: [{ person: 'owner', body: 'The warm mug direction is right. Keep the leaves subtle rather than illustrative.' }],
    },
    {
      name: 'Reel storyboard: morning brew ritual', list: 'Design', description: 'A 20-second vertical storyboard: kettle on, coffee blooming, mug by the window and a short tasting note.',
      start: '2026-12-23T09:00:00.000Z', due: '2027-01-04T12:00:00.000Z', labels: ['Social', 'Design'], members: ['contributor'],
      checklist: { name: 'Shots', items: [{ name: 'Kettle on the flame', checked: false }, { name: 'Bloom close-up', checked: false }, { name: 'Mug by the window', checked: false }, { name: 'Tasting note card', checked: false }] },
      comments: [{ person: 'contributor', body: 'I can shoot these all in one morning if the window light holds.' }],
    },
    {
      name: 'Landing page copy for the autumn blend', list: 'Review', description: 'Headline, three taste notes, brew guide teaser and the pre-order button copy. Ready for a final read.',
      start: '2026-12-18T09:00:00.000Z', due: '2026-12-21T12:00:00.000Z', labels: ['SEO', 'Email'], members: ['owner', 'manager'],
      checklist: { name: 'Review points', items: [{ name: 'Headline is under 60 characters', checked: true }, { name: 'Taste notes match the roaster sheet', checked: true }, { name: 'Button says Pre-order', checked: false }] },
      comments: [
        { person: 'manager', body: 'The first two sections are clear. I would move the brew guide teaser above the taste notes.' },
        { person: 'owner', body: 'Agreed on the order. Let us also say limited bags in the button line.' },
      ],
    },
    {
      name: 'Instagram teaser: first frost', list: 'Published', description: 'A single photograph of frost on a mug with a short caption teasing the autumn roast date.',
      start: '2026-12-12T09:00:00.000Z', due: '2026-12-15T12:00:00.000Z', complete: true, labels: ['Social'], members: ['contributor'],
      comments: [{ person: 'owner', body: 'Posted on time. The photo of the mug looks lovely.' }],
    },
    {
      name: 'Newsletter teaser: save the date', list: 'Published', description: 'A short subscriber note with the launch date and one line about the new roast.',
      start: '2026-12-13T09:00:00.000Z', due: '2026-12-16T12:00:00.000Z', complete: true, labels: ['Email', 'Launch'], members: ['owner'],
      comments: [{ person: 'contributor', body: 'Sent to subscribers. Opens were steady all week.' }],
    },
  ],
};

const kanbanTasks = [
  {
    key: 'running-plan', title: 'Draft the autumn roast launch plan', column: 'running', agent: 'designer',
    body: 'Turn the campaign brief into a one-page plan: offer, launch date, channels, owners and the three dates that matter most.\n\n## Notes\n- Launch date is 2 October\n- Keep the offer simple for subscribers',
    comments: [{ author: 'Maya Chen', body: 'Please keep the plan to one page so the team can scan it in the Monday meeting.' }, { author: 'Lead', body: 'I have added the channel owners and the key dates to the body.' }],
  },
  {
    key: 'triage-box', title: 'Idea: subscriber tasting box', column: 'triage', agent: 'ads',
    body: 'A small three-roast tasting box for subscribers. Explore price, packaging and whether it can ship with the October orders.',
    comments: [{ author: 'Jonah Reed', body: 'Nice idea. Let us size the first run at 100 boxes before we commit.' }],
  },
  {
    key: 'todo-newsletter', title: 'Write the October newsletter', column: 'todo', agent: 'copywriter',
    body: 'Draft the October newsletter for Copperleaf Coffee subscribers: a seasonal note, a brew tip and a link to the autumn roast.',
    comments: [{ author: 'Maya Chen', body: 'Keep it warm and under 200 words.' }],
  },
  {
    key: 'scheduled-profile', title: 'Refresh the Google Business profile', column: 'scheduled', agent: 'seo',
    body: 'Update opening hours for the holiday week and add the autumn roast to the Google Business profile. Scheduled for the quiet week after launch.',
    comments: [{ author: 'Lead', body: 'Scheduled so it does not pull focus from launch week.' }],
  },
  {
    key: 'ready-reels', title: 'Shoot three reels for the launch week', column: 'ready', agent: 'designer',
    body: 'Shoot three short vertical videos for launch week: morning brew, roast reveal and a quick tasting note. Use the storyboard on the Plan board.',
    comments: [{ author: 'Layla Haddad', body: 'The window light is best before 10am. I can bring the linen and the ceramic mug.' }],
  },
  {
    key: 'blocked-pricing', title: 'Confirm wholesale pricing for the tasting box', column: 'blocked', agent: 'ads',
    body: 'Waiting on the supplier quote for the three-roast tasting box before the Offer section of the plan can be signed off.',
    comments: [{ author: 'Maya Chen', body: 'I will chase the supplier on Monday morning.' }],
  },
  {
    key: 'review-email', title: 'Email sequence: autumn roast launch', column: 'review', agent: 'copywriter',
    body: 'Three emails for launch week: the announcement, the tasting notes and the last call for pre-orders. Ready for a final read.',
    comments: [{ author: 'Maya Chen', body: 'The first email is close. Please make the last call shorter and add the free shipping note.' }],
  },
  {
    key: 'done-menu', title: 'Publish the autumn menu page', column: 'done', agent: 'seo',
    body: 'Publish the autumn drinks menu page with tasting notes and the brew guide link.',
    comments: [{ author: 'Maya Chen', body: 'Live and looks great. Thank you.' }],
    summary: 'Published the autumn menu page with tasting notes and the brew guide link.',
  },
  {
    key: 'done-budgets', title: 'Set budgets for Q4 social ads', column: 'done', agent: 'ads',
    body: 'Set the Q4 paid social budgets by campaign and check the cost-per-lead targets with Jonah.',
    comments: [{ author: 'Jonah Reed', body: 'Budgets match the plan. Keep the brew-guide video at the front.' }],
    summary: 'Set Q4 budgets: launch campaign at EGP 4,500 a day and always-on brew guide at EGP 1,500 a day.',
  },
];

const readStatus = async () => {
  try {
    const workdir = process.env.SUPABASE_WORKDIR;
    const { stdout } = await execFileP('npx', ['--no-install', 'supabase', 'status', '-o', 'env', ...(workdir ? ['--workdir', workdir] : [])], { cwd: repoRoot, encoding: 'utf8' });
    const value = name => stdout.match(new RegExp(`^${name}="(.*)"$`, 'm'))?.[1] ?? '';
    return { apiUrl: value('API_URL'), anonKey: value('ANON_KEY'), serviceKey: value('SERVICE_ROLE_KEY'), databaseUrl: value('DB_URL') };
  } catch {
    throw new Error('Could not read the local Supabase stack. Start the app with `npm run cloud:up` first.');
  }
};

/**
 * Seed one demo Company into the local stack. Every step is idempotent. Ids in the returned summary are for tools that
 * open a seeded screen; no words of a Conversation or Team chat are stored in gtmworks's database.
 * @param {{apiUrl?:string,anonKey?:string,serviceKey?:string,databaseUrl?:string,planBoardDatabaseUrl?:string}} [options]
 */
export async function seedDemo(options = {}) {
  let status = {};
  try { status = await readStatus(); } catch (error) { if (!(options.databaseUrl ?? process.env.GTMWORKS_DATABASE_URL)) throw error; }
  const apiUrl = options.apiUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? status.apiUrl;
  const serviceKey = options.serviceKey ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? status.serviceKey;
  const anonKey = options.anonKey ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? status.anonKey;
  const databaseUrl = options.databaseUrl ?? process.env.GTMWORKS_DATABASE_URL ?? status.databaseUrl;
  if (!apiUrl || !serviceKey || !anonKey || !databaseUrl) throw new Error('The local Supabase stack did not give its address, keys and database URL.');
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= apiUrl;
  process.env.SUPABASE_SERVICE_ROLE_KEY ??= serviceKey;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= anonKey;
  process.env.WEBHOOK_ENCRYPTION_KEY ??= 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

  const service = createClient(apiUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const sql = new Client({ connectionString: databaseUrl });
  await sql.connect();
  let store = null;
  try {
    // Auth accounts and people. A fixed email per role makes each person found again on another run.
    const peopleByKey = {};
    for (const person of people) {
      const found = await sql.query('select id from auth.users where lower(email)=lower($1) limit 1', [person.email]);
      let id = found.rows[0]?.id;
      if (!id) {
        const { data, error } = await service.auth.admin.createUser({ email: person.email, password: DEMO_PASSWORD, email_confirm: true });
        if (error || !data?.user) throw new Error(`Could not create the demo account ${person.email}: ${error?.message ?? 'no user returned'}`);
        id = data.user.id;
      }
      peopleByKey[person.key] = { ...person, id };
    }

    // The Company, its people and their Roles.
    let companyRow = (await sql.query('select id from public.companies where slug=$1', [company.slug])).rows[0];
    if (!companyRow) {
      const engineRecord = (await sql.query(`select e.id from public.company_engines e
        where not exists (select 1 from public.companies c where c.engine_id=e.id) order by e.created_at,e.id limit 1`)).rows[0];
      if (!engineRecord) throw new Error('No spare Engine record is free for the demo Company; run `npm run cloud:up` or free a seeded Company first.');
      const { data, error } = await service.rpc('create_company_with_owner', {
        engine: engineRecord.id, company_name: company.name, person: peopleByKey.owner.id, person_name: peopleByKey.owner.name, language: 'en', slug: company.slug,
      });
      if (error || !data) throw new Error(`Could not create the demo Company: ${error?.message ?? 'no slug returned'}`);
      companyRow = (await sql.query('select id from public.companies where slug=$1', [company.slug])).rows[0];
    }
    const companyId = companyRow.id;
    await sql.query('update public.companies set name=$2,short_name=$3,website=$4,description=$5 where id=$1',
      [companyId, company.name, company.shortName, company.website, company.description]);
    for (const person of Object.values(peopleByKey)) {
      await sql.query(`insert into public.people(id,name,language) values($1,$2,'en')
        on conflict (id) do update set name=excluded.name,language='en'`, [person.id, person.name]);
      await sql.query(`insert into public.members(company_id,person_id,role) values($1,$2,$3)
        on conflict (company_id,person_id) do update set role=excluded.role,removed_at=null`, [companyId, person.id, person.role]);
    }

    // The Plan board Add-on turned on for the Company by its Owner, through the Owner's own route.
    const ownerClient = createClient(apiUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const signed = await ownerClient.auth.signInWithPassword({ email: peopleByKey.owner.email, password: DEMO_PASSWORD });
    if (signed.error) throw new Error(`Could not sign the demo Owner in: ${signed.error.message}`);
    const installed = await ownerClient.rpc('install_addon', { c: companyId, a: 'plan-board' });
    if (installed.error) throw new Error(`Could not turn the Plan board on: ${installed.error.message}`);
    if (installed.data !== 'on') throw new Error(`The Plan board Add-on is not installed on this stack (install_addon answered '${installed.data}'); run the seeded local stack from npm run cloud:up.`);

    const engine = await companyEngine(companyId);
    if (!engine) throw new Error('The demo Company\'s Engine record could not be read.');

    // The Company's shared Skills space and its own profile: the main Agent, Lead.
    const spaceRow = (await sql.query('select folder from public.company_shared_spaces where company_id=$1', [companyId])).rows[0];
    let folder = spaceRow?.folder;
    if (!folder) {
      const made = await makeSharedSpace(engine, companyId);
      if (made.state !== 'provided') throw new Error(`Could not make the Company's shared space (${made.state}).`);
      folder = made.folder;
      const recorded = await service.rpc('record_shared_space', { c: companyId, folder });
      if (recorded.error) throw new Error(`Could not record the Company's shared space: ${recorded.error.message}`);
    }
    const leadProfile = companyProfile(companyId);
    const profileRow = (await sql.query('select profile from public.company_profiles where company_id=$1', [companyId])).rows[0];
    if (!profileRow) {
      const made = await engine.on('default').agents.provide({ name: leadProfile, soul: leadSoul, config: profileConfig(leadProfile), shared: { folder, skills: sharedSkillNames } });
      if (made.state !== 'configured') throw new Error(`Could not make Lead's Engine profile (${made.state}).`);
      const recorded = await service.rpc('record_company_profile_made', { c: companyId, engine_profile: leadProfile });
      if (recorded.error) throw new Error(`Could not record Lead's Engine profile: ${recorded.error.message}`);
    }
    let leadAgent = (await sql.query('select id,profile from public.hermes_agents where company_id=$1 and is_default order by created_at nulls first,id limit 1', [companyId])).rows[0];
    if (!leadAgent) {
      const attached = await service.rpc('attach_company_profile', { c: companyId });
      if (attached.error) throw new Error(`Could not attach Lead to the Company: ${attached.error.message}`);
      leadAgent = (await sql.query('select id,profile from public.hermes_agents where company_id=$1 and is_default order by created_at nulls first,id limit 1', [companyId])).rows[0];
      if (!leadAgent) throw new Error('Lead was not attached to the demo Company.');
    }
    const wroteLeadAbout = await engine.on(leadProfile).agents.writeAbout({ name: leadProfile, description: leadAbout });
    if (wroteLeadAbout.state !== 'written') throw new Error(`Could not write Lead's About (${wroteLeadAbout.state}).`);

    const agentsByKey = { lead: { id: leadAgent.id, profile: leadProfile, name: 'Lead' } };
    for (const spec of agents) {
      const profile = `ag-${spec.id.replaceAll('-', '')}`;
      const existing = (await sql.query('select id from public.hermes_agents where company_id=$1 and profile=$2', [companyId, profile])).rows[0];
      if (!existing) {
        const made = await engine.on('default').agents.provide({ name: profile, soul: spec.soul, config: profileConfig(profile), shared: { folder, skills: sharedSkillNames }, displayName: spec.name });
        if (made.state !== 'configured') throw new Error(`Could not make ${spec.name}'s Engine profile (${made.state}).`);
        const adopted = await service.rpc('adopt_engine_agents', { c: companyId, profiles: [{ profile, name: spec.name, speciality: spec.about }], owner: peopleByKey.owner.id });
        if (adopted.error) throw new Error(`Could not add ${spec.name} to the Company: ${adopted.error.message}`);
      }
      const wrote = await engine.on(profile).agents.writeAbout({ name: profile, description: spec.about });
      if (wrote.state !== 'written') throw new Error(`Could not write ${spec.name}'s About (${wrote.state}).`);
      agentsByKey[spec.key] = { id: spec.id, profile, name: spec.name };
    }
    // An Administrator shows the Manager and Contributor the Agents they work with; a Viewer sees Lead alone.
    for (const person of Object.values(peopleByKey).filter(one => one.role === 'manager' || one.role === 'contributor')) {
      for (const spec of agents) {
        await sql.query('insert into public.member_agent_access(company_id,person_id,agent_id) values($1,$2,$3) on conflict do nothing', [companyId, person.id, spec.id]);
      }
    }

    // Routines on each Agent's own Engine profile. A Routine with the same name is kept, never doubled.
    let routineCount = 0;
    for (const routine of routines) {
      const target = engine.on(agentsByKey[routine.agent].profile);
      const listed = await target.routines.read();
      if (listed.state !== 'found') throw new Error(`Could not read ${agentsByKey[routine.agent].name}'s Routines (${listed.state}).`);
      if (listed.routines.some(one => one.name === routine.name)) { routineCount++; continue; }
      const made = await target.routines.create({ name: routine.name, prompt: routine.prompt, schedule: routine.schedule, timezone: routine.timezone });
      if (made.state !== 'done') throw new Error(`Could not create the Routine ${routine.name} (${made.state}).`);
      routineCount++;
    }

    // The Engine's own sessions for Team chat and the private Conversations. Imported by fixed id, so a retry skips it.
    const leadChatHeld = await engine.on(leadProfile).botChat.held();
    let teamChatState = 'imported';
    if (leadChatHeld.state === 'found') {
      teamChatState = leadChatHeld.session === teamChatSession ? 'kept' : 'kept-existing';
    } else {
      const imported = await engine.on(leadProfile).sessions.import({
        requestId: stableUuid('import:team-chat'), expectedRevision: 0,
        sessions: [{ id: teamChatSession, title: teamChat.title, source: teamChat.source, user_id: teamChat.user_id, cwd: '/opt/data', model_config: { follow_profile_config: true }, started_at: epoch(teamChat.started), messages: teamChat.messages }],
      });
      if (imported.state !== 'imported') throw new Error(`Could not import Lead's Team chat: ${JSON.stringify(imported)}`);
    }
    if (teamChatState !== 'kept-existing') {
      for (const writer of teamChat.writers) {
        await sql.query(`insert into public.team_chat_writers(company_id,agent_id,person_id,delivery_id) values($1,$2,$3,$4)
          on conflict (delivery_id) do nothing`, [companyId, leadAgent.id, peopleByKey[writer.person].id, writer.delivery]);
      }
    }
    const conversationIds = {};
    for (const chat of privateConversations) {
      const agent = agentsByKey[chat.agent];
      const held = await engine.on(agent.profile).sessions.record(chat.session);
      if (held.state === 'missing') {
        const imported = await engine.on(agent.profile).sessions.import({
          requestId: stableUuid(`import:${chat.session}`), expectedRevision: 0,
          sessions: [{ id: chat.session, title: chat.title, source: 'import', model_config: { imported_from: 'gtmworks-demo' }, started_at: epoch(chat.started), messages: chat.messages }],
        });
        if (imported.state !== 'imported') throw new Error(`Could not import the Conversation "${chat.title}": ${JSON.stringify(imported)}`);
      } else if (held.state !== 'found') {
        throw new Error(`Could not read the Engine session for "${chat.title}" (${held.state}).`);
      }
      const recorded = await service.rpc('import_engine_conversation', {
        c: companyId, person: peopleByKey[chat.person].id, conversation: chat.conversation, agent: agent.id, session: chat.session,
      });
      if (recorded.error || !recorded.data) throw new Error(`Could not give the Conversation "${chat.title}" its row: ${recorded.error?.message ?? 'no id'}`);
      conversationIds[chat.key] = recorded.data;
    }

    // The Kanban board: Tasks in every Engine workflow column, written through the Engine's own routes. The one Running
    // Task is placed first and the dispatcher asked for one tick only while the board has no demo Task running yet; the
    // fake Engine makes no model call on that tick.
    const board = engine.board;
    const workflow = await board.workflow();
    if (workflow.state !== 'found') throw new Error(`Could not read the Engine's Kanban workflow (${workflow.state}).`);
    const columnKeys = workflow.workflow.columns.map(column => column.key);
    const taskIds = {};
    const ensured = new Map();
    const ensureTask = async spec => {
      const agent = agentsByKey[spec.agent];
      const key = `copperleaf:${spec.key}`;
      const made = await board.make({ title: spec.title, body: spec.body, assignee: agent.profile, key, ...(spec.column === 'triage' ? { triage: true } : {}) });
      if (made.state !== 'made') throw new Error(`Could not make the Task "${spec.title}" (${made.state}).`);
      let card = made.card;
      ensured.set(spec.key, card.id);
      if (card.title !== spec.title || card.body !== spec.body) {
        const edited = await board.edit({ id: card.id, title: spec.title, body: spec.body });
        if (edited.state !== 'edited') throw new Error(`Could not update the Task "${spec.title}" (${edited.state}).`);
        card = edited.card ?? card;
      }
      if (card.assignee !== agent.profile) {
        const assigned = await board.assign({ id: card.id, assignee: agent.profile });
        if (assigned.state !== 'assigned') throw new Error(`Could not assign the Task "${spec.title}" (${assigned.state}).`);
        const again = await board.task(card.id);
        if (again.state === 'found') card = again.card;
      }
      if (spec.column === 'running') {
        if (card.status !== 'running') {
          const dispatched = await board.dispatch();
          if (dispatched.state !== 'asked') throw new Error(`Could not start the running Task "${spec.title}" (${dispatched.state}).`);
          const again = await board.task(card.id);
          card = again.state === 'found' ? again.card : card;
          if (card.status !== 'running') throw new Error(`The Engine did not move "${spec.title}" to Running (it is ${card.status}).`);
        }
      } else if (spec.column === 'done') {
        if (card.status !== 'done') {
          const completed = await board.complete({ id: card.id, summary: spec.summary ?? `Completed: ${spec.title}` });
          if (completed.state !== 'completed') throw new Error(`Could not complete the Task "${spec.title}" (${completed.state}).`);
        }
      } else if (card.status !== spec.column) {
        const moved = await board.edit({ id: card.id, status: spec.column });
        if (moved.state !== 'edited') throw new Error(`Could not move the Task "${spec.title}" to ${spec.column} (${moved.state}${'detail' in moved ? `: ${moved.detail}` : ''}).`);
      }
      const detail = await board.task(card.id);
      if (detail.state !== 'found') throw new Error(`Could not read the Task "${spec.title}" (${detail.state}).`);
      for (const comment of spec.comments ?? []) {
        if (detail.card.comments.some(one => one.body === comment.body)) continue;
        const added = await board.comment({ id: card.id, author: comment.author, body: comment.body });
        if (added.state !== 'commented') throw new Error(`Could not comment on the Task "${spec.title}" (${added.state}).`);
      }
      taskIds[spec.key] = card.id;
    };
    // The running Task first, so one dispatch tick starts only it; every other Task is made after the tick.
    const running = kanbanTasks.filter(spec => spec.column === 'running');
    const rest = kanbanTasks.filter(spec => spec.column !== 'running');
    for (const spec of running) await ensureTask(spec);
    for (const spec of rest) await ensureTask(spec);
    const boardRead = await board.read();
    if (boardRead.state !== 'found') throw new Error(`Could not verify the Kanban board (${boardRead.state}).`);
    for (const column of columnKeys) {
      if (!boardRead.cards.some(card => card.status === column)) throw new Error(`The Kanban board has no Task in the ${column} column.`);
    }

    // The Plan board Add-on's own board, lists, cards, labels, checklists and comments. The Asker is the Owner; every
    // write is the Add-on's own store, and a rerun finds every list, card and comment by its fixed name or request key.
    const parsedDb = new URL(databaseUrl);
    const planBoardUrl = options.planBoardDatabaseUrl ?? process.env.PLAN_BOARD_DATABASE_URL ?? `postgresql://plan_board:plan-board-local@${parsedDb.host}${parsedDb.pathname}`;
    store = boardStore(planBoardUrl);
    const byOwner = { person: peopleByKey.owner.id, company: companyId, role: 'owner' };
    const asker = key => ({ person: peopleByKey[key].id, company: companyId, role: peopleByKey[key].role });
    let boardList = await store.boards(byOwner);
    let campaign = boardList.find(one => one.name === planBoard.name);
    if (!campaign) campaign = await store.make(byOwner, planBoard.name, 'company');
    let contents = await store.contents(byOwner, campaign.id);
    // The team is on the board as Members (and the Viewer as an Observer), so their comments are theirs to write.
    const boardMembers = { manager: 'member', contributor: 'member', viewer: 'observer' };
    const onBoard = await store.members(byOwner, campaign.id);
    for (const [key, role] of Object.entries(boardMembers)) {
      if (onBoard.members.some(one => one.id === peopleByKey[key].id)) continue;
      await store.addMember(byOwner, campaign.id, { person: peopleByKey[key].id, role });
    }
    // Name the six first labels a new board carries in its first six colours.
    for (const label of planBoard.labels) {
      if (contents.labels.some(one => one.name === label.name)) continue;
      const unnamed = contents.labels.find(one => !one.name && one.colour === label.colour) ?? contents.labels.find(one => !one.name);
      if (unnamed) await store.changeLabel(byOwner, unnamed.id, { name: label.name });
      else await store.makeLabel(byOwner, campaign.id, { name: label.name, colour: label.colour });
      contents = await store.contents(byOwner, campaign.id);
    }
    for (const name of planBoard.lists) {
      if (contents.lists.some(one => one.name === name)) continue;
      await store.addList(byOwner, campaign.id, { name });
      contents = await store.contents(byOwner, campaign.id);
    }
    const labelId = name => contents.labels.find(one => one.name === name)?.id ?? null;
    const listId = name => contents.lists.find(one => one.name === name)?.id ?? null;
    for (const spec of planBoard.cards) {
      const list = listId(spec.list);
      if (!list) throw new Error(`The Plan board list "${spec.list}" is missing.`);
      let card = contents.lists.flatMap(one => one.cards).find(one => one.name === spec.name);
      if (!card) {
        const added = await store.addCard(byOwner, list, { name: spec.name });
        card = { ...added };
        contents = await store.contents(byOwner, campaign.id);
        card = contents.lists.flatMap(one => one.cards).find(one => one.id === card.id) ?? card;
      }
      if (card.description !== spec.description) await store.changeCard(byOwner, card.id, { description: spec.description });
      if (card.start !== spec.start || card.due !== spec.due) {
        await store.changeCard(byOwner, card.id, { dates: { start: spec.start, due: spec.due, repeat: null, reminder: null } });
      }
      if (spec.complete && !card.complete) await store.changeCard(byOwner, card.id, { complete: true, due: spec.due });
      for (const name of spec.labels ?? []) {
        const label = labelId(name);
        if (label && !card.labels.includes(label)) await store.addCardLabel(byOwner, card.id, { label });
      }
      for (const key of spec.members ?? []) {
        if (!card.members.includes(peopleByKey[key].id)) await store.addCardMember(byOwner, card.id, { person: peopleByKey[key].id });
      }
      if (spec.checklist) {
        let checklist = card.checklists?.find(one => one.name === spec.checklist.name);
        if (!checklist) {
          const added = await store.addChecklist(byOwner, card.id, { name: spec.checklist.name });
          checklist = { id: added.made.id, name: spec.checklist.name, items: [] };
        }
        for (const item of spec.checklist.items) {
          let held = checklist.items?.find(one => one.name === item.name);
          if (!held) {
            const added = await store.addItem(byOwner, checklist.id, { name: item.name });
            held = { id: added.made.id, name: item.name, checked: false };
            checklist.items = [...(checklist.items ?? []), held];
          }
          if (Boolean(held.checked) !== Boolean(item.checked)) await store.changeItem(byOwner, held.id, { checked: Boolean(item.checked) });
        }
      }
      for (const comment of spec.comments ?? []) {
        const written = await store.addComment(asker(comment.person), card.id, { body: comment.body, request: stableUuid(`plan-comment:${spec.name}:${comment.person}:${comment.body}`) });
        if (!written?.id) throw new Error(`Could not comment on the Plan card "${spec.name}".`);
      }
      contents = await store.contents(byOwner, campaign.id);
    }
    const studio = await seedStudio(sql, { company: companyId, people: peopleByKey, agents: agentsByKey });
    await seedResults(sql, { company: companyId, people: peopleByKey, agents: agentsByKey });
    const cardCount = contents.lists.reduce((total, list) => total + list.cards.length, 0);

    return {
      company: { id: companyId, slug: company.slug, name: company.name },
      people: Object.fromEntries(people.map(person => [person.key, { id: peopleByKey[person.key].id, email: person.email, name: person.name, role: person.role }])),
      password: DEMO_PASSWORD,
      agents: agentsByKey,
      leadProfile,
      planBoard: { id: campaign.id, name: campaign.name, lists: contents.lists.length, cards: cardCount },
      kanban: { tasks: Object.keys(taskIds).length, columns: Object.fromEntries(columnKeys.map(column => [column, boardRead.cards.filter(card => card.status === column).length])) },
      routines: routineCount,
      studio,
      conversations: privateConversations.map(chat => ({ key: chat.key, id: conversationIds[chat.key], session: chat.session, agent: chat.agent })),
      teamChat: { session: teamChatSession, state: teamChatState, messages: teamChat.messages.length },
    };
  } finally {
    await store?.end().catch(() => {});
    await sql.end().catch(() => {});
  }
}

// `npm run demo:seed`: print where to sign in and what the demo Company holds.
if (process.argv[1] && resolve(process.argv[1]) === resolve('scripts/demo-seed.mjs')) {
  seedDemo().then(summary => {
    const lines = [
      `${summary.company.name} is seeded at /c/${summary.company.slug}`,
      `Sign in as ${summary.people.owner.email} / ${summary.password} (also ${summary.people.manager.email}, ${summary.people.contributor.email} and ${summary.people.viewer.email})`,
      `Agents: ${Object.values(summary.agents).map(agent => agent.name).join(', ')}`,
      `Plan board: ${summary.planBoard.lists} lists, ${summary.planBoard.cards} cards; Kanban: ${summary.kanban.tasks} Tasks in ${Object.keys(summary.kanban.columns).length} columns; Studio: ${summary.studio.posts} posts; Routines: ${summary.routines}; Conversations: ${summary.conversations.length}; Team chat: ${summary.teamChat.messages} messages`,
    ];
    process.stdout.write(`${lines.join('\n')}\n`);
  }).catch(error => { console.error(`demo:seed failed: ${error?.stack || error}`); process.exitCode = 1; });
}
