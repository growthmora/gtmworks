/* gtmworks · round 4 · the Agents' data: what each Agent knows, does on a schedule, may use and has learned.
   Plain data only; app/agents.js and app/agent-parts.js draw it. Company Roles (AGENTS-HERMES.md): Viewer < Contributor < Manager < Administrator. */
(function () {
  const GW = window.GW;

  /* "View as" maps to a Company Role; Omar is also the install owner */
  GW.crole = () => ({ admin: 'Administrator', manager: 'Manager', member: 'Contributor', observer: 'Viewer' }[GW.role] || 'Viewer');
  const RANK = { Viewer: 0, Contributor: 1, Manager: 2, Administrator: 3 };
  GW.atLeast = r => RANK[GW.crole()] >= RANK[{ viewer: 'Viewer', writer: 'Contributor', contributor: 'Contributor', manager: 'Manager', admin: 'Administrator' }[r] || r];
  GW.installOwner = () => GW.me === 'omar';
  GW.roleNote = need => need === 'admin' ? 'Administrators change this.' : need === 'manager' ? 'Administrators and Managers change this.' : 'Contributors and up change this.';

  /* every Agent's own record */
  const extra = {
    lead: { about: 'Runs the team: plans the work, hands tasks to the other Agents and answers you.', made: null, look: { shape: 'circle', colour: 'indigo', temper: 'organised', auto: true }, model: 'claude-sonnet-4.5', effort: 'medium', voice: 'en-US-AvaNeural', speed: 1, tz: 'Africa/Cairo', personality: 'helpful' },
    copy: { about: 'Writes emails, posts and landing pages in the PQ Learning voice.', made: 'Made by Lead at Mona’s request · Nov 3', look: { shape: 'squircle', colour: 'sky', temper: 'warm', auto: false }, model: 'claude-sonnet-4.5', effort: 'low', voice: 'en-US-AndrewNeural', speed: 1.1, tz: 'Africa/Cairo', personality: 'creative' },
    ads: { about: 'Runs Meta and Google ads, watches spend and reports what works.', made: 'Made by Lead at Omar’s request · Oct 21', look: { shape: 'circle', colour: 'rose', temper: 'energetic', auto: false }, model: 'gpt-5', effort: 'high', voice: 'en-GB-SoniaNeural', speed: 1, tz: 'Africa/Cairo', personality: 'concise' },
    seo: { about: 'Writes blog articles that rank, from keyword to published draft.', made: 'Made by Lead at Karim’s request · Nov 12', look: { shape: 'blob', colour: 'teal', temper: 'patient', auto: false }, model: 'claude-sonnet-4.5', effort: 'medium', voice: 'en-US-EmmaNeural', speed: 1, tz: 'Africa/Cairo', personality: 'teacher' }
  };
  GW.agents.forEach(a => Object.assign(a, extra[a.id], { paused: false, screen: a.id === 'ads' ? 'awake' : 'asleep' }));

  GW.LOOK = {
    shapes: [['circle', 'Circle'], ['squircle', 'Squircle'], ['blob', 'Soft blob']],
    colours: [['indigo', 'Indigo'], ['violet', 'Violet'], ['sky', 'Sky'], ['teal', 'Teal'], ['jade', 'Jade'], ['rose', 'Rose'], ['dusk', 'Dusk'], ['slate', 'Slate']],
    tempers: [['calm', 'Calm', 'Breathes slowly, blinks rarely.'], ['energetic', 'Energetic', 'Bounces when it starts work.'], ['warm', 'Warm', 'Leans toward you when you write.'], ['dreamy', 'Dreamy', 'Drifts and looks around.'], ['organised', 'Organised', 'Holds still, blinks on the beat.'], ['patient', 'Patient', 'Waits with a slow nod.']]
  };
  GW.EFFORT = [['none', 'None'], ['minimal', 'Minimal'], ['low', 'Low'], ['medium', 'Medium (default)'], ['high', 'High'], ['xhigh', 'Extra high'], ['max', 'Max'], ['ultra', 'Ultra']];
  GW.PERSONALITIES = [['helpful', 'Helpful', 'Friendly and clear; the Engine’s default.'], ['concise', 'Concise', 'Short answers, numbers first.'], ['teacher', 'Teacher', 'Explains the why with an example.'], ['creative', 'Creative', 'Tries bolder ideas and phrasing.'], ['technical', 'Technical', 'Precise terms and steps.'], ['kawaii', 'Playful', 'Light and cheerful.']];

  /* memory: MEMORY.md notes and USER.md notes about people */
  GW.memory = {
    lead: { notes: [
      { id: 'n1', t: 'Omar approves budgets over EGP 20,000; Mona approves copy.', when: 'Dec 14' },
      { id: 'n2', t: 'Content Calendar is the source of truth for what ships; Published means done.', when: 'Dec 11' },
      { id: 'n3', t: 'Ask Copywriter for English copy, SEO Writer for articles, Ads Analyst for anything with spend.', when: 'Dec 2' },
      { id: 'n4', t: 'Before the year-end push, remind the team on the 20th that early-bird prices end.', when: 'Nov 30' },
      { id: 'n5', t: 'From the shared memory before each Agent had its own: the brand is PQ Learning, Egyptian accountants are the audience.', when: 'Oct 1', legacy: true }
    ], people: [
      { id: 'u1', who: 'omar', t: 'Prefers numbers before words, and Egyptian Arabic in chat.', when: 'Dec 9' },
      { id: 'u2', who: 'mona', t: 'Reviews copy in the evening; wants drafts by 4 PM.', when: 'Dec 3' },
      { id: 'u3', who: 'karim', t: 'Owns course photos; sends them as a zip.', when: 'Nov 28' }
    ], on: true, peopleOn: true, limit: 2200, peopleLimit: 1375, nudge: 10, provider: 'builtin' },
    copy: { notes: [
      { id: 'n1', t: 'Subject lines under 45 characters; one emoji at most.', when: 'Dec 15' },
      { id: 'n2', t: 'The early-bird price ends on the 20th; say it in the first line.', when: 'Dec 15' },
      { id: 'n3', t: 'Banned claim: “guaranteed job”.', when: 'Nov 20' }
    ], people: [{ id: 'u1', who: 'mona', t: 'Likes three options to pick from, not one.', when: 'Dec 1' }], on: true, peopleOn: true, limit: 2200, peopleLimit: 1375, nudge: 10, provider: 'builtin' },
    ads: { notes: [{ id: 'n1', t: 'Meta ads: keep 60 / 40 between reels and carousels unless CPA moves 15 %.', when: 'Dec 16' }, { id: 'n2', t: 'Google Ads account still waits for Omar’s sign-in.', when: 'Dec 16' }], people: [], on: true, peopleOn: false, limit: 2200, peopleLimit: 1375, nudge: 15, provider: 'builtin' },
    seo: { notes: [], people: [], on: true, peopleOn: true, limit: 2200, peopleLimit: 1375, nudge: 10, provider: 'builtin' }
  };
  GW.MEMORY_PROVIDERS = [
    ['builtin', 'Built-in only', 'Notes and what it knows about people, in the Agent’s own files. Always on.', []],
    ['hindsight', 'Hindsight', 'Long-term memory that recalls by meaning across months of work.', ['Server address', 'API key', 'Memory bank']],
    ['honcho', 'Honcho', 'Builds a picture of each person from every conversation.', ['Workspace', 'API key']],
    ['mem0', 'mem0', 'Stores facts and recalls the relevant ones before each reply.', ['API key', 'Organisation']],
    ['supermemory', 'Supermemory', 'A searchable memory of documents, links and chats.', ['API key']]
  ];

  /* routines: every schedule Hermes has */
  GW.routines = [
    { id: 'rt1', agent: 'lead', name: 'Morning plan', what: 'Read the Content Calendar and tell the team what ships today and what is late.', sched: { kind: 'daily', time: '08:30' }, on: true, last: 'Today 8:30 AM', ok: true, result: 'Two cards ship today: “VAT deadlines reel” and the newsletter. One is late: “December course launch email” (due Dec 16).', deliver: { to: 'team' }, fail: { to: 'private' }, effort: 'low', model: '', skills: [], tools: ['web', 'kanban'], dir: '', catchUp: true, grace: 30 },
    { id: 'rt2', agent: 'ads', name: 'Spend watch', what: 'Check Meta ads spend; wake me only if CPA rises 15 %.', sched: { kind: 'watch', url: 'https://ads.meta.com/insights/export.csv', every: 60, only: 'changed' }, on: true, last: 'Today 11:00 AM', ok: true, result: 'Nothing changed enough to wake Ads Analyst. Checked 6 times today.', deliver: { to: 'private' }, fail: { to: 'private' }, effort: 'minimal', model: '', skills: [], tools: ['web'], dir: '', catchUp: false, grace: 0, noAgent: false },
    { id: 'rt3', agent: 'copy', name: 'Newsletter draft', what: 'Draft the Thursday newsletter from this week’s Published cards.', sched: { kind: 'weekly', day: 'Wed', time: '16:00' }, on: true, last: 'Dec 10 4:00 PM', ok: false, result: 'Didn’t finish: the Library folder “newsletter” was missing.', deliver: { to: 'card', list: 'l4' }, fail: { to: 'email', email: 'mona@pqlearn.example' }, effort: 'medium', model: '', skills: ['brand-voice'], tools: ['files'], dir: 'newsletter', catchUp: true, grace: 120 },
    { id: 'rt4', agent: 'seo', name: 'Early-bird reminder', what: 'Remind the team that early-bird prices end tonight.', sched: { kind: 'once', date: '2026-12-20', time: '09:00' }, on: true, last: 'Never', ok: true, result: '', deliver: { to: 'team' }, fail: { to: 'private' }, effort: 'minimal', model: '', skills: [], tools: [], dir: '', catchUp: true, grace: 60 },
    { id: 'rt5', agent: 'lead', name: 'Month-end numbers', what: 'Summarise the month’s published posts and ad spend, after “Spend watch” runs.', sched: { kind: 'chain', after: 'rt2' }, on: false, last: 'Nov 30 6:00 PM', ok: true, result: 'November: 31 posts, EGP 48,200 ad spend, CPA EGP 63.', deliver: { to: 'email', email: 'omar@pqlearn.example' }, fail: { to: 'private' }, effort: 'high', model: 'gpt-5', skills: [], tools: [], dir: '', catchUp: true, grace: 0 }
  ];
  GW.SCHED_KINDS = [['hourly', 'Every hour'], ['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month'], ['once', 'Once'], ['repeat', 'Repeat a number of times'], ['watch', 'Watch a web address or script'], ['script', 'Run a script only (no Agent)'], ['chain', 'After another routine'], ['loop', 'In a chat, every few minutes']];
  GW.BLUEPRINTS = [['Daily standup', 'Every weekday at 9:00, read the board and post who is on what.'], ['Weekly report', 'Every Friday at 16:00, summarise what shipped and what slipped.'], ['Price watch', 'Watch a competitor’s pricing page and wake me when it changes.'], ['Inbox zero', 'Every hour, sort new form leads into the right list.']];
  GW.TOOLSETS = ['web', 'search', 'vision', 'image', 'video', 'terminal', 'files', 'code', 'memory', 'skills', 'kanban', 'clarify', 'delegate', 'session_search', 'todo', 'cron', 'x_search', 'computer_use', 'mcp'];

  /* tools, permissions, policy */
  GW.agentTools = {
    lead: [['Google Drive', 'Connected'], ['Gmail', 'Waits for a sign-in'], ['Notion', 'Connected'], ['HubSpot', 'Not connected']],
    copy: [['Google Drive', 'Connected'], ['Canva', 'Needs attention'], ['Buffer', 'Turned off for it']],
    ads: [['Meta Ads', 'Connected'], ['Google Ads', 'Waits for a sign-in'], ['Google Sheets', 'Couldn’t check']],
    seo: [['WordPress', 'Connected'], ['Google Search Console', 'Checking…']]
  };
  GW.permissions = {
    lead: [{ id: 'p1', what: 'Post in the Team chat without asking', by: 'omar', when: 'Nov 4' }, { id: 'p2', what: 'Move cards on Content Calendar', by: 'mona', when: 'Dec 1' }],
    copy: [{ id: 'p1', what: 'Run “npm run build” in the work sandbox', by: 'omar', when: 'Dec 8' }],
    ads: [{ id: 'p1', what: 'Change a Meta ad’s daily budget up to EGP 2,000', by: 'omar', when: 'Dec 12' }],
    seo: []
  };
  GW.policy = { lead: { mode: 'smart', deny: ['rm -rf', 'git push --force', 'DROP TABLE'], cron: 'skip', breaker: 3 }, copy: { mode: 'ask', deny: ['rm -rf'], cron: 'skip', breaker: 3 }, ads: { mode: 'smart', deny: ['rm -rf'], cron: 'wait', breaker: 2 }, seo: { mode: 'ask', deny: [], cron: 'skip', breaker: 3 } };
  GW.webhooks = { lead: [{ id: 'w1', name: 'New lead from the website form', url: 'https://engine.pqlearn.example/hooks/lead/9f3k2', events: 'form.submitted', prompt: 'A new lead arrived: {{payload.name}}, {{payload.course}}. Add it to Triage and greet them.', deliver: 'team', last: 'Today 10:12 AM' }], copy: [], ads: [{ id: 'w1', name: 'n8n: daily spend export', url: 'https://engine.pqlearn.example/hooks/ads/x81q', events: 'export.ready', prompt: 'Read the attached spend export and flag anything odd.', deliver: 'private', last: 'Yesterday 7:00 AM' }], seo: [] };
  GW.vault = [{ site: 'wordpress.pqlearn.example', user: 'seo-writer', agent: 'seo', added: 'Nov 12' }, { site: 'business.facebook.com', user: 'ads@pqlearn.example', agent: 'ads', added: 'Oct 21' }];

  /* conversations: gauges and checkpoints */
  GW.agentConvos = {
    lead: [{ id: 'c1', t: 'Q1 content plan', ctx: 148000, max: 200000, tin: 512000, tout: 38400, cost: 2.31, model: 'claude-sonnet-4.5' }, { id: 'c4', t: 'December newsletter outline', ctx: 41000, max: 200000, tin: 96000, tout: 8800, cost: 0.44, model: 'claude-sonnet-4.5' }],
    copy: [{ id: 'c3', t: 'Rewrite the course landing page', ctx: 176000, max: 200000, tin: 734000, tout: 61200, cost: 3.12, model: 'claude-sonnet-4.5' }],
    ads: [{ id: 'c2', t: 'Meta ads budget split', ctx: 62000, max: 400000, tin: 210000, tout: 14000, cost: 1.08, model: 'gpt-5' }],
    seo: []
  };
  GW.checkpoints = {
    copy: [{ id: 'k1', when: 'Today 9:40 AM', files: ['landing/index.html', 'landing/pricing.md'], convo: 'Rewrite the course landing page', note: 'Before changing the hero and the price block' }, { id: 'k2', when: 'Today 9:15 AM', files: ['landing/index.html'], convo: 'Rewrite the course landing page', note: 'Before the first draft' }],
    lead: [{ id: 'k1', when: 'Mon 4:02 PM', files: ['plans/q1.md'], convo: 'Q1 content plan', note: 'Before restructuring the plan by month' }],
    ads: [], seo: []
  };

  /* learning: the journey of each Agent */
  GW.learning = {
    lead: [{ id: 'l1', kind: 'skill-new', t: 'Made the skill “triage-board”: sort new cards into lists by label.', when: 'Dec 15', undo: true }, { id: 'l2', kind: 'note', t: 'Saved a note: Omar approves budgets over EGP 20,000.', when: 'Dec 14' }, { id: 'l3', kind: 'curator', t: 'The curator archived “old-weekly-report”: unused for 45 days.', when: 'Dec 13', undo: true }, { id: 'l4', kind: 'skill-change', t: 'Improved “weekly-report”: added the overdue section.', when: 'Dec 10', undo: true }],
    copy: [{ id: 'l1', kind: 'skill-change', t: 'Improved “brand-voice”: subject lines under 45 characters.', when: 'Dec 15', undo: true }, { id: 'l2', kind: 'note', t: 'Saved a note: the early-bird price ends on the 20th.', when: 'Dec 15' }],
    ads: [{ id: 'l1', kind: 'skill-new', t: 'Made the skill “meta-cpa-check”.', when: 'Dec 12', undo: true }],
    seo: []
  };
  GW.skills = {
    lead: [['triage-board', true, true], ['weekly-report', true, true], ['brand-voice', true, false], ['plan-board', true, false], ['company-knowledge', true, false]],
    copy: [['brand-voice', true, true], ['email-subjects', true, true], ['landing-copy', true, false]],
    ads: [['meta-cpa-check', true, true], ['google-ads-setup', false, false]],
    seo: [['keyword-brief', true, false], ['wordpress-publish', true, false]]
  };
  GW.bundles = [['Content team', 'brand-voice, email-subjects, landing-copy'], ['Ads', 'meta-cpa-check, google-ads-setup']];
  GW.curator = { on: true, time: '03:00', last: 'Today 3:00 AM', pinned: ['brand-voice'] };

  GW.agentTasks = { lead: [['Triage', 'Plan Q1 themes'], ['In progress', 'Brief Copywriter on the launch email']], copy: [['In progress', 'Rewrite the course landing page'], ['Review', 'December course launch email']], ads: [['Blocked', 'Connect the Google Ads account'], ['In progress', 'Meta ads budget split']], seo: [] };
  GW.agentFiles = { lead: ['plans/q1.md', 'plans/december.md'], copy: ['landing/index.html', 'landing/pricing.md', 'emails/launch-v3.md'], ads: ['reports/cpa-week-50.csv'], seo: [] };
  GW.agentLog = id => [['Today', `10:42 ${GW.agent(id).n} replied in “${(GW.agentConvos[id][0] || { t: 'a chat' }).t}”`], ['Today', `08:30 Ran “${(GW.routines.find(r => r.agent === id) || { name: 'a routine' }).name}”`], ['Yesterday', `16:10 ${GW.agent(id).n} saved a memory note`], ['Yesterday', '11:02 Omar changed its effort to medium']];

  /* the nine deliberate holds: read-only rows with their reasons */
  GW.HELD = [
    ['Ask before saving memory or Skills', 'Every Agent learns by itself; asking first is held off (ADR 0062).'],
    ['Where commands run', 'Held to the Company’s work sandbox over SSH for every Agent (ADR 0040).'],
    ['Browser toolset', 'Off for every Agent (ADR 0042). The Agent’s screen has its own browser.'],
    ['Per-app tool filters', 'Every App gives all its tools, with no filter (ADR 0021).'],
    ['Bot Room (Agents in a group chat)', 'Not offered (ADR 0042). Agents talk to each other in the Team chat.'],
    ['Text-to-speech files', 'Off for every Agent (ADR 0042). Replies are read aloud from each Agent’s voice instead.'],
    ['Messaging channels (WhatsApp, Telegram, email…)', 'Channels left the product (ADR 0036). People reach Agents in gtmworks.'],
    ['Desktop surfaces (projects, panes, catalogue, onboarding)', 'Off (ADR 0042). gtmworks has its own Projects.'],
    ['Installing plugins', 'Held to the gtmworks plugin for every Agent (ADR 0040), so a plugin can’t change what every Agent does.']
  ];

  /* plugins catalogue: a sample of the 1,052 entries, all held */
  GW.PLUGIN_CATS = ['All', 'Home and devices', 'Meetings', 'Email and calendar', 'Developer', 'Data', 'Fun'];
  GW.plugins = [['gtmworks', 'The gtmworks bridge: boards, tasks, approvals.', 'Developer', true], ['Home Assistant', 'Control lights and devices.', 'Home and devices'], ['Google Meet bot', 'Joins a meeting and turns it into tasks.', 'Meetings'], ['Teams meeting pipeline', 'Transcribes Teams meetings.', 'Meetings'], ['Gmail', 'Reads and drafts email.', 'Email and calendar'], ['Meeting overlay', 'Shows notes beside a call.', 'Meetings'], ['Postgres explorer', 'Queries a database read-only.', 'Data'], ['Achievements', 'Badges for Agents.', 'Fun'], ['Calendar sync', 'Two-way calendar.', 'Email and calendar'], ['Sentry triage', 'Reads error reports.', 'Developer'], ['DuckDB', 'Local analytics on files.', 'Data'], ['Pets', 'A pet for each Agent.', 'Fun']];

  /* insights beside tokens and cost */
  GW.insights = { tools: [['web_search', 412], ['files', 288], ['kanban', 203], ['terminal', 141], ['vision', 66], ['image', 31]], hours: [0, 0, 0, 1, 0, 0, 2, 6, 14, 22, 25, 19, 11, 16, 21, 18, 12, 7, 4, 3, 2, 1, 0, 0], busiest: 'Tuesdays, 10:00–11:00', streak: '9 days without a failed run' };
})();
