/* gtmworks · round 8 · C. Conversations.
   16: `/loop` makes a routine with a shelf row and Stop; `/plan` turns on plan mode, shown as a chip above the box.
   19: the FEATURES homes that had none: the "tasks done" note on a sidebar row, "Connect a new tool to an agent" in the
   + menu, "Add a link to it instead" after a failed send, the Team chat starter buttons, and the Inbox
   "Agent can't start" card with a way to Providers. */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon;
  const CV = id => (GW.allConvos || []).find(c => c.id === id);
  const TT = app => (app.mem.cp || {})[app.s.convo];
  const agentN = id => (GW.agent(id) || { n: 'the Agent' }).n;

  /* ── 16. /loop and /plan in a private conversation ── */
  const EVERY = { min: 1, mins: 1, minute: 1, minutes: 1, hour: 60, hours: 60, h: 60, day: 1440, days: 1440 };
  const baseSend = A.cpSend;
  A.cpSend = (app, ...r) => {
    const i = app.root.querySelector('[data-cp-in]'), v = (i && i.value.trim()) || '', c = CV(app.s.convo), m = /^\/(loop|plan)\b\s*([\s\S]*)$/i.exec(v);
    if (!m || !c) return baseSend(app, ...r);
    const t = TT(app); if (!t) return baseSend(app, ...r);
    t.todo = t.todo || []; t.jobs = t.jobs || [];
    if (m[1].toLowerCase() === 'loop') {
      const rest = m[2].trim(), ev = /every\s+(\d+)?\s*(min(?:ute)?s?|hours?|h|days?)\b/i.exec(rest), n = ev ? +(ev[1] || 1) : 10, unit = ev ? ev[2].toLowerCase() : 'min';
      const mins = n * (EVERY[unit] || 1), what = (rest.replace(ev ? ev[0] : '', '').trim() || 'Check in on this conversation’s work').replace(/^[,:\s]+/, '');
      const label = mins % 1440 === 0 ? `${mins / 1440} day${mins === 1440 ? '' : 's'}` : mins % 60 === 0 ? `${mins / 60} hour${mins === 60 ? '' : 's'}` : `${mins} min`;
      const id = 'rt' + Date.now().toString(36);
      (GW.routines = GW.routines || []).push({ id, agent: c.a, name: `Loop: ${what.slice(0, 40)}`, what, sched: { kind: 'every', every: mins }, on: true, last: 'Not yet', ok: true, result: '', deliver: { to: 'private', convo: c.id }, fail: { to: 'private' }, by: GW.me, loop: true });
      t.jobs.push([`Loop · every ${label}: ${what}`, 'loop', id]);
      i.value = ''; app.mem.cpShelfOpen = true; app.update('body');
      app.toast(`Loop made: ${agentN(c.a)} repeats it every ${label}. Stop it from the shelf or in Routines.`, () => { const k = t.jobs.findIndex(j => j[2] === id); if (k >= 0) t.jobs.splice(k, 1); GW.routines = GW.routines.filter(x => x.id !== id); app.update('body'); });
      return;
    }
    t.plan = true; i.value = m[2].trim(); app.update('body');
    if (m[2].trim()) { const box = app.root.querySelector('[data-cp-in]'); if (box) { box.value = m[2].trim(); baseSend(app, ...r); } }
    app.toast(`Plan mode on. ${agentN(c.a)} writes the plan first and waits for your OK before it acts.`);
  };
  /* stopping a loop's shelf row also switches its routine off */
  const baseStop = A.csStop;
  A.csStop = (app, el, ...r) => { const t = TT(app), j = t && t.jobs[+el.dataset.arg]; if (j && j[1] === 'loop') { const rt = (GW.routines || []).find(x => x.id === j[2]); if (rt) rt.on = false; } return baseStop(app, el, ...r); };
  Object.assign(A, {
    cpPlanOk(app) { const t = TT(app); if (!t) return; t.plan = false; app.update('body'); app.toast('Plan approved. Lead carries it out now.'); },
    cpPlanOff(app) { const t = TT(app); if (!t) return; t.plan = false; app.update('body'); app.toast('Plan mode off. It acts without waiting.'); }
  });
  const baseBody = S.convo.body;
  S.convo.body = app => { const h = baseBody(app), t = TT(app), c = CV(app.s.convo); if (!t || !t.plan || !c || !GW.ownConvo(c)) return h;
    const chip = `<div class="center-col r8-plan" role="status"><span class="chip is-on">${icon('list', 14)}Plan mode: waits for your OK</span><span class="grow"></span><button class="btn btn-sm btn-fill m-press" data-act="cpPlanOk">OK, go ahead</button><button class="btn btn-sm m-press" data-act="cpPlanOff">Turn off</button></div>`;
    return h.replace('<div class="center-col composer-wrap">', chip + '<div class="center-col composer-wrap">'); };

  /* ── 19. "tasks done" on a sidebar conversation row, in place of the time ── */
  const DONE = { c2: 2, c4: 3 };
  Object.entries(DONE).forEach(([id, n]) => { const c = CV(id); if (c) c.tasksDone = n; });
  GW.tasksDoneOf = c => { const full = c && (GW.convoOf ? GW.convoOf(c) : c); return full && full.tasksDone; };

  /* ── 19. + menu: Connect apps with its counts, and "Connect a new tool to an agent" ── */
  const basePlus = GW.pops.plus;
  GW.pops.plus = app => { const s = basePlus(app), apps = GW.apps || [], on = apps.filter(x => x[2] === 'Connected').length, wait = apps.filter(x => /wait|sign/i.test(x[2])).length;
    s.html = s.html.replace(/(<button[^>]*data-act="stOpen" data-arg="apps"[\s\S]*?<\/button>)/, m => m.replace(/(<span class="mi-label">)([^<]*)(<\/span>)/, `$1$2 <span class="muted t-12">· ${on} connected${wait ? `, ${wait} waiting` : ''}</span>$3`)
      + GW.mi({ n: 'Connect a new tool to an agent', i: 'plug', act: 'stOpen', arg: 'apps', hint: 'Settings › Apps' }));
    return s; };

  /* ── 19. after a failed send: Send again, or add a link to it instead ── */
  if (GW.cpCard) { const baseCard = GW.cpCard;
    GW.cpCard = (app, m, i, c) => { const h = baseCard(app, m, i, c); return m.kind === 'unsent' ? h.replace(/(data-act="ctSend"[^>]*>[^<]*<\/button>)/, `$1<button class="btn btn-sm m-press" data-act="linkAdd">${icon('link', 14)}Add a link to it instead</button>`) : h; }; }

  /* ── 19. Team chat starter buttons (they fill the box; nothing is sent until you press Send) ── */
  const STARTERS = [['Set priorities', 'Lead, set this week’s priorities from the Content Calendar and the late cards.'], ['Plan a campaign', 'Lead, plan a two-week campaign for the December course: channels, posts and budget.'], ['Review a draft', 'Lead, review the December course launch email draft and list what to fix.']];
  A.tcStarter = (app, el) => { const s = STARTERS.find(x => x[0] === el.dataset.arg), t = app.root.querySelector('[data-composer]'); if (!s || !t) return; t.value = s[1]; t.focus(); t.dispatchEvent(new Event('input', { bubbles: true })); };
  const baseChats = S.chats.body;
  S.chats.body = app => { const h = baseChats(app); if (!GW.atLeast('writer') || !/data-composer/.test(h)) return h;
    return h.replace('<div class="center-col composer-wrap">', `<div class="center-col composer-wrap"><div class="ag-chips r8-starters" role="group" aria-label="Start from">${STARTERS.map(([n]) => `<button class="chip m-press" data-act="tcStarter" data-arg="${esc(n)}">${esc(n)}</button>`).join('')}</div>`); };

  /* ── 19. Inbox: "Ads Analyst can't start", with a way to Providers ── */
  GW.inbox.push({ id: 'ks1', kind: 'nostart', g: 'Today', who: 'ads', s: 'Ads Analyst can’t start', ctx: 'OpenAI hit its limit, and no other provider is set for Ads Analyst. Its routines wait until 6:00 PM.', time: '11:05', wait: true, for: 'omar' });
  const baseIb = S.inbox.body;
  S.inbox.body = app => baseIb(app).replace(/(<article class="ibx-row[^"]*" data-ibx="ks1">[\s\S]*?)(<\/article>)/, (m, a, b) => /data-act="settingsGo"/.test(a) ? m : `${a}<div class="ibx-acts"><button class="btn btn-fill m-press" data-act="ksProviders" data-arg="ks1">Open Providers</button><button class="btn btn-fill m-press" data-act="ksWait" data-arg="ks1">Wait until 6:00 PM</button></div>${b}`);
  Object.assign(A, {
    ksProviders(app) { app.go('settings', {}, '#/settings/providers'); if (GW.st && GW.st.open) GW.st.open(app, 'providers'); },
    ksWait(app) { const i = GW.inbox.find(x => x.id === 'ks1'); if (!i) return; i.done = true; i.wait = false; app.render(); app.toast('Ads Analyst waits until OpenAI is back at 6:00 PM.', () => { i.done = false; i.wait = true; app.render(); }); }
  });
})();
