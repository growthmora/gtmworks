import { test, expect, type Page } from './fresh-seed';
import { signIn, openNavigation } from './sign-in';
import { idle } from './navigation-measure';
import { asAdmin } from './slow-reads';
import { laneHermes } from './lane-hermes';
import { profileConfig } from '../lib/agent-toolsets.mjs';
import { expectDarkContrast, expectQuietContrast, type QuietCheck } from './contrast';

// Text contrast on the key screens, measured from the styles the browser draws with, never from a picture (#805): every
// visible text run keeps 4.5:1 in the one dark theme (ADR 0070) at 1440 and 390, and the quiet labels of Home and
// the board keep 4.5:1 and stay weaker than the body text (the old board's Card page, with its comment
// placeholder, and Home's old charts left with the old board, #846). These checks and the screens' states
// were the visual lane's (#257); the lane went, and contrast checks never go away (#218). First run's form is measured in
// first-run.spec.ts, which owns the empty install.
const pqLearning = '10000000-0000-0000-0000-000000000001';
const omar = '20000000-0000-0000-0000-000000000001';

// The states the seed does not hold, written as the database's administrator with triggers off (their rows are
// append-only) and taken away after each screen. Every time is fixed, so no screen depends on the day it is read.
const busy = (n: number) => `69100000-0000-0000-0000-00000000000${n}`;
const routine = (n: number) => `69300000-0000-0000-0000-00000000000${n}`;
const ownProfile = (agent: string) => `ag-${agent.replaceAll('-', '')}`;
const companyProfile = `co-${pqLearning.replaceAll('-', '')}`;
// A screen's Agents are written with triggers off, so none is given its look as a made Agent is (#696): each is given it
// here, as the trigger would, so every screen draws the Agents in their own looks, never the plain look of one with none.
const givenLooks = `select public.give_agent_look(a.company_id,a.id,a.is_default,a.template) from public.hermes_agents a
  where not exists(select 1 from public.agent_looks l where l.agent_id=a.id) order by a.created_at,a.id;`;
// A Routine as the fake Engine keeps it (#31): no zone of its own, so it reads in UTC, and its next and last runs are
// tomorrow and yesterday at fixed hours of the server's own clock, which draws the page.
const day = (offset: number, hour: number) => `${new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10)}T${String(hour).padStart(2, '0')}:00:00.000Z`;
const routineJob = (id: string, name: string, expr: string, extra: object = {}) => ({ id, name, prompt: name, skills: [], skill: null, schedule: { kind: 'cron', expr, display: expr },
  schedule_display: expr, repeat: { times: null, completed: 0 }, enabled: true, state: 'scheduled', paused_at: null, created_at: '2026-06-01T08:00:00Z', next_run_at: day(1, Number(expr.split(' ')[1]) || 9),
  last_run_at: null, last_status: null, last_error: null, deliver: 'local', origin: null, ...extra });
