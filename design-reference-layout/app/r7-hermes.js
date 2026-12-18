/* gtmworks · round 7 · D29. Every row of AGENTS-HERMES.md part 2 (102 capability rows under 8 headings), each with
   its home in gtmworks (where to go and what you'll find there) or the decision that holds it off. Settings ›
   "Everything the Engine can do" lists them, and Open goes to the home. The round-7 check opens every home and
   looks for its words. */
(function () {
  const GW = window.GW, A = GW.acts, ST = GW.st, esc = GW.esc, icon = GW.icon, U = GW.u;
  /* [capability, where: a route, a Settings section (st:), an Agent tab (ag:id/tab), a popover (pop:), or held:ADR, words that prove it] */
  GW.HERMES = [
    ['Memory and learning', [
      ['Built-in memory (notes and about people)', 'ag:lead/memory', /Forget/],
      ['Memory switches and limits', 'ag:lead/memory', /Remember people/],
      ['Memory and Skill write approval', 'held:0062', /Ask before saving memory or Skills/, 'ag:lead/memory'],
      ['External memory providers', 'ag:lead/memory', /Honcho/],
      ['Background self-review after a turn', 'st:learning', /learned/i],
      ['/refine: review this chat now', 'ag:lead/learning', /save lessons/],
      ['/learn: make a Skill from folders, links or notes', 'ag:lead/learning', /Make a skill/i],
      ['Learning journey timeline', 'ag:lead/learning', /What it learned, and when/],
      ['Curator: background Skill upkeep', 'st:learning', /Curator/]]],
    ['Skills', [
      ['Skills per Agent: list, view, on/off', 'ag:lead/learning', /Skills/],
      ['Agents write and improve their own Skills', 'st:learning', /on its own|learned/i],
      ['Skills Hub: search, preview, install, update', 'st:learning', /Hub/],
      ['Skill bundles', 'ag:lead/learning', /Bundle/],
      ['Skill security scan before install', 'st:learning', /install check|scan/i],
      ['Auto-loaded shared Skills', 'st:knowledge', /every|session|Agents read/i]]],
    ['Scheduled work', [
      ['Jobs: make, edit, pause, run now, history', 'st:routines', /routine/i],
      ['Model and Skills per job', 'rt:rt1', /Skills/],
      ['One-shot, repeat, grace, catch up, effort, toolsets, folder', 'rt:rt1', /catch up|Catch up|grace|Grace/],
      ['Where results go, and where failures go', 'rt:rt1', /fails|failure|Failure/],
      ['Script-only, watcher and chained jobs', 'ag:ads/routines', /Watches /],
      ['Blueprints and suggested automations', 'st:routines', /Blueprint|Suggested|blueprint/],
      ['In-chat recurring prompts (/loop, /heartbeat)', 'pop:commands', /\/loop/]]],
    ['Sessions and in-chat controls', [
      ['Session store, list and archive', 'route:#/conversations', /Archived/],
      ['Full-text search across sessions', 'route:#/conversations', /Search conversations/],
      ['The Agent recalls past chats (session search)', 'ag:lead/tools', /Search its past conversations/],
      ['Retry, undo, title, queue, steer, /bg, /btw', 'route:#/conversations/c1', /Rerun from this prompt/],
      ['Branch a session', 'popfn:msgMore', /Branch into a new conversation/],
      ['Goals', 'route:#/conversations/c1', /goal/i],
      ['To-do list', 'route:#/conversations/c1', /Add a step/],
      ['Plan mode (/plan)', 'pop:commands', /\/plan/],
      ['Mixture of Agents', 'st:providers', /Mixture/],
      ['Context compression', 'ag:lead/settings', /ompress/],
      ['Context, status and tokens per chat', 'route:#/conversations/c1', /tokens used/],
      ['Export a session', 'popfn:cpHead', /Export the conversation/],
      ['File checkpoints and rollback', 'ag:copy/files', /heckpoint|Roll back/],
      ['State snapshots', 'st:backups', /napshot/],
      ['Auto-archive idle sessions', 'ag:lead/settings', /Archive idle conversations/],
      ['Import sessions from Claude Code or Codex', 'route:#/conversations', /Import from Claude Code or Codex/],
      ['Emergency stop of all work', 'ag:lead/tools', /Pause every/]]],
    ['Models and providers', [
      ['30+ providers, by key or sign-in', 'st:providers', /Add account|account/],
      ['Several accounts per provider, and their order', 'st:providers', /Move up|order/],
      ['Fallback model', 'st:providers', /allback/],
      ['Model and thinking effort per Agent', 'ag:lead/settings', /Model/],
      ['Models for side jobs', 'st:providers', /ide job/],
      ['Custom endpoints and local models', 'st:providers', /Ollama|local model/i],
      ['Switch model in a chat, fast mode, show reasoning', 'pop:commands', /\/fast|\/model/],
      ['SOUL.md: standing instructions', 'ag:lead/settings', /tanding instructions|SOUL/],
      ['Personality presets', 'ag:lead/settings', /ersonality/],
      ['Time zone per profile', 'ag:lead/settings', /ime zone/],
      ['Prompt caching, tool-output limits, loop guardrails', 'adv:lead', /Reuse the start of the prompt/]]],
    ['Tools', [
      ['Web search and extract', 'st:keys', /Web search/],
      ['Choice of web backend', 'st:keys', /Firecrawl|Tavily/],
      ['X search', 'st:keys', /X search|xAI/],
      ['Image and video analysis', 'st:providers', /naly/i],
      ['Image generation and its backend', 'st:providers', /mage/],
      ['Video generation and its backend', 'st:providers', /ideo/],
      ['Terminal, processes, code, files', 'ag:lead/tools', /Terminal and background processes/],
      ['Where commands run', 'held:0040', /Where commands run/],
      ['Ask the person (clarify)', 'ag:lead/tools', /Ask the person|ask you|clarify/i],
      ['Computer use and the Agent’s desktop', 'ag:ads/activity', /creen/],
      ['Browser toolset', 'held:0042', /Browser toolset/],
      ['Connect a live Chrome', 'ag:lead/activity', /own Chrome/],
      ['Browser login vault and 1Password', 'ag:lead/tools', /1Password|vault/],
      ['Sub-agents: model, how many, depth, effort', 'st:providers', /ub-agent/],
      ['Sub-agent backends and routing', 'st:providers', /Where sub-tasks go/],
      ['Live list of running sub-agents and processes', 'route:#/chats', /Running now/],
      ['Code-work commands (/review, /diff, worktrees)', 'pop:commands', /\/review|\/diff/],
      ['MCP client', 'st:apps', /MCP/],
      ['MCP per-server tool filters', 'held:0021', /Per-app tool filters/],
      ['Connections: an App sign-in from a chat', 'route:#/conversations/c1', /needs your sign-in/],
      ['Kanban: boards, tasks, comments, worker log, orchestration', 'route:#/kanban', /Nudge dispatcher|Triage/],
      ['Kanban swarm and PR acceptance', 'ag:lead/tasks', /share one big/],
      ['Kanban alerts to home channels', 'task:t2', /Notify the paired phone/],
      ['Agents message each other', 'route:#/chats', /Team chat/],
      ['Bot Room (Agents in a group chat)', 'held:0042', /Bot Room/],
      ['Dangerous-command approval (once, this chat, always)', 'route:#/conversations/c3', /For the rest of this conversation/],
      ['Approval policy (smart guardian, never-run list)', 'ag:lead/tools', /mart guardian/],
      ['Egress and network policy', 'ag:lead/tools', /It may reach/]]],
    ['Voice', [
      ['Speech-to-text', 'st:voice', /anguage|ocabulary/],
      ['Agents read replies aloud', 'st:voice', /aloud|voice/i],
      ['Text-to-speech files', 'held:0042', /Text-to-speech files/],
      ['Live voice and the wake word', 'st:yourvoice', /ake word|ive voice/]]],
    ['Surfaces and operations', [
      ['Messaging gateways', 'held:0036', /Messaging channels/],
      ['Incoming webhooks that start an Agent', 'ag:lead/tools', /ebhook/],
      ['DM pairing and phone relay', 'st:engine', /airing|pair/],
      ['Editor integration (ACP) and the API server', 'st:apps', /Copy command/],
      ['Desktop surfaces', 'held:0042', /Desktop surfaces/],
      ['Plugins', 'held:0040', /Installing plugins/, 'st:apps'],
      ['Meeting bots (Google Meet, Teams)', 'st:apps', /Meet/],
      ['Hooks', 'st:engine', /Hooks/],
      ['Quick commands', 'ag:lead/settings', /uick command/],
      ['Profiles: create, clone, export, import', 'ag:lead/settings', /lone|Export/],
      ['Insights and analytics', 'st:usage', /Insights/],
      ['Provider limits and resets', 'st:providers', /limit|resets/],
      ['Logs', 'st:engine', /log/i],
      ['Doctor, security audit, system stats, prompt size', 'st:engine', /Run the doctor/],
      ['Backup and update', 'st:backups', /ackup/],
      ['Config and environment editors', 'adv:lead', /Held for every Agent|Apply to every Agent|Lists and groups/],
      ['URL safety, redaction, website policy', 'ag:lead/tools', /Hide secrets in what it writes/],
      ['Monitoring, typing delay, streaming', 'adv:lead', /treaming/],
      ['Pets, achievements, skins', 'st:appearance', /Pets|achievements/],
      ['Training data: trajectories, batch runs', 'st:engine', /rajector/]]]
  ];
  const ADR = { '0021': 'Every App gives all its tools, with no filter.', '0036': 'Channels left the product; people reach Agents in gtmworks.', '0040': 'Held to one safe setting for every Agent.', '0042': 'Not offered: gtmworks has its own surface for it.', '0062': 'Every Agent learns by itself; asking first is held off.' };
  GW.hermesGo = (app, where) => { const [k, v] = [where.slice(0, where.indexOf(':')), where.slice(where.indexOf(':') + 1)];
    if (k === 'route') { GW.strip.apply(v); return; }
    if (k === 'st') { GW.st.open(app, v); return; }
    if (k === 'ag') { GW.strip.apply('#/agents/' + v); return; }
    if (k === 'adv') { GW.strip.apply(`#/agents/${v}/settings`); app.mem.ag = Object.assign(app.mem.ag || {}, { tab: 'settings', sub: 'advanced' }); app.update('body'); return; }
    if (k === 'held') { GW.strip.apply('#/agents/lead/tools'); return; }
    if (k === 'rt') { const r = GW.routines.find(x => x.id === v); GW.strip.apply(`#/agents/${r.agent}/routines`); setTimeout(() => A.rtEdit && A.rtEdit(app, { dataset: { arg: v } }), 60); return; }
    if (k === 'task') { GW.strip.apply('#/kanban'); setTimeout(() => A.openTaskId(app, { dataset: { arg: v } }), 60); return; }
    if (k === 'pop') { GW.strip.apply('#/chats'); setTimeout(() => app.openPop(v, app.root.querySelector(`[data-arg="${v}"]`)), 60); return; }
    if (k === 'popfn') { GW.strip.apply(v === 'cpHead' ? '#/conversations/c1' : '#/chats'); setTimeout(() => { const a = app.root.querySelector(v === 'cpHead' ? '[data-arg="cpHead"]' : '.msg [data-arg="msgMore"]'); if (a) app.openPop(v, a); }, 60); } };
  const rows = () => GW.HERMES.flatMap(([g, L]) => L.map(r => [g, r[0], r[3] && r[1].startsWith('held:') ? r[1] : r[1], r[2], r[3]]));
  GW.hermesWhere = r => (r[4] || r[2]);
  GW.hermesRows = rows;
  ST.LIST.push(['hermes', 'Everything the Engine can do', 'Agents and Engine', 'writer', 'admin', 'hermes capability engine everything adr held where']);
  ST.sec.hermes = app => { const q = (GW.r4q('herm') || '').toLowerCase(), L = rows().filter(r => !q || r[1].toLowerCase().includes(q));
    return `<p class="ink2">All ${rows().length} things the agent engine can do, and where each one lives in gtmworks. A few are held off on purpose; each says why.</p><div class="r5-bar"><label class="sr-only" for="herm-q">Find a capability</label><input class="input input-sm" type="search" id="herm-q" placeholder="Find a capability" data-q="herm" value="${esc(GW.r4q('herm') || '')}"><span class="muted t-12">${L.length} of ${rows().length}</span></div>
      ${GW.HERMES.map(([g]) => { const G = L.filter(r => r[0] === g); return G.length ? U.sec(g, G.map(r => { const held = r[2].startsWith('held:'); return `<div class="ag-row"><span class="grow">${esc(r[1])}${held ? `<br><span class="muted t-12">${icon('lock', 12)} Held off (ADR ${r[2].slice(5)}): ${esc(ADR[r[2].slice(5)])}</span>` : ''}</span><button class="btn btn-sm m-press" data-act="hermGo" data-arg="${esc(r[4] || r[2])}">${held ? 'See the held row' : 'Open'}</button></div>`; }).join(''), { icon: 'cpu' }) : ''; }).join('')}`; };
  A.hermGo = (app, el) => GW.hermesGo(app, el.dataset.arg);
  /* Agent › Tools: the toolsets it can use, each on, or held with its reason */
  const TS = [['Terminal and background processes', 'Runs commands in the Company’s work sandbox'], ['Code execution', 'Runs short scripts to work things out'], ['Files', 'Reads and writes in its folder'], ['Search its past conversations', 'Finds what was said before (session search)'], ['Ask the person', 'Stops and asks you when it isn’t sure'], ['Web search and extract', 'Reads sites through the search key'], ['Vision', 'Looks at images and video frames']];
  const AG = GW.AG, baseTools = AG.parts.tools;
  AG.parts.tools = (app, a) => baseTools(app, a) + U.sec('Its toolsets', `<p class="muted t-12">The same for every Agent: toolsets are held to this set (ADR 0040). Browser and text-to-speech are off (ADR 0042).</p>${TS.map(([n, d]) => `<div class="ag-row"><span class="grow"><span class="semi">${esc(n)}</span><br><span class="muted t-12">${esc(d)}</span></span><span class="tag">On</span></div>`).join('')}`, { icon: 'wand' });
})();
