/* gtmworks · round 7 · D27–D28. The Company's visibility and deletion, the account page's missing switches, guests
   split by how many boards they're on, invite by email with a note, Help with a guide and a contact form, one held note
   for Inbox/Planner/Split screen (decision 0201), and the Settings fixes (Find a setting opens on Enter, the Agent
   Settings save bar while typing, Apps with no match, the Engine dashboard). */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon, U = GW.u, ST = GW.st;
  const redraw = app => ST.draw(app);
  GW.co = GW.co || { vis: 'Private', deleted: false };
  GW.me7 = GW.me7 || {};
  const ME = () => (GW.me7[GW.me] = GW.me7[GW.me] || { motion: false, suggest: true, mkt: false, cookies: { analytics: false }, tokens: [], labs: { prompts: false, voice: true } });
  const sw = (on, act, arg, label, sub, dis) => `<button class="mi m-press r7-sw" role="switch" aria-checked="${!!on}" data-act="${act}" data-arg="${arg}"${dis ? ' disabled' : ''}><span class="mi-label mi-two"><span>${label}</span>${sub ? `<span class="sub">${sub}</span>` : ''}</span><span class="switch" aria-hidden="true"></span></button>`;

  /* ── Settings › Company: visibility and Delete this Company ── */
  const baseCo = ST.sec.company;
  ST.sec.company = app => { const ad = GW.atLeast('admin');
    return baseCo(app) + U.sec('Who can find this Company', `<p class="ink2 t-12">Private: only people invited see it. Public: anyone at your email domain can ask to join.</p>${U.seg('Visibility', [['Private', 'Private'], ['Public', 'Public']], GW.co.vis, 'r7co.vis')}${ad ? '' : '<p class="muted t-12">Only an Administrator can change this.</p>'}`, { icon: 'lock', find: 'Company visibility' })
      + U.sec('Delete this Company', `<p class="ink2 t-12">Deletes every board, conversation, file and Agent of ${esc(GW.company.name)}. Nobody can undo it. Export everything first from Home › Export.</p><button class="btn btn-danger m-press ag-start" data-act="coDelete">Delete ${esc(GW.company.name)}…</button>`, { icon: 'trash', find: 'Delete Company' }); };
  GW.r4on('r7co', (app, k, v) => { if (!GW.atLeast('admin')) { app.toast('Only an Administrator can change this.'); redraw(app); return; } const old = GW.co[k]; GW.co[k] = v; redraw(app); app.toast(`${GW.company.name} is ${v} now.`, () => { GW.co[k] = old; redraw(app); }); });
  Object.assign(A, {
    coDelete(app) { app.openModal(`<div class="pop-head"><span class="pop-title">Delete ${esc(GW.company.name)} for good?</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad"><p>Type <b>${esc(GW.company.name)}</b> to confirm. Every board, conversation and Agent goes with it.</p><label class="sr-only" for="co-del">Company name</label><input class="input" id="co-del" data-co-del autocomplete="off"><div class="od-row"><button class="btn m-press" data-act="closeModal">Cancel</button><button class="btn btn-danger m-press" data-act="coDeleteGo">Delete the Company</button></div></div>`, { cls: 'modal r5-dialog', label: 'Delete the Company' }); },
    coDeleteGo(app) { const i = app.modal.wrap.querySelector('[data-co-del]'); if (i.value.trim() !== GW.company.name) { i.setAttribute('aria-invalid', 'true'); app.toast('The name doesn’t match, so nothing was deleted.'); return; } app.closeModal(false); app.toast(`In a prototype nothing is deleted: on the install, ${GW.company.name} would be scheduled for deletion in 7 days, and Omar emailed.`); }
  });

  /* ── Settings › Members: invite by email with a note ── */
  GW.invites = GW.invites || [];
  const baseMem = ST.sec.members;
  ST.sec.members = app => { const can = GW.atLeast('manager');
    return baseMem(app) + U.sec('Invite by email', `${can ? `<div class="od-row ag-wrap"><div class="od-field grow"><label class="field-label" for="inv-e">Email</label><input class="input" id="inv-e" type="email" placeholder="name@company.com" data-inv-e></div><div class="od-field">${U.sel('inv-r', 'Role', [['Contributor', 'Contributor'], ['Viewer', 'Viewer'], ...(GW.atLeast('admin') ? [['Manager', 'Manager']] : [])], 'Contributor', 'r7inv.r')}</div></div><label class="field-label" for="inv-n">A note (optional)</label><textarea class="input" id="inv-n" rows="2" data-inv-n placeholder="Hi! Join us to plan the January launch."></textarea><button class="btn btn-solid m-press ag-start" data-act="invSend">Send the invitation</button>` : '<p class="muted t-12">A Manager or an Administrator invites people.</p>'}
      ${GW.invites.map((x, i) => `<div class="ag-row"><span class="grow">${esc(x.e)} <span class="muted t-12">· ${esc(x.r)} · invited ${esc(x.when)}${x.n ? ` · “${esc(x.n)}”` : ''}</span></span>${can ? `<button class="btn btn-sm m-press" data-act="invCancel" data-arg="${i}">Cancel</button>` : ''}</div>`).join('')}`, { icon: 'mail', find: 'Invite by email' }); };
  GW.r4on('r7inv', () => {});
  Object.assign(A, {
    invSend(app) { const w = GW.host(app), e = w.querySelector('[data-inv-e]'), v = e.value.trim(); if (!/^\S+@\S+\.\S+$/.test(v)) { e.setAttribute('aria-invalid', 'true'); e.focus(); app.toast('Write a full email address.'); return; } GW.invites.unshift({ e: v, r: w.querySelector('#inv-r').value, n: w.querySelector('[data-inv-n]').value.trim(), when: 'just now' }); redraw(app); app.toast(`Invitation sent to ${v}.`); },
    invCancel(app, el) { const x = GW.invites.splice(+el.dataset.arg, 1)[0]; redraw(app); app.toast(`Cancelled the invitation to ${x.e}.`, () => { GW.invites.splice(+el.dataset.arg, 0, x); redraw(app); }); }
  });

  /* ── Settings › Your account: the switches TRELLO-GAPS lists ── */
  const baseAcc = ST.sec.account;
  ST.sec.account = app => { const m = ME();
    return baseAcc(app)
      + U.sec('How gtmworks behaves for you', `${sw(m.motion, 'meFlag', 'motion', 'Reduce motion', 'Fades instead of slides and grows, everywhere.')}${sw(m.suggest, 'meFlag', 'suggest', 'Show suggested actions', 'Lead’s next steps on Numbers and its suggestions in Automation.')}${sw(m.mkt, 'meFlag', 'mkt', 'Marketing emails', 'News about gtmworks, at most once a month.')}`, { icon: 'user', find: 'Reduce motion' })
      + U.sec('Cookies and privacy', `<div class="ag-row"><span class="grow">Cookie settings <span class="muted t-12">· necessary always on · analytics ${m.cookies.analytics ? 'on' : 'off'}</span></span><button class="btn btn-sm m-press" data-act="meCookies">Change</button></div><div class="ag-row"><span class="grow">Your data <span class="muted t-12">· everything gtmworks keeps about you, as a file</span></span><button class="btn btn-sm m-press" data-act="meData">Download your data</button></div><div class="ag-row"><span class="grow">Privacy</span><button class="btn btn-sm m-press" data-act="mePrivacy">Read the privacy note</button></div>`, { icon: 'lock', find: 'Cookie settings' })
      + U.sec('Board API tokens', `<p class="ink2 t-12">For your own scripts that read or change boards as you. A token is shown once.</p>${m.tokens.map((t, i) => `<div class="ag-row"><code class="grow">${esc(t.n)} · gtm_…${esc(t.tail)}</code><span class="muted t-12">${esc(t.when)}</span><button class="btn btn-sm btn-danger m-press" data-act="meTokRevoke" data-arg="${i}">Revoke</button></div>`).join('') || '<p class="muted t-12">No tokens.</p>'}${m.newTok ? `<p class="ok-note" role="status">Copy it now: <code>${esc(m.newTok)}</code> <button class="btn btn-sm m-press" data-act="copyText" data-arg="${esc(m.newTok)}">Copy</button></p>` : ''}<div class="od-row"><label class="sr-only" for="tok-n">Token name</label><input class="input input-sm grow" id="tok-n" placeholder="Name, e.g. weekly report script" data-tok-n><button class="btn btn-sm m-press" data-act="meTokNew">Make a token</button></div>`, { icon: 'key', find: 'Board API tokens' })
      + U.sec('Labs', `<p class="ink2 t-12">Early features you can try. They may change.</p>${sw(m.labs.prompts, 'meLab', 'prompts', 'Prompt suggestions while you type')}${sw(m.labs.voice, 'meLab', 'voice', 'Live voice with Agents')}`, { icon: 'wand', find: 'Labs' }); };
  const motion = () => document.documentElement.classList.toggle('r7-reduce', !!ME().motion);
  Object.assign(A, {
    meFlag(app, el) { const k = el.dataset.arg, m = ME(); m[k] = !m[k]; if (k === 'motion') motion(); redraw(app); app.toast({ motion: m.motion ? 'Motion reduced: fades only.' : 'Motion back to normal.', suggest: m.suggest ? 'Suggested actions are back.' : 'Suggested actions hidden for you.', mkt: m.mkt ? 'You’ll get gtmworks news.' : 'No marketing emails.' }[k]); },
    meLab(app, el) { const m = ME(); m.labs[el.dataset.arg] = !m.labs[el.dataset.arg]; redraw(app); },
    meCookies(app) { const m = ME(); app.openModal(`<div class="pop-head"><span class="pop-title">Cookie settings</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad">${sw(true, 'noop', '', 'Necessary', 'Sign-in and security. Always on.', true)}${sw(m.cookies.analytics, 'meCookie', 'analytics', 'Analytics', 'How screens are used, without your content.')}<div class="od-row"><span class="grow"></span><button class="btn btn-solid m-press" data-act="closeModal">Done</button></div></div>`, { cls: 'modal r5-dialog', label: 'Cookie settings' }); },
    meCookie(app) { const m = ME(); m.cookies.analytics = !m.cookies.analytics; app.closeModal(false); A.meCookies(app); redraw(app); },
    meData(app) { GW.download(`gtmworks-${GW.me}-data.json`, JSON.stringify({ person: GW.people[GW.me], preferences: ME(), cards: Object.entries(GW.cards).filter(([, c]) => (c.m || []).includes(GW.me)).map(([id, c]) => ({ id, t: c.t })) }, null, 2)); app.toast('Downloaded your data.'); },
    mePrivacy(app) { app.openModal(`<div class="pop-head"><span class="pop-title">Privacy</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad"><ul class="ag-lines"><li>Your Company’s content stays on its own install.</li><li>Agents send text to the model provider you connected, nothing else.</li><li>gtmworks keeps sign-in records for 90 days.</li><li>You can download or delete your data at any time.</li></ul></div>`, { cls: 'modal r5-dialog', label: 'Privacy' }); },
    meTokNew(app) { const w = GW.host(app), i = w.querySelector('[data-tok-n]'), n = i.value.trim(); if (!n) { i.setAttribute('aria-invalid', 'true'); i.focus(); return; } const tok = 'gtm_' + Math.random().toString(36).slice(2, 14); ME().tokens.unshift({ n, tail: tok.slice(-4), when: 'made just now' }); ME().newTok = tok; redraw(app); },
    meTokRevoke(app, el) { const m = ME(), t = m.tokens.splice(+el.dataset.arg, 1)[0]; m.newTok = null; redraw(app); app.toast(`Revoked “${t.n}”. Scripts using it stop working now.`); }
  });
  motion();
  /* "Show suggested actions" off hides Lead's next steps on Numbers */
  const baseNb = S.numbers.body; S.numbers.body = app => { const h = baseNb(app); return ME().suggest ? h : h.replace(/<div class="r6-next[^"]*" data-next="[^"]*">[\s\S]*?<\/details><\/div>/g, ''); };

  /* ── Home › Guests: single-board and multi-board ── */
  const baseHome = S.home.body;
  S.home.body = app => { const h = baseHome(app), p = (app.mem.hm || {}).page; if (p !== 'guests' || !GW.atLeast('admin')) return h;
    const row = (g, i) => `<div class="ag-row"><span class="grow"><span class="semi">${esc(g.n)}</span> <span class="muted t-12">${esc(g.email)} · ${g.boards.map(esc).join(', ')}</span></span><button class="btn btn-sm btn-danger m-press" data-act="hmGuestRm" data-arg="${i}">Remove guest</button></div>`;
    const one = GW.guests.map((g, i) => [g, i]).filter(([g]) => g.boards.length === 1), many = GW.guests.map((g, i) => [g, i]).filter(([g]) => g.boards.length > 1);
    return h.replace(/(<div class="ag-in r5-in"[^>]*>)[\s\S]*<\/div><\/div><\/div>$/, `$1${U.sec(`Single-board guests · ${one.length}`, one.map(([g, i]) => row(g, i)).join('') || U.empty('No single-board guests.'), { icon: 'users', sub: 'On one board. They don’t count as Company members.' })}${U.sec(`Multi-board guests · ${many.length}`, many.map(([g, i]) => row(g, i)).join('') || U.empty('No multi-board guests.'), { icon: 'users', sub: 'On two or more boards. Each counts as a member for billing.' })}</div></div></div>`); };

  /* ── Help: a guide and a contact form ── */
  const baseHelp = GW.pops.help;
  GW.pops.help = app => { const s = baseHelp(app); s.html = s.html.replace(/(<button[^>]*data-act="outLink"[^>]*>)/, `${GW.mi({ n: 'Guide: your first week', i: 'book', act: 'helpGuide' })}${GW.mi({ n: 'Contact us', i: 'mail', act: 'helpContact' })}$1`); return s; };
  Object.assign(A, {
    helpGuide(app) { app.closePop(false); app.openModal(`<div class="pop-head"><span class="pop-title">${icon('book', 16)} Your first week in gtmworks</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad"><ol class="r5-steps"><li><b>Chats:</b> tell Lead what you want this week. It makes tasks for the other Agents.</li><li><b>Inbox:</b> approve what an Agent asks before it spends money or publishes.</li><li><b>Work › Plan:</b> your team’s board. Press ? there for every key.</li><li><b>Work › Kanban:</b> watch the Agents’ tasks move.</li><li><b>Numbers:</b> see results, and approve Lead’s next step.</li></ol><div class="od-row"><span class="grow"></span><button class="btn btn-solid m-press" data-act="closeModal">Got it</button></div></div>`, { cls: 'modal r5-dialog', label: 'Guide' }); },
    helpContact(app) { app.closePop(false); app.openModal(`<div class="pop-head"><span class="pop-title">${icon('mail', 16)} Contact us</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad"><div class="od-field">${U.sel('hc-t', 'About', [['q', 'A question'], ['bug', 'Something is broken'], ['idea', 'An idea']], 'q', 'r7hc.t')}</div><label class="field-label" for="hc-m">Message</label><textarea class="input" id="hc-m" rows="4" data-hc-m></textarea><div class="od-row"><button class="btn m-press" data-act="closeModal">Cancel</button><button class="btn btn-solid m-press" data-act="helpSend">Send</button></div></div>`, { cls: 'modal r5-dialog', label: 'Contact us' }); },
    helpSend(app) { const m = app.modal.wrap.querySelector('[data-hc-m]'); if (!m.value.trim()) { m.setAttribute('aria-invalid', 'true'); m.focus(); return; } app.closeModal(false); app.toast(`Sent. We answer within a working day at ${GW.people[GW.me].email}.`); }
  });
  GW.r4on('r7hc', () => {});

  /* ── one held note: Inbox, Planner and Split screen (decision 0201) ── */
  const baseIbx = S.inbox.panel;
  S.inbox.panel = (app, inDrawer) => baseIbx(app, inDrawer).replace(/(<p class="ctx-note">)/, `<p class="ctx-note r7-held">${icon('info', 12)} Trello’s Inbox, Planner and Split screen are not in gtmworks, on purpose (decision 0201): this Inbox holds what waits on you, and Work keeps Plan and Kanban side by side.</p>$1`);

  /* ── Settings fixes ── */
  /* Find a setting: Enter opens the first match */
  document.addEventListener('keydown', e => { if (e.key !== 'Enter' || !e.target.matches || !e.target.matches('[data-st-find]')) return; const first = GW.host(GW.app).querySelector('.st-results [data-act]'); if (first) { e.preventDefault(); first.click(); } }, true);
  /* the Agent Settings tab: the save bar shows while you type, not only after you leave the field */
  let t0; document.addEventListener('input', e => { const t = e.target; if (!t.matches || !t.matches('#as-n, #as-ab, #as-soul')) return; clearTimeout(t0); t0 = setTimeout(() => t.dispatchEvent(new Event('change', { bubbles: true })), 250); });
  /* Apps with no match: offer to add one */
  const baseApps = ST.sec.apps;
  ST.sec.apps = app => baseApps(app).replace(/(<div class="ag-empty"><p>No app matches[\s\S]*?<\/p>)(<\/div>)/, `$1<div class="od-row"><button class="btn btn-sm btn-fill m-press" data-act="mcOpen">${icon('plus', 14)}Add your own tool</button><button class="btn btn-sm m-press" data-act="agOpen" data-arg="lead|tools">See what Lead’s skills reach</button></div>$2`);
  /* Engine › Open the Engine dashboard opens it */
  const baseT = A.toastArg;
  A.toastArg = (app, el, e) => { const t = (el && el.dataset.arg) || ''; if (/^The Engine dashboard opens/.test(t)) return A.outLink(app, { dataset: { arg: `${location.href.split('#')[0]}#/settings/engine|the Engine dashboard` } }); return baseT(app, el, e); };
})();