const standing = (n: number) => `69400000-0000-0000-0000-00000000000${n}`;
const screenStates: Record<string, { set: string, unset: string, engine?: (fake: Awaited<ReturnType<typeof laneHermes>>) => void }> = {
  // Recurring tasks (#31): Lead's morning brief and two of Meta Ads's Routines, one switched off, on their own profiles.
  routines: {
    set: `      insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
       ('${routine(1)}','${pqLearning}','${routine(3)}','Lead',true,'${companyProfile}'),
       ('${routine(2)}','${pqLearning}','${routine(4)}','Meta Ads',false,'${ownProfile(routine(2))}');
      insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${companyProfile}',true from public.companies where id='${pqLearning}'
       on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
      insert into public.company_profile_keepers(company_id,agent_id) values ('${pqLearning}','${routine(1)}') on conflict (company_id) do update set agent_id=excluded.agent_id;
      insert into public.agent_profiles(agent_id,company_id) values ('${routine(2)}','${pqLearning}');`,
    unset: `delete from public.agent_profiles where agent_id='${routine(2)}';
      delete from public.company_profile_keepers where agent_id='${routine(1)}';
      delete from public.hermes_agents where id in ('${routine(1)}','${routine(2)}');`,
    engine: fake => {
      for (const name of [companyProfile, ownProfile(routine(2))]) fake.settings.profiles.set(name, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: profileConfig(name), credentials: {} });
      fake.settings.cron.set(companyProfile, [routineJob('aa00000000a1', 'Morning summary for the team', '0 8 * * *', { last_run_at: day(-1, 8), last_status: 'ok' })]);
      fake.settings.cron.set(ownProfile(routine(2)), [routineJob('bb00000000b1', 'Send me the ads summary', '0 9 * * *', { last_run_at: day(-1, 9), last_status: 'ok' }),
        routineJob('bb00000000b2', 'Stop any ad whose lead costs more than 45 EGP', '0 16 * * 4', { enabled: false, state: 'paused', next_run_at: null })]);
    },
  },
  // Omar's chat with Meta Ads, the Agent Lead made for him (#21), with its details open beside it.
  'agent-details': {
    set: `      insert into public.hermes_agents(id,company_id,connection_id,name,is_default,created_at,requested_by,apps,requester_opened_at,profile) values
       ('${busy(4)}','${pqLearning}','${busy(1)}','Lead',true,null,null,null,null,'visual-busy-lead'),
       ('${busy(5)}','${pqLearning}','${busy(2)}','Meta Ads',false,'2026-06-10T09:01:00Z','${omar}',array['Meta Ads Manager'],'2026-06-10T09:05:00Z','visual-busy-ads');
      insert into public.conversations(id,company_id,person_id,agent_id,agent_name,created_at) values ('${busy(8)}','${pqLearning}','${omar}','${busy(4)}','Lead','2026-06-10T09:00:00Z');
      insert into public.conversations(id,company_id,person_id,agent_id,agent_name,created_at,hermes_session_id,last_message_at) values
       ('${busy(6)}','${pqLearning}','${omar}','${busy(5)}','Meta Ads','2026-06-12T09:00:00Z','gtmworks-${busy(6)}','2026-06-15T11:55:00Z');
      insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at) values
       ('${pqLearning}','${omar}','person','Omar','agent','${busy(5)}','agent_added','{"agent_name":"Meta Ads"}','hermes_agent_audit',691001,'2026-06-15T11:00:00Z'),
       ('${pqLearning}','${omar}','person','Omar','agent','${busy(5)}','agent_changed','{"agent_name":"Meta Ads"}','hermes_agent_audit',691002,'2026-06-15T10:00:00Z');`,
    unset: `delete from public.company_log where agent_id='${busy(5)}';
      delete from public.conversations where id in ('${busy(6)}','${busy(8)}');
      delete from public.hermes_agents where id in ('${busy(4)}','${busy(5)}');`,
  },
  // Meta Ads's page in Settings: after Tools the one standing permission Omar gave it (#166), Always allow on the Meta Ads
  // app's create_campaign, kept in Meta Ads's own profile in the Engine. No Conversation has a Turn open, so both Agents
  // are idle (#572, #641). The proposal that waited here left with the request queues (#930).
  'settings-standing': {
    set: `      insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
       ('${standing(1)}','${pqLearning}','${standing(5)}','Lead',true,'visual-standing-lead'),
       ('${standing(2)}','${pqLearning}','${standing(6)}','Meta Ads',false,'ag-${standing(2).replaceAll('-', '')}');
      insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${standing(2)}','${pqLearning}',true);
      insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${pqLearning}','co-${pqLearning.replaceAll('-', '')}',true)
       on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
      insert into public.company_profile_keepers(company_id,agent_id) values ('${pqLearning}','${standing(1)}') on conflict (company_id) do update set agent_id=excluded.agent_id;`,
    unset: `delete from public.agent_profiles where agent_id='${standing(2)}';
      delete from public.company_profile_keepers where agent_id='${standing(1)}';
      delete from public.hermes_agents where id in ('${standing(1)}','${standing(2)}');`,
    engine: fake => { fake.settings.profiles.set(`ag-${standing(2).replaceAll('-', '')}`, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: { command_allowlist: ['mcp:meta-ads/create_campaign'] }, credentials: {} }); },
  },
};

