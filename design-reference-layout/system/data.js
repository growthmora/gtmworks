/* gtmworks · sample data for the prototype.
   People, Agents, the Team chat, the Content Calendar board and the Agents' Kanban board
   come from reference/A-v2.html (PQ Learning). Menus list every option of FEATURES.md and
   reference/trello-options/, so later rounds only add panels, never new homes. */
(function () {
  const GW = (window.GW = window.GW || {});

  GW.company = { name: 'PQ Learning', initial: 'P' };
  GW.me = 'omar';

  GW.people = {
    mona:  { n: 'Mona',  full: 'Mona Adel',  r: 'Manager',       i: 'M', c: 'var(--person-1)', email: 'mona@pqlearn.example' },
    karim: { n: 'Karim', full: 'Karim Fawzy', r: 'Member',       i: 'K', c: 'var(--person-3)' },
    omar:  { n: 'Omar',  full: 'Omar',        r: 'Administrator', i: 'O', c: 'var(--person-2)', email: 'omar@pqlearn.example' },
    nour:  { n: 'Nour',  full: 'Nour Hassan', r: 'Observer',      i: 'N', c: 'var(--person-1)', email: 'nour@pqlearn.example' }
  };

  GW.agents = [
    { id: 'lead', n: 'Lead',        role: 'Main', c: 'var(--agent-indigo)', state: 'Idle',           main: true },
    { id: 'copy', n: 'Copywriter',  role: 'Writes emails and posts', c: 'var(--agent-sky)',  state: 'Working' },
    { id: 'ads',  n: 'Ads Analyst', role: 'Runs Meta and Google ads', c: 'var(--agent-rose)', state: 'Waiting on you', unread: true },
    { id: 'seo',  n: 'SEO Writer',  role: 'Writes blog articles', c: 'var(--agent-teal)', state: 'Idle' }
  ];
  GW.agent = id => GW.agents.find(a => a.id === id || a.n === id);

  GW.convos = [
    { id: 'c1', t: 'Q1 content plan', a: 'lead', time: 'Mon', g: 'Pinned', pin: true },
    { id: 'c2', t: 'Meta ads budget split', a: 'ads', time: '10:42', g: 'Today', unread: true },
    { id: 'c3', t: 'Rewrite the course landing page', a: 'copy', time: '09:15', g: 'Today', unread: true },
    { id: 'c4', t: 'December newsletter outline', a: 'lead', time: 'Yesterday', g: 'Yesterday' },
    { id: 'c5', t: 'Ready answers on invoices', a: 'lead', time: 'Yesterday', g: 'Yesterday' },
    { id: 'c6', t: 'Competitor pricing check', a: 'lead', time: 'Dec 12', g: 'Earlier' },
    { id: 'c7', t: 'SEO: cash-flow keywords', a: 'seo', time: 'Dec 11', g: 'Earlier' }
  ];
  GW.projects = [
    { id: 'p1', n: 'Course launch · Dec', count: 3, c: 'var(--lb-blue-3)' },
    { id: 'p2', n: 'Always-on SEO', count: 2, c: 'var(--lb-green-3)' }
  ];

  GW.team = [
    { who: 'mona', time: '10:02', text: 'Lead, can we get the December course launch email ready for Friday? It should point to the early-bird page.' },
    { who: 'lead', time: '10:03', for: 'Mona', text: 'Yes. I drafted three subject lines and gave the email to Copywriter. Mona, the final price line needs your approval before it goes out.',
      task: { id: 't2', t: 'Write the December course launch email', a: 'copy', col: 'Todo' } },
    { who: 'karim', time: '10:09', text: 'The early-bird price ends on the 20th, so let’s say that in the first line.' },
    { who: 'karim', time: '10:10', text: 'I’ll send the course photos tonight.' },
    { who: 'lead', time: '10:11', for: 'Karim', text: 'Added both to the task brief. Karim, I’ll attach your photos to the card on the Plan board when they arrive.' }
  ];

  GW.commands = [
    { k: '/plan', d: 'Plan a campaign with Lead' },
    { k: '/brief', d: 'Turn this chat into a task brief' },
    { k: '/card', d: 'Make a Plan board card from a message' },
    { k: '/routine', d: 'Make a recurring task' },
    { k: '/summary', d: 'Summarise this chat' }
  ];

  /* ── Label palette: every hue at three strengths ── */
  GW.hues = ['green', 'yellow', 'orange', 'red', 'purple', 'blue', 'sky', 'lime', 'pink', 'black'];
  GW.palette = [];
  [1, 2, 3].forEach(s => GW.hues.forEach(h => GW.palette.push(h + '-' + s)));

  GW.labels = [
    { id: 'excel',     n: 'Excel',      c: 'green-2' },
    { id: 'explainer', n: 'Explainer',  c: 'yellow-2' },
    { id: 'guide',     n: 'Guide',      c: 'orange-2' },
    { id: 'launch',    n: 'Launch',     c: 'red-2' },
    { id: 'qa',        n: 'Q&A',        c: 'purple-2' },
    { id: 'worksheet', n: 'Worksheet',  c: 'blue-2' },
    { id: 'reel',      n: 'Reel',       c: 'sky-2' },
    { id: 'ads',       n: 'Ads',        c: 'lime-2' },
    { id: 'arabic',    n: 'Arabic',     c: 'pink-2' },
    { id: 'evergreen', n: 'Evergreen',  c: 'black-2' }
  ];
  GW.label = id => GW.labels.find(l => l.id === id);

  /* ── Plan board: Content Calendar ── */
  GW.boards = {
    plan: [
      { id: 'cc', n: 'Content Calendar', star: true, recent: true },
      { id: 'cl', n: 'Course launch · Dec', star: true },
      { id: 'sp', n: 'Social posts', recent: true }
    ],
    kanban: [
      { id: 'aw', n: 'Agent work' },
      { id: 'seo', n: 'SEO pipeline' }
    ]
  };

  GW.lists = [
    { id: 'l1', n: 'Triage', cards: ['k1', 'k2', 'k3', 'k17'], watch: true },
    { id: 'l2', n: 'Brief & Copy', cards: ['k4', 'k5', 'k6'], limit: 5 },
    { id: 'l3', n: 'In Production', cards: ['k7', 'k8', 'k9'] },
    { id: 'l4', n: 'Review', cards: ['k10', 'k11', 'k12'] },
    { id: 'l5', n: 'Scheduled', cards: ['k13', 'k14'], pinned: true },
    { id: 'l6', n: 'Published', cards: ['k18', 'k15', 'k16'] }
  ];

  /* badge kinds, all present on the board:
     watch · due (soon / over / done) · desc · com · att · ck · loc · votes · tpl · cf · mirror · members
     plus cover, complete, link card, separator card, stickers */
  GW.cards = {
    k1:  { t: 'Excel SUM silently skips amounts stored as text', l: ['excel', 'evergreen'], desc: 1, com: 1, ck: [0, 2], watch: true },
    k2:  { t: 'Checking the trial balance before close', l: ['explainer', 'arabic'], votes: 3, active: 20 },
    k3:  { t: 'Year-end checklist for small businesses', l: ['guide'], tpl: true, active: 35 },
    k17: { t: 'pqlearn.example/courses/year-end', link: true, active: 9 },
    k4:  { t: 'Cash flow vs. profit in 60 seconds', l: ['explainer', 'reel'], cover: 'sky', desc: 1, com: 1, att: 2, ck: [1, 2], m: ['omar', 'mona'], watch: true,
           due: { d: 'Dec 19', s: 'soon' }, loc: true, cf: [{ n: 'Channel', v: 'Reels' }] },
    k5:  { t: 'Double entry: a starter guide', l: ['guide', 'arabic'], stickers: [{ k: 'star', x: 90, y: 62, r: -8 }] },
    k6:  { t: 'December course launch email', l: ['launch'], m: ['mona', 'karim'], com: 2, due: { d: 'Dec 16', s: 'over' }, unread: 1 },
    k7:  { t: 'Cost after discount and freight', l: ['guide'], desc: 1, com: 1, ck: [0, 2] },
    k8:  { t: 'Excel shortcuts for accountants', l: ['launch', 'excel'], m: ['karim'], mirror: true },
    k9:  { t: 'Read an income statement', l: ['qa', 'arabic'] },
    k10: { t: 'Exchange rates: one invoice, two totals', l: ['launch'], cover: 'purple', desc: 1, com: 1, ck: [0, 2] },
    k11: { t: 'Why is the bill booked twice?', l: ['qa'], votes: 1 },
    k12: { t: 'Account reconciliation worksheet', l: ['worksheet'], m: ['mona'], cf: [{ n: 'Format', v: 'PDF' }], att: 1 },
    k13: { t: 'VAT deadlines reel', l: ['worksheet', 'reel'], due: { d: 'Dec 28', s: 'later' }, m: ['karim'] },
    k14: { t: 'Prepaid expenses made simple', l: ['excel'], due: { d: 'Dec 30', s: 'later' }, loc: true },
    k18: { t: 'December', sep: true },
    k15: { t: '5 signs your books need a cleanup', l: ['excel'], done: true, ck: [3, 3], due: { d: 'Dec 10', s: 'done' } },
    k16: { t: 'Sales revenue versus profit', l: ['explainer'], done: true }
  };

  /* the open card's full detail */
  GW.cardDetail = {
    k4: {
      added: 'Dec 15', num: 42,
      dates: { start: '2026-12-15', due: '2026-12-19', time: '10:00', repeat: 'Never', reminder: '1 day before', done: false },
      desc: 'Prepare the draft, confirm the numbers and send the final version for review. The reel compares two shops with the same profit and different cash in the bank.\n\n## Script\n- 0–10 s: the hook, two shops with the same profit\n- 10–40 s: the numbers, cash 45,000 against 10,000\n- 40–60 s: the lesson and the early-bird link\n\n> Keep the Egyptian examples; the audience runs small shops.\n\nUse the bakery example from the last course if Mona agrees. Karim records on Sunday at the studio; the Arabic captions come from the translation checklist below.',
      checklists: [{ id: 'cl1', n: 'Before publishing', items: [
        { t: 'Check the example', d: false, due: '2026-12-18', who: 'karim' },
        { t: 'Review the copy', d: true },
        { t: 'Check the Arabic copy', d: false }
      ] }],
      attachments: [
        { id: 'a1', kind: 'image', n: 'cashflow-frame.svg', src: 'assets/cashflow-frame.svg', w: 960, h: 540, meta: '18 KB', when: 'Dec 15', cover: true },
        { id: 'a2', kind: 'image', n: 'reel-storyboard.svg', src: 'assets/reel-storyboard.svg', w: 720, h: 960, meta: '9 KB', when: 'Dec 15' },
        { id: 'a3', kind: 'file', n: 'cashflow-reel-script.docx', ext: 'DOCX', meta: '24 KB', when: 'Dec 15' },
        { id: 'a5', kind: 'file', n: 'cashflow-reel-brief.pdf', ext: 'PDF', src: 'assets/cashflow-reel-brief.pdf', meta: '2 KB', when: 'Dec 15' },
        { id: 'a4', kind: 'link', n: 'Course page · Year-end accounting', url: 'https://pqlearn.example/courses/year-end', meta: 'pqlearn.example', when: 'Dec 16' }
      ],
      fields: { channel: 'reels', length: '60 seconds', budget: '', approved: false, publish: '' },
      location: { n: 'PQ Learning studio', a: 'Abbas El Akkad St, Nasr City, Cairo', x: 58, y: 44 },
      votes: 2, voters: ['mona', 'karim'],
      stickers: [],
      buttons: ['Send to Review', 'Due next Friday'],
      comments: [
        { id: 'cm1', who: 'omar', time: 'Dec 16, 10:18 PM', text: 'Check the figures and the example first.', react: { '👍': ['mona'] } },
        { id: 'cm2', who: 'mona', time: 'Dec 16, 6:02 PM', text: '@Omar can we use the bakery example from the last course? People liked it.', react: {} },
        { id: 'cm3', who: 'lead', time: 'Dec 16, 4:40 PM', text: 'Summary: a 60-second reel on cash versus profit. The script is ready; the example and the Arabic captions are still open.', agent: true, run: 'R-118', react: {} }
      ],
      activity: [
        { who: 'mona', time: 'Dec 15, 11:12 AM', text: 'moved this card from Triage to Brief & Copy' },
        { who: 'omar', time: 'Dec 15, 10:30 AM', text: 'added this card to Triage' }
      ]
    },
    k1: {
      added: 'Dec 12', num: 31,
      desc: 'Short explainer: SUM skips numbers stored as text, so a total looks right and is not.',
      checklists: [{ id: 'cl2', n: 'Explainer steps', items: [{ t: 'Record the screen', d: false }, { t: 'Write the caption', d: false }] }],
      attachments: [], fields: {}, votes: 0, voters: [], stickers: [], buttons: [], comments: [{ id: 'cm4', who: 'karim', time: 'Dec 13, 9:02 AM', text: 'I have a file with this exact problem from a client.', react: {} }], activity: []
    }
  };

  /* the board's Custom Fields (five kinds); values live on each card's detail */
  GW.boardFields = [
    { id: 'channel', n: 'Channel', type: 'dropdown', front: true, options: [{ id: 'reels', n: 'Instagram Reels', c: 'pink-2' }, { id: 'yt', n: 'YouTube', c: 'red-2' }, { id: 'blog', n: 'Blog', c: 'blue-2' }, { id: 'li', n: 'LinkedIn', c: 'sky-2' }] },
    { id: 'length', n: 'Length', type: 'text' },
    { id: 'budget', n: 'Budget (EGP)', type: 'number' },
    { id: 'approved', n: 'Approved by Mona', type: 'checkbox' },
    { id: 'publish', n: 'Publish date', type: 'date' }
  ];
  GW.suggestedFields = [
    { n: 'Platform', type: 'dropdown', options: ['Instagram', 'TikTok', 'YouTube', 'LinkedIn', 'Facebook'] },
    { n: 'Publish date', type: 'date' },
    { n: 'Priority', type: 'dropdown', options: ['Highest', 'High', 'Medium', 'Low'] },
    { n: 'Status', type: 'dropdown', options: ['Not started', 'In progress', 'Blocked', 'Done'] },
    { n: 'Risk', type: 'dropdown', options: ['High', 'Medium', 'Low'] },
    { n: 'Effort', type: 'number' }
  ];

  /* 12 gtmworks stickers, drawn as line glyphs (never emoji) */
  GW.stickerSet = [
    { k: 'star', n: 'Star', d: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3l-5.5 2.9 1-6.2L3 9.6l6.2-.9z' },
    { k: 'heart', n: 'Heart', d: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z' },
    { k: 'check', n: 'Check', d: 'M20 6L9 17l-5-5' },
    { k: 'flame', n: 'Flame', d: 'M12 21a6 6 0 0 0 6-6c0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-4-2 2-3 5-3 8a6 6 0 0 0 6 6z' },
    { k: 'bulb', n: 'Bulb', d: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z' },
    { k: 'clock', n: 'Clock', d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2' },
    { k: 'flag', n: 'Flag', d: 'M5 21V4M5 4h12l-2 4 2 4H5' },
    { k: 'smile', n: 'Smile', d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01' },
    { k: 'sparkle', n: 'Sparkle', d: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z' },
    { k: 'pin', n: 'Pin', d: 'M12 17v5M9 3h6l-1 6 4 4v2H6v-2l4-4z' },
    { k: 'bolt', n: 'Bolt', d: 'M13 2L4 14h8l-1 8 9-12h-8z' },
    { k: 'eyes', n: 'Eyes', d: 'M7.5 15a3.5 4.5 0 1 0 0-9 3.5 4.5 0 0 0 0 9zM16.5 15a3.5 4.5 0 1 0 0-9 3.5 4.5 0 0 0 0 9zM8 11h.01M17 11h.01' }
  ];
  GW.teamStickers = [{ k: 'pq', n: 'PQ Learning tick', d: 'M4 12l4 4 12-12M4 20h16' }, { k: 'reel', n: 'Reel', d: 'M4 5h16v14H4zM10 9l5 3-5 3z' }, { k: 'money', n: 'Money', d: 'M3 7h18v10H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z' }];

  /* reactions: 8 quick ones, then the full grid (emoji are content here, never controls) */
  GW.quickReactions = ['👍', '👏', '❤️', '😂', '🎉', '😮', '👀', '✅'];
  GW.emoji = [['smile', '😄'], ['grin', '😁'], ['joy', '😂'], ['wink', '😉'], ['blush', '😊'], ['heart_eyes', '😍'], ['thinking', '🤔'], ['neutral', '😐'], ['sweat', '😅'], ['cry', '😢'], ['angry', '😠'], ['party', '🥳'], ['sunglasses', '😎'], ['clap', '👏'], ['thumbsup', '👍'], ['thumbsdown', '👎'], ['ok_hand', '👌'], ['pray', '🙏'], ['muscle', '💪'], ['wave', '👋'], ['eyes', '👀'], ['heart', '❤️'], ['fire', '🔥'], ['sparkles', '✨'], ['star', '⭐'], ['tada', '🎉'], ['rocket', '🚀'], ['bulb', '💡'], ['check', '✅'], ['x', '❌'], ['warning', '⚠️'], ['question', '❓'], ['money', '💰'], ['chart', '📈'], ['calendar', '📅'], ['pin', '📌'], ['memo', '📝'], ['camera', '📷'], ['video', '🎬'], ['mic', '🎤'], ['coffee', '☕'], ['trophy', '🏆'], ['gift', '🎁'], ['bell', '🔔'], ['lock', '🔒'], ['books', '📚'], ['calculator', '🧮'], ['receipt', '🧾'], ['egypt', '🇪🇬'], ['moon', '🌙'], ['sun', '☀️'], ['hundred', '💯'], ['handshake', '🤝'], ['point_up', '☝️'], ['raised_hands', '🙌'], ['open_mouth', '😮'], ['laughing', '😆'], ['relieved', '😌'], ['mindblown', '🤯'], ['seedling', '🌱'], ['package', '📦'], ['link', '🔗'], ['clipboard', '📋'], ['hourglass', '⏳']];

  /* place search (Map Power-Up): real places in Cairo */
  GW.places = [
    { n: 'PQ Learning studio', a: 'Abbas El Akkad St, Nasr City, Cairo', x: 58, y: 44 },
    { n: 'City Stars', a: 'Omar Ibn El Khattab St, Nasr City, Cairo', x: 64, y: 34 },
    { n: 'Cairo Festival City Mall', a: 'Ring Road, New Cairo', x: 82, y: 66 },
    { n: 'Cairo University', a: 'Giza', x: 18, y: 58 },
    { n: 'Zamalek', a: 'Gezira Island, Cairo', x: 30, y: 40 },
    { n: 'Maadi', a: 'Southern Cairo', x: 44, y: 82 }
  ];

  /* the board itself */
  GW.boardInfo = {
    name: 'Content Calendar', made: { by: 'omar', on: 'Oct 2, 2026' }, admins: ['omar'],
    desc: 'Every post and reel for PQ Learning, from idea to published.',
    vis: 'Company', watch: false, closed: false, template: false, category: 'Marketing',
    settings: { comment: 'members', addMembers: 'admins', companyEditing: true, showComplete: true, covers: true, counts: true, aging: 'off' },
    background: { kind: 'none' }, colourBlind: false,
    calendarLink: null, collections: ['Courses'], allCollections: ['Courses', 'Social', 'Ads'],
    email: 'content-calendar-8f3k2@boards.gtmworks.app', emailList: 'l1', emailPos: 'bottom',
    members: [{ id: 'omar', role: 'Admin' }, { id: 'mona', role: 'Member' }, { id: 'karim', role: 'Member' }],
    guests: 2,
    activity: [
      { who: 'mona', what: 'commented on “Cash flow vs. profit in 60 seconds”', when: 'Dec 16, 6:02 PM', comment: true },
      { who: 'lead', what: 'summarised “Cash flow vs. profit in 60 seconds”', when: 'Dec 16, 4:40 PM', comment: true },
      { who: 'karim', what: 'moved “Read an income statement” to In Production', when: 'Dec 16, 8:05 AM' },
      { who: 'mona', what: 'moved “Cash flow vs. profit in 60 seconds” to Brief & Copy', when: 'Dec 15, 11:12 AM' },
      { who: 'omar', what: 'added “Cash flow vs. profit in 60 seconds” to Triage', when: 'Dec 15, 10:30 AM' },
      { who: 'karim', what: 'commented on “Excel SUM silently skips amounts stored as text”', when: 'Dec 13, 9:02 AM', comment: true },
      { who: 'omar', what: 'archived “Old cash-flow reel draft”', when: 'Dec 11, 3:15 PM' }
    ]
  };
  GW.archive = {
    cards: [{ id: 'z1', t: 'Old cash-flow reel draft', list: 'l2' }, { id: 'z2', t: 'Old carousel: withholding tax', list: 'l1' }, { id: 'z3', t: 'November webinar promo', list: 'z-list' }],
    lists: [{ id: 'z-list', n: 'Webinars (Nov)', cards: ['z3'] }]
  };
  GW.recent = [
    { kind: 'card', id: 'k6', n: 'December course launch email' },
    { kind: 'card', id: 'k9', n: 'Read an income statement' },
    { kind: 'board', n: 'Course launch · Dec' },
    { kind: 'link', n: 'Early-bird page', url: 'https://pqlearn.example/courses/year-end/early-bird' },
    { kind: 'link', n: 'Meta Ads library', url: 'https://www.facebook.com/ads/library' }
  ];

  /* ── Kanban: the Agents' board ── */
  GW.kcols = ['Triage', 'Todo', 'Scheduled', 'Ready', 'In progress', 'Blocked', 'Review', 'Done'];
  GW.kcolIcon = { 'Triage': 'st-triage', 'Todo': 'st-todo', 'Scheduled': 'clock', 'Ready': 'st-ready', 'In progress': 'st-progress', 'Blocked': 'st-blocked', 'Review': 'st-review', 'Done': 'st-done' };
  GW.tasks = [
    { id: 't1', t: 'Research Ramadan campaign angles', col: 'Triage', a: null, p: 'P3', age: '2h' },
    { id: 't3', t: 'Draft three Instagram captions for the bakery example', col: 'Triage', a: 'copy', p: 'P3', age: '20m', line: 'Content' },
    { id: 't2', t: 'Write the December course launch email', col: 'Todo', a: 'copy', p: 'P1', age: '8m', line: 'Courses' },
    { id: 't4', t: 'Weekly Meta ads report', col: 'Scheduled', a: 'ads', p: 'P2', age: 'Mon 09:00', line: 'Ads' },
    { id: 't5', t: 'Refresh SEO brief: trial balance', col: 'Ready', a: 'seo', p: 'P2', age: '3h', line: 'SEO' },
    { id: 't6', t: 'Plan the January content calendar', col: 'In progress', a: 'lead', p: 'P1', age: '40m', prog: [3, 5], line: 'Content' },
    { id: 't7', t: 'Rewrite the course landing page hero', col: 'In progress', a: 'copy', p: 'P1', age: '1h', prog: [1, 3], line: 'Courses' },
    { id: 't8', t: 'Split January budget between Meta and Google', col: 'In progress', a: 'ads', p: 'P2', age: '2d', stale: true, prog: [2, 4], line: 'Ads' },
    { id: 't9', t: 'Connect the Google Ads account', col: 'Blocked', a: 'ads', p: 'P1', age: '1d', wait: 'omar', line: 'Ads' },
    { id: 't10', t: 'Year-end checklist carousel copy', col: 'Review', a: 'copy', p: 'P2', age: '5h', wait: 'mona', line: 'Content' },
    { id: 't11', t: 'Competitor pricing table', col: 'Done', a: 'lead', p: 'P3', age: 'Dec 14', line: 'Courses' },
    { id: 't12', t: 'Old Black Friday banner copy', col: 'Done', a: 'copy', p: 'P3', age: 'Nov 29', arch: true }
  ];
  GW.taskDetail = {
    t2: {
      status: 'Todo', priority: 'P1', model: 'Claude Sonnet 5.5', line: 'Courses', assignee: 'copy',
      desc: 'Write the launch email for the December course. Point to the early-bird page. Say the early-bird price ends on the 20th in the first line. Karim sends course photos tonight.',
      todo: [{ t: 'Three subject lines', d: true }, { t: 'Body copy, English', d: false }, { t: 'Final price line approved by Mona', d: false }],
      waits: ['Mona approves the final price line'],
      files: [{ n: 'subject-lines.md', meta: '2 KB' }],
      comments: [
        { who: 'lead', time: '10:03', text: 'Made this task from the Team chat. Mona must approve the price line.' },
        { who: 'copy', time: '10:05', text: 'Started. Three subject lines are in subject-lines.md.' }
      ]
    }
  };

  /* ── Inbox: waiting on you ── */
  GW.inbox = [
    { id: 'i1', kind: 'approval', g: 'Today', who: 'copy', s: 'Copywriter wants to send an email', ctx: 'December course launch email · 1,240 contacts', time: '10:14', wait: true },
    { id: 'i2', kind: 'question', g: 'Today', who: 'ads', s: 'Ads Analyst asks', ctx: 'Which budget split should I use for January? 60 / 40 Meta to Google, or 50 / 50?', time: '09:50', wait: true, options: ['60 / 40', '50 / 50'] },
    { id: 'i6', kind: 'approval', g: 'Today', who: 'ads', s: 'Ads Analyst wants to connect Google Ads', ctx: 'Needs your sign-in. The task “Connect the Google Ads account” is blocked until then.', time: '09:12', wait: true },
    { id: 'i3', kind: 'mention', g: 'Today', who: 'mona', s: 'Mona mentioned you', ctx: 'on “Cash flow vs. profit in 60 seconds”', time: '09:31', open: 'card' },
    { id: 'i4', kind: 'question', g: 'Yesterday', who: 'lead', s: 'Lead asks', ctx: 'Approve the January content calendar draft?', time: 'Yesterday', read: true, done: true },
    { id: 'i5', kind: 'mention', g: 'Yesterday', who: 'karim', s: 'Karim mentioned you', ctx: 'on “December course launch email”', time: 'Yesterday', read: true, open: 'card' }
  ];

  /* ── Every option of the Plan board, grouped for gtmworks ── */
  GW.boardMenu = [
    { group: 'This board', items: [
      { id: 'share', n: 'Share', i: 'share', sub: ['Name or email', 'Role', 'Share', 'Invite as a Guest', 'Guest link · Copy', 'Invite link · Create / Copy / Delete', 'Board members', 'Join requests · Approve / Decline', 'Per member: Role, Remove from board', 'Leave board'] },
      { id: 'about', n: 'About this board', i: 'info', hint: 'Admin · 5 members', sub: ['Made by', 'Board admins', 'Description · Save', 'Your role on this board: Admin'] },
      { id: 'visibility', n: 'Visibility', i: 'lock', hint: 'Company', sub: ['Private', 'Company', 'Public'] },
      { id: 'star', n: 'Starred', i: 'star', toggle: true, on: true },
      { id: 'watch', n: 'Watch', i: 'eye', toggle: true, on: false }
    ] },
    { group: 'Set it up', items: [
      { id: 'settings', n: 'Settings', i: 'sliders', sub: ['Commenting', 'Adding members', 'Company editing', 'Show complete on fronts', 'Covers', 'Card counts', 'Card aging style'] },
      { id: 'labels', n: 'Labels', i: 'tag', sub: ['Search labels', 'Edit', 'Create a new label'] },
      { id: 'fields', n: 'Custom Fields', i: 'field', sub: ['New field', 'Field types: Checkbox, Date, List, Number, Text', 'Show field on front'] },
      { id: 'background', n: 'Background', i: 'image', sub: ['Photos', 'Colours', 'Gradients', 'Your own image · Upload / Remove'] },
      { id: 'stickers', n: 'Stickers', i: 'smile', sub: ['Standard stickers', 'Team pack'] }
    ] },
    { group: 'Automate', items: [
      { id: 'automation', n: 'Automation', i: 'bolt', sub: ['Rules', 'Scheduled', 'Due date', 'Card buttons', 'Board buttons', 'View apps', 'Suggestions', 'Reports', 'Activity', 'Create automation', 'Create button'] },
      { id: 'powerups', n: 'Power-Ups', i: 'plug', sub: ['Featured', 'Made by gtmworks', 'Enabled', 'Custom', 'Categories', 'Search', 'Add / Remove', 'Per Power-Up settings', 'Disable', 'Connect apps'] }
    ] },
    { group: 'Share out', items: [
      { id: 'export', n: 'Print, export, and share', i: 'upload', sub: ['Link · Copy link', 'Print', 'Export CSV', 'Export JSON', 'Show QR code · Download'] },
      { id: 'calendar', n: 'Sync to personal calendar', i: 'calendar', sub: ['Make link', 'Copy', 'Regenerate', 'Switch off the link'] },
      { id: 'email', n: 'Email-to-board', i: 'mail', sub: ['Address · Copy link', 'List', 'Position: Top / Bottom', 'Reset email address', 'Email me this address'] }
    ] },
    { group: 'History', items: [
      { id: 'activity', n: 'Activity', i: 'history', sub: ['All', 'Comments only'] },
      { id: 'archived', n: 'Archived items', i: 'archive', hint: '1', sub: ['Cards / Lists tabs', 'Search archive', 'Select all', 'Restore', 'Delete for good'] },
      { id: 'collections', n: 'Collections', i: 'folder', sub: ['New collection', 'Make collection'] }
    ] },
    { group: 'Copy and templates', items: [
      { id: 'template', n: 'Make template', i: 'template', sub: ['Make template / Convert to board', 'Create board from template'] },
      { id: 'copy', n: 'Copy board', i: 'copy', sub: ['Title', 'Keep cards', 'Create board'] }
    ] },
    { group: '', items: [
      { id: 'close', n: 'Close board', i: 'x-circle', danger: true, sub: ['Close board', 'Reopen board', 'Delete board'] },
      { id: 'abuse', n: 'Report abuse', i: 'flag', sub: ['Reason', 'What’s wrong?', 'Send'] }
    ] }
  ];

  GW.listMenu = [
    { group: '', items: [
      { id: 'add', n: 'Add card', i: 'plus', k: 'N' },
      { id: 'copylist', n: 'Copy list…', i: 'copy' },
      { id: 'movelist', n: 'Move list…', i: 'move', sub: ['Board', 'Position'] },
      { id: 'moveall', n: 'Move all cards in this list…', i: 'move' },
      { id: 'sort', n: 'Sort by…', i: 'sort', sub: ['Date created, newest first', 'Date created, oldest first', 'Card name, A to Z', 'Due date'] }
    ] },
    { group: '', items: [
      { id: 'pin', n: 'Pin list', i: 'pin', toggle: true },
      { id: 'watchlist', n: 'Watch', i: 'eye', toggle: true },
      { id: 'collapse', n: 'Collapse list', i: 'collapse' },
      { id: 'limit', n: 'Set card limit…', i: 'gauge', sub: ['Limit', 'Save', 'Remove limit'] },
      { id: 'colour', n: 'List colour', i: 'palette', sub: ['10 colours', 'No colour'] }
    ] },
    { group: 'Automation', items: [
      { id: 'auto-add', n: 'When a card is added to this list…', i: 'bolt' },
      { id: 'auto-sort', n: 'Every day / Every Monday, sort…', i: 'bolt' },
      { id: 'auto-rule', n: 'Make a rule…', i: 'bolt' }
    ] },
    { group: '', items: [
      { id: 'archivelist', n: 'Archive this list', i: 'archive' },
      { id: 'archiveall', n: 'Archive all cards in this list…', i: 'archive' },
      { id: 'archivedone', n: 'Archive completed cards…', i: 'archive' }
    ] }
  ];

  GW.quickEdit = [
    { id: 'open', n: 'Open card', i: 'expand' },
    { id: 'labels', n: 'Edit labels', i: 'tag', k: 'L' },
    { id: 'members', n: 'Change members', i: 'user', k: 'M' },
    { id: 'cover', n: 'Change cover', i: 'image' },
    { id: 'dates', n: 'Edit dates', i: 'clock', k: 'D' },
    { id: 'move', n: 'Move', i: 'move' },
    { id: 'copy', n: 'Copy card', i: 'copy' },
    { id: 'link', n: 'Copy link', i: 'link' },
    { id: 'mirror', n: 'Mirror', i: 'mirror' },
    { id: 'archive', n: 'Archive', i: 'archive', k: 'C' }
  ];

  GW.cardAdd = [
    { id: 'labels', n: 'Labels', i: 'tag' }, { id: 'dates', n: 'Dates', i: 'clock' }, { id: 'checklist', n: 'Checklist', i: 'checksq' },
    { id: 'members', n: 'Members', i: 'user' }, { id: 'attach', n: 'Attachment', i: 'clip' }, { id: 'cover', n: 'Cover', i: 'image' },
    { id: 'fields', n: 'Custom Fields', i: 'field' }, { id: 'location', n: 'Location', i: 'pinmap' }, { id: 'stickers', n: 'Stickers', i: 'smile' }
  ];

  GW.cardActions = [
    { group: '', items: [
      { id: 'join', n: 'Leave', i: 'user' }, { id: 'watch', n: 'Watching', i: 'eye', toggle: true, on: true },
      { id: 'move', n: 'Move', i: 'move', sub: ['Board', 'List', 'Position'] },
      { id: 'copy', n: 'Copy', i: 'copy', sub: ['Title', 'Keep checklists, labels, members, attachments, comments, fields', 'Copy to… board, list, position', 'Create card'] },
      { id: 'mirror', n: 'Mirror', i: 'mirror', sub: ['Board', 'List', 'Mirror'] },
      { id: 'template', n: 'Make template', i: 'template', sub: ['Make template / Convert to card', 'Create card from template'] },
      { id: 'merge', n: 'Merge cards', i: 'merge', sub: ['Search by name or number'] }
    ] },
    { group: '', items: [
      { id: 'share', n: 'Share and more…', i: 'upload', sub: ['Link to this card · Copy link', 'Embed this card · Copy embed code', 'Print…', 'Export JSON', 'Show / Hide QR code', 'Email for this card', 'Card #42'] }
    ] },
    { group: '', items: [
      { id: 'archive', n: 'Archive', i: 'archive', sub: ['Restore', 'Send to board'] },
      { id: 'delete', n: 'Delete', i: 'trash', danger: true, sub: ['Delete for good · confirm'] }
    ] }
  ];

  GW.views = [
    { id: 'board', n: 'Board', i: 'kanban', on: true },
    { id: 'table', n: 'Table', i: 'table' },
    { id: 'calendar', n: 'Calendar', i: 'calendar' },
    { id: 'timeline', n: 'Timeline', i: 'timeline' },
    { id: 'dashboard', n: 'Dashboard', i: 'numbers' },
    { id: 'map', n: 'Map', i: 'pinmap' }
  ];

  /* ── Plan board keyboard shortcuts (FEATURES.md) ── */
  GW.shortcuts = [
    ['Cards and navigation', [['Shift + click', 'Select several cards'], ['← ↓ ↑ → or J K', 'Move between cards'], ['Enter', 'Open card'], ['Esc', 'Close the top layer']]],
    ['Board', [['B', 'Boards'], [']', 'Board menu'], ['/', 'Search'], ['F', 'Filter'], ['X', 'Clear filters'], ['Q', 'Your cards'], [';', 'Show label names'], ['?', 'This list'], ['Shift + scroll', 'Scroll sideways']]],
    ['Card', [['E', 'Quick edit'], ['C', 'Archive'], ['D', 'Due date'], ['−', 'Checklist'], ['L', 'Labels'], ['1–9, 0', 'Label by colour'], ['M', 'Members'], ['N', 'New card'], [', .', 'To the next list, bottom'], ['< >', 'To the next list, top'], ['S', 'Watch'], ['Space', 'Assign yourself'], ['T', 'Edit title'], ['V', 'Vote'], ['Z / Shift Z', 'Undo / Redo'], ['R', 'Repeat']]],
    ['gtmworks', [['⌘ K', 'Search and jump to'], ['⌘ J', 'Ask Lead'], ['N', 'New chat (outside a board)'], ['⌘ ⇧ Space', 'Dictate']]]
  ];

  /* ── Screen 9: where everything went ── */
  GW.where = [
    { from: 'Plan board top bar', items: [
      ['Switch to… (apps grid)', 'The rail. Boards, Workspace views, Automation and Power-Ups sit on the Work page; Account sits under You.', 'Rail'],
      ['Logo “Plan board” → All Plan boards', 'Work › Plan › board switcher › All Plan boards. Also in the Work panel.', 'Work header'],
      ['Search cards and boards', '⌘K. It now finds cards and boards beside conversations and settings. “/” on a board opens it scoped to that board.', 'Top bar'],
      ['Create (board with AI, board, template)', 'Create, at the end of the Work header. It also makes a card or a list.', 'Work header'],
      ['Plan board settings gear', 'Settings › Plan board (rail › Settings) and the board’s ⋯ › Settings.', 'Rail'],
      ['What’s new', 'Rail › Help › What’s new.', 'Rail'],
      ['Notifications bell', 'The top bar bell: one bell for the whole app, with all of the board panel’s controls.', 'Top bar'],
      ['Information menu (tip, shortcuts, templates, more)', 'Rail › Help.', 'Rail'],
      ['Member menu (profile, account, your cards, your activity, shortcuts, log out)', 'Rail › You. Theme is gone: gtmworks is dark only.', 'Rail']
    ] },
    { from: 'Plan board header row', items: [
      ['All Plan boards back link', 'Board switcher › All Plan boards.', 'Work header'],
      ['Board name (rename in place)', 'The board switcher shows the name once. Rename is its first item, and double-click renames in place.', 'Work header'],
      ['Star', 'Beside the board name.', 'Work header'],
      ['Views', 'Beside the star: Board, Table, Calendar, Timeline, Dashboard, Map.', 'Work header'],
      ['Role text', 'Hover the faces, and About this board.', 'Work header'],
      ['Members facepile', 'Work header, right side.', 'Work header'],
      ['Filter (F)', 'Work header, with a count when on.', 'Work header'],
      ['Visibility', 'Board ⋯ › Visibility, and the Share dialog.', 'Board ⋯'],
      ['Share', 'Work header.', 'Work header'],
      ['Board buttons', 'Automation menu › Board buttons.', 'Work header'],
      ['Power-Ups, Automation', 'Work header.', 'Work header'],
      ['Boards switcher (▦)', 'The board switcher: search, starred, recent, Kanban boards too.', 'Work header'],
      ['⋯ board menu', 'Work header ⋯, grouped into six groups.', 'Work header'],
      ['Live indicator', 'A dot beside ⋯; it reads “Reconnecting…” in words when it drops.', 'Work header']
    ] },
    { from: 'Old gtmworks sidebar', items: [
      ['Company switcher', 'Rail › company tile (top).', 'Rail'],
      ['Search button', 'Top bar search, ⌘K.', 'Top bar'],
      ['New chat (compose)', 'Chats panel header, and N.', 'Chats panel'],
      ['Chats', 'Rail › Chats.', 'Rail'],
      ['Kanban board', 'Rail › Work › Kanban tab.', 'Work header'],
      ['Inbox count pill', 'Rail › Inbox, with the orange count.', 'Rail'],
      ['Recurring tasks (Routines)', 'Rail › More › Routines.', 'Rail'],
      ['Numbers', 'Rail › Numbers.', 'Rail'],
      ['Activity log', 'Rail › More › Activity log.', 'Rail'],
      ['Company knowledge', 'Rail › More › Company knowledge.', 'Rail'],
      ['Plan board add-on entry', 'Rail › Work › Plan tab.', 'Work header'],
      ['Agents section (faces, Main, New, unread, Private pen, New agent)', 'Chats panel › Agents, and the Agent strip on the right edge.', 'Chats panel'],
      ['Projects section', 'Chats panel › Projects.', 'Chats panel'],
      ['Conversations section and view options', 'Chats panel › Conversations, with its ⋯ view options.', 'Chats panel'],
      ['All conversations', 'Chats panel, last row.', 'Chats panel'],
      ['Update ready / What’s new', 'Rail › Help › What’s new, and a row in Inbox.', 'Rail'],
      ['More (Home, Skills, Library, Approvals, Usage, Agents, Customize)', 'Rail › More. Approvals is Inbox.', 'Rail'],
      ['Connect apps', 'Rail › More › Connect apps, and the composer’s + menu.', 'Rail'],
      ['Person row', 'Rail › You.', 'Rail'],
      ['Settings gear', 'Rail › Settings.', 'Rail'],
      ['Customize the sidebar', 'Rail › More › Customize the sidebar.', 'Rail'],
      ['Mobile menu button', 'Phone top bar, left.', 'Phone']
    ] }
  ];

  GW.where.push(
    { from: 'Round 2 · the open card (Trello card window)', items: [
      ['Add menu: Labels, Dates, Checklist, Members, Attachment, Cover, Custom Fields, Location, Stickers, Join, Watch', 'Card › Add. The four most used also sit in the row under the title.', 'Card'],
      ['Members, Labels, Dates, Votes rows', 'Card property rows under the title; each opens its popover in place.', 'Card'],
      ['Card cover band and its controls', 'Card › Cover (on the band): Half / Full, colours, attachment images, upload, photos, Lead.', 'Card'],
      ['Floating bar: Power-Ups · Automations · Comments', 'The card’s foot row; it never covers content.', 'Card'],
      ['Actions ⋯ (Join, Move, Copy, Mirror, Template, Merge, Share and more, Archive, Delete)', 'Card ⋯ in the card’s header; panels open in place with Back.', 'Card'],
      ['List name button (opens Move)', 'The list chip at the top left of the card.', 'Card'],
      ['Description editor, “/” menu, emoji, images', 'Card › Description › Edit, with a text-style bar, More formatting and Formatting help.', 'Card'],
      ['Comments: reactions, reply, edit, delete, link, Agent runs', 'Card › Comments and activity (beside the card in Open full).', 'Card'],
      ['Ask the main agent', 'Card › Ask Lead, with its working, suggestion, empty, error and no-model states.', 'Card'],
      ['Long description: Show more / Show less (was missing)', 'Card › Description.', 'Card'],
      ['Comment on an attachment (was missing)', 'Attachment ⋯ › Comment.', 'Card'],
      ['@card and @board mentions (were missing)', 'The @ list in comments and the description.', 'Card'],
      ['Full emoji picker behind the 8 reactions (was partly)', 'Reaction › More emoji…', 'Card'],
      ['Attach search over recent cards and links (was partly)', 'Card › Attachment › Search or paste a link.', 'Card'],
      ['Unread-notification badge on card fronts (was missing)', 'Card front, first badge, with the bell glyph.', 'Board']
    ] },
    { from: 'Round 2 · the board and its lists', items: [
      ['Board menu panels: About, Visibility, Print and export, Settings, Background, Custom Fields, Labels, Stickers, Template, Calendar, Collections, Activity, Archived, Watch, Copy, Email, Close, Report abuse', 'Work header › ⋯, seven groups; panels open in place with Back and Close.', 'Board ⋯'],
      ['Suggested Custom Fields: Platform, Publish date, Priority, Status, Risk, Effort (were missing)', 'Board ⋯ › Custom Fields › Suggested fields.', 'Board ⋯'],
      ['A label with no colour (was missing)', 'Label form › No colour.', 'Board ⋯'],
      ['Copy board “Keep templates” (was missing)', 'Board ⋯ › Copy board.', 'Board ⋯'],
      ['List ⋯: copy, move, move all cards, sort, limit, watch, colour, collapse, archive', 'List header ⋯; each panel opens in place.', 'List'],
      ['Composer’s “Create from template…”', 'The template button beside “Add a card”.', 'List'],
      ['Member face popover: name, role, View profile, Remove from board (was partly)', 'Work header faces; the +2 opens Share.', 'Work header'],
      ['Watching eye beside the board name (was missing)', 'Work header, after the board name, while you watch the board.', 'Work header'],
      ['“Press Z to undo” flag and screen-reader-only confirmations', 'A short toast at the foot with Undo; Z undoes too.', 'Everywhere'],
      ['Settings › Appearance: Compact / Comfortable', 'Rail › Settings › You › Appearance.', 'Rail'],
      ['Automation and Power-Ups directories', 'Built in round 3: see the two Round 3 groups below.', 'Round 3']
    ] },
    { from: 'Round 3 · Automation (Trello Automation)', items: [
      ['Automation side menu: Rules, Scheduled, Due date, Card buttons, Board buttons, View apps, Suggestions, Reports, Activity, Send feedback', 'Work header › Automation › any page; Board ⋯ › Automation; Card › Automations › Open Automation.', 'Work header'],
      ['Rules: on/off, sentence, runs as, last ran, Edit, Run now, Copy, Log, Delete, stopped state', 'Automation › Rules. Admins only change them; everyone else sees them read-only.', 'Automation'],
      ['Rule editor: trigger › up to 10 actions › review, name from the trigger', 'Automation › Create rule (or Create command), with a live sentence on top.', 'Automation'],
      ['“Describe it, and Lead writes the rule”', 'The box at the top of Rules, Scheduled and Due date.', 'Automation'],
      ['Card and board buttons: 12 icons, ready-made buttons', 'Automation › Card buttons / Board buttons; board buttons run from the Work header Automation menu.', 'Automation'],
      ['Reports with email daily, weekly or monthly, to me or all', 'Automation › Reports.', 'Automation'],
      ['Activity with levels and a filter; apps empty state; feedback', 'Automation › Activity, View apps, Send feedback.', 'Automation'],
      ['List rules and “sort every day”', 'List ⋯ › Automation and List ⋯ › Sort.', 'List']
    ] },
    { from: 'Round 3 · Power-Ups and the View as switch', items: [
      ['Power-Ups popover', 'Work header › Power-Ups: the enabled list, a gear for settings, Add Power-Ups.', 'Work header'],
      ['Directory: Featured, Made by gtmworks, Enabled, Custom, 11 categories, search, detail with Back', 'Work header › Power-Ups › Add Power-Ups; Board ⋯ › Power-Ups.', 'Power-Ups'],
      ['Settings for Card aging, Voting, List Limits, Custom Fields, Calendar sync, Map, each with Disable', 'Power-Ups › a Power-Up › Settings.', 'Power-Ups'],
      ['13 outside services', 'Power-Ups › Featured or a category; each connects through gtmworks Connect.', 'Power-Ups'],
      ['Live effects: Location, Votes, card fading, list limits', 'Card fronts and list headers change as soon as the Power-Up is added or removed.', 'Board'],
      ['View as Administrator, Manager, Member, Observer', 'The screen strip at the foot, on the right (first on a phone).', 'Screen strip'],
      ['Read-only and refused states', 'Board ⋯ panels, the card, Email-to-board, Ask Lead, Votes and Automation, as each role.', 'Everywhere']
    ] },
    { from: 'Round 4 · the Agents (AGENTS-HERMES.md)', items: [
      ['Agents grid in the old sidebar', 'Rail › Agents (phone: the Agents tab; Numbers moved into More). A list with search and sort.', 'Rail'],
      ['Agent details panel: Activity, Tasks, Files, Memory, Log', 'Agents › an Agent › the same tabs, plus Routines, Tools, Learning and Settings.', 'Agents'],
      ['An Agent from its face', 'Any face in the right strip opens its card: Open its page, Talk, Screen.', 'Everywhere'],
      ['Lead’s dock', 'The Agent’s name in the dock head opens its page.', 'Dock'],
      ['Agent’s screen: Wake it, Watch, Take control, Done', 'Agent › Activity › its screen, and the Watch window.', 'Agents'],
      ['Look window: shape, colour, temperament', 'Agent page › the big face (Administrators), or Settings › Look › Change.', 'Agents'],
      ['Memory: notes and what it knows about people', 'Agent › Memory: Add, Search, Edit, Forget with Undo, Reset, sizes, nudge, long-term memory.', 'Agents'],
      ['Routines (hourly to monthly only)', 'Agent › Routines and Settings › Routines: every Hermes schedule, delivery and failure alerts.', 'Agents'],
      ['Connected tools, standing permissions', 'Agent › Tools, with the approval policy, webhooks, saved logins, safety and the emergency Pause.', 'Agents'],
      ['Pause (“Soon”, disabled)', 'Agent page head and Tools › Emergency stop. It works.', 'Agents'],
      ['Context, tokens and cost per chat (locked commands)', 'Agent › Activity › Conversations: a gauge, Compress, this chat’s model and options, Export.', 'Agents'],
      ['Rollback of file edits (locked)', 'Agent › Files › Undo its file edits.', 'Agents'],
      ['Learning list, curator', 'Agent › Learning and Settings › Learning, with undo where allowed.', 'Agents'],
      ['Advanced settings tab', 'Agent › Settings › Advanced settings (Administrators).', 'Agents'],
      ['Clone, export and import an Agent or a team', 'Agent › Settings › Copy or move this Agent, and the Agents list.', 'Agents'],
      ['The nine deliberate holds', 'Read-only rows with their reasons: Agent › Tools, Memory, Learning; Settings › Apps › Plugins.', 'Agents']
    ] },
    { from: 'Round 4 · Settings (every section)', items: [
      ['Company, Members, Company knowledge, Business lines, Add-ons, Plan board', 'Rail › Settings › Company group. Each section shows only to the Role that may open it.', 'Settings'],
      ['Agents, Learning, Routines, Apps, Providers, Voice, Tools’ keys, Usage', 'Rail › Settings › Agents and Engine.', 'Settings'],
      ['Engine logs and system; Backups', 'Rail › Settings › Agents and Engine (install owner only).', 'Settings'],
      ['Your profile, Your account, Your voice, Appearance, About', 'Rail › Settings › You.', 'Settings'],
      ['Find a setting', 'The search at the top of Settings, or “/” while Settings is open; it finds sections and single controls.', 'Settings'],
      ['Who may create and delete boards; outsiders; email domain', 'Settings › Company › Boards and People from outside.', 'Settings'],
      ['Company details, logo slot, Company-wide AI', 'Settings › Company.', 'Settings'],
      ['Join requests, last active, a member’s boards, deactivate, Leave Company', 'Settings › Members.', 'Settings'],
      ['Export with attachments', 'Settings › Plan board › Export.', 'Settings'],
      ['Custom endpoints and local models; video backend; Mixture of Agents', 'Settings › Providers.', 'Settings'],
      ['Insights (tool use, busiest hours)', 'Settings › Usage › Insights.', 'Settings'],
      ['Plugins catalogue', 'Settings › Apps › Plugins (held, with the reason).', 'Settings'],
      ['Skills page and Skills hub', 'Settings › Learning › Skills and Skills hub.', 'Settings']
    ] },
    { from: 'Round 5 · one container per idea, and the last screens', items: [
      ['Settings, Automation and Power-Ups (were wide dialogs)', 'Pages with their own address and a Back to where you came from: #/settings, #/automation, #/powerups.', 'Pages'],
      ['An Agent’s model in two places', 'One home: the Agent’s Settings tab. Providers › Each agent links there.', 'Agents'],
      ['Colour-blind mode in four places', 'One home: Settings › Appearance. Board ⋯ › Labels, the card’s Labels, Your account and Plan board link there.', 'Settings'],
      ['Board views: Table, Calendar, Timeline, Dashboard, Map', 'Work › Plan › the view button beside the board name; your choice is kept for you.', 'Work'],
      ['Workspace views (Table and Calendar across boards)', 'The view button › Workspace views, or You › Your company views.', 'You'],
      ['Boards home, templates gallery, Create board, Create a board with AI', 'More › Home, the board switcher › All boards / Templates, and Work › Create.', 'Home'],
      ['Boards: Sort by, Search boards, collections, closed boards', 'Home › Boards.', 'Home'],
      ['Search page, search words help, saved searches', 'The top search box › Search everything, or the You pages › Search.', 'Search'],
      ['Notifications filters, grouped by board; push and email', 'The bell; Preferences go to Settings › Your account › Notifications.', 'Top bar'],
      ['Your cards, Your activity, Your company views', 'You menu, and Home’s side menu.', 'You'],
      ['Numbers (was a placeholder)', 'Rail › Numbers: leads, cost per lead, sales, channels, pipeline, waiting on you, the Agents’ work.', 'Rail'],
      ['Activity log, All conversations, Files, a routine’s run page', 'More › Activity log, All conversations, Library; Routines › Last result › Open the run.', 'More'],
      ['Import a board', 'More › Import a board, and Home › Install owner.', 'More'],
      ['Engine commands in the composer', 'Chats › Commands: every command, by Role, with where a locked one lives in gtmworks.', 'Chats'],
      ['Goal, to-do, running sub-agents, Retry, Undo, Queue, Steer', 'Chats › the shelf above the composer, a message’s ⋯, and the composer while Lead works.', 'Chats']
    ] }
  );
  GW.settings = [
    ['Company', ['Company', 'Members', 'Company knowledge', 'Business lines', 'Add-ons', 'Plan board']],
    ['Agents', ['Agents', 'Learning', 'Routines', 'Apps']],
    ['Engine', ['Providers', 'Voice', 'Tools’ keys', 'Usage', 'Engine logs and system']],
    ['You', ['Appearance', 'Your profile', 'Your account', 'Your voice', 'Backups', 'About']]
  ];

  GW.more = ['Home', 'Activity log', 'Routines', 'Company knowledge', 'Skills', 'Library', 'Usage', 'Agents', 'Connect apps', 'All conversations', 'Customize the sidebar'];
})();