// `phoneQuiet`: quiet labels drawn only on a phone (#3701: the drawer's foot holds the person, whom a computer's rail
// names on its You button).
type Screen = { name: string, path: string, ready: string, press?: string, state?: string, quiet?: QuietCheck[], phoneQuiet?: QuietCheck[] };
const screens: Screen[] = [
  { name: 'home', path: '/c/pq-learning/home', ready: '.home-dashboard', state: 'agent-details', quiet: [['sidebar heading', '.sidebar .sb-label']], phoneQuiet: [['account role', '.sidebar .me__role']] },
  { name: 'board', path: '/c/pq-learning/work/kanban', ready: '.board' },
  { name: 'chat', path: '/c/pq-learning/chat', ready: '.chat' },
  { name: 'agents', path: '/c/pq-learning/agents', ready: '.ag-tile', state: 'routines' },
  { name: 'agent-details', path: `/c/pq-learning/chat/${busy(5)}`, ready: '.chat', state: 'agent-details' },
  { name: 'members', path: '/c/pq-learning/settings?section=members', ready: '.ta-member', press: '.ta-open' },
  { name: 'numbers', path: '/c/pq-learning/numbers', ready: '.numbers-page' },
  { name: 'approvals', path: '/c/pq-learning/approvals', ready: '.waiting-view' },
  { name: 'routines', path: '/c/pq-learning/settings?section=routines', ready: '.rt-row', state: 'routines' },
  { name: 'settings-standing', path: `/c/pq-learning/agents/${standing(2)}/tools`, ready: '.sp-row', state: 'settings-standing' },
];
for (const screen of screens) if (screen.state && !screenStates[screen.state]) throw new Error(`${screen.name}: no state "${screen.state}"`);
const widths = [1440, 390];

async function open(page: Page, path: string, ready: string) {
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator(ready).first()).toBeVisible();
  await idle(page);
}

test('every key screen keeps its text at 4.5:1 in the dark theme, and its quiet labels weaker than the body', async ({ page }) => {
  test.setTimeout(300000);
  await signIn(page, 'omar@example.com', '/c/pq-learning/home');
  for (const screen of screens) {
    await test.step(screen.name, async () => {
      // A screen whose data the seed does not hold writes it first, and one whose data the Engine holds reads it from a
      // fake Engine made for this screen alone.
      const state = screen.state ? screenStates[screen.state] : undefined;
      if (state) { await asAdmin(state.unset); await asAdmin(state.set); await asAdmin(givenLooks); }
      const engine = state?.engine ? await laneHermes() : null;
      if (engine) state!.engine!(engine);
      try {
        for (const width of widths) {
          await page.setViewportSize({ width, height: 900 });
          await open(page, screen.path, screen.ready);
          // What a row holds until it is opened (#4465) is read too.
          if (screen.press) { await page.locator(screen.press).first().click(); await expect(page.locator(screen.press).first()).toHaveAttribute('aria-expanded', 'true'); await idle(page); }
          await expectDarkContrast(page);
          const quiet = [...screen.quiet ?? [], ...width < 768 ? screen.phoneQuiet ?? [] : []];
          if (!quiet.length) continue;
          if (quiet.some(([, selector]) => selector.startsWith('.sidebar'))) await openNavigation(page);
          await expectQuietContrast(page, quiet);
        }
      } finally {
        await engine?.close();
        if (state) await asAdmin(state.unset);
      }
    });
  }
});

test('the sign-in page keeps its text at 4.5:1 in the dark theme at 1440 and 390', async ({ page }) => {
  for (const width of widths) {
    await test.step(`${width}`, async () => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/sign-in');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.locator('input[name=email]')).toBeVisible();
      await idle(page);
      await expectDarkContrast(page);
    });
  }
});
