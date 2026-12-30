/* gtmworks · round 8 · C. Working homes for the rest.
   18: the bell marks one card's notifications read. 19: Settings › Providers lists where sub-tasks go; Your account
   lists your webhooks next to your Board API tokens. */
(function () {
  const GW = window.GW, A = GW.acts, esc = GW.esc, icon = GW.icon, U = GW.u, ST = GW.st;
  const redraw = app => ST.draw(app);

  /* ── 18. The bell: "Mark card read" on each card that has unread notifications (an icon button since round 9) ── */
  if (GW.pops.bell && GW.notes) {
    const baseBell = GW.pops.bell;
    GW.pops.bell = (app, ...r) => { const s = baseBell(app, ...r); let h = s.html;
      const cards = [...new Set(GW.notes.filter(n => n.card && n.unread).map(n => n.card))];
      cards.forEach(cid => { const first = GW.notes.find(n => n.card === cid && h.includes(`data-act="ntOpen" data-arg="${n.id}"`)); if (!first) return;
        /* round 9: one icon button on the group's first notification, not a separate line */
        const at = h.indexOf(`data-act="ntOpen" data-arg="${first.id}"`), end = h.indexOf('</button>', at) + 9; if (end < 9) return;
        const t = (GW.cards[cid] || {}).t || 'this card', n = GW.notes.filter(x => x.card === cid && x.unread).length, label = `Mark ${n} on “${t}” read`;
        h = h.slice(0, end) + `<button class="btn btn-icon btn-sm m-press r9-ntcard" data-act="ntCardRead" data-arg="${esc(cid)}" aria-label="${esc(label)}" title="${esc(label)}">${icon('check', 14)}</button>` + h.slice(end); });
      s.html = h; return s; };
    A.ntCardRead = (app, el) => { const cid = el.dataset.arg, was = GW.notes.filter(n => n.card === cid && n.unread); was.forEach(n => { n.unread = false; }); app.refreshPop();
      const sync = () => { const k = GW.notes.filter(n => n.unread).length, c = app.root.querySelector('.bell .count'); if (c) { c.textContent = k || ''; c.hidden = !k; } }; sync();
      app.toast(`Marked ${was.length} on “${(GW.cards[cid] || {}).t || 'this card'}” as read.`, () => { was.forEach(n => { n.unread = true; }); app.refreshPop(); sync(); }); };
  }

  /* ── 19. Settings › Providers: where sub-tasks go ── */
  GW.subRoutes = GW.subRoutes || [
    { kind: 'Web reading and research', to: 'lead', model: 'Claude Haiku 5.5' },
    { kind: 'Code work in the sandbox', to: 'copy', model: 'Claude Sonnet 5.5' },
    { kind: 'Checking images and ads', to: 'ads', model: 'GPT vision' }
  ];
  const routeRows = can => GW.subRoutes.map((r, i) => `<div class="ag-row"><span class="grow">${esc(r.kind)} <span class="muted t-12">→ ${esc(GW.agent(r.to).n)} · ${esc(r.model)}</span></span>${can ? `<button class="btn btn-sm m-press" data-act="subRm" data-arg="${i}" aria-label="Remove the route for ${esc(r.kind)}">Remove</button>` : ''}</div>`).join('');
  if (ST.sec.providers) {
    const baseProv = ST.sec.providers;
    ST.sec.providers = app => { const can = GW.atLeast('manager'), f = app.mem.subNew;
      return baseProv(app) + U.sec('Where sub-tasks go', `<p class="ink2 t-12">When an Agent hands part of a job to a sub-agent, this list decides which Agent profile and model take it. The first match wins.</p>${routeRows(can)}
        ${can ? (f ? `<div class="od-row ag-wrap"><label class="sr-only" for="sub-k">Kind of sub-task</label><input class="input input-sm" id="sub-k" placeholder="Kind of sub-task, like “Translating to Arabic”" data-sub-k><label class="sr-only" for="sub-a">Agent</label><select class="input input-sm" id="sub-a" data-sub-a>${GW.agents.map(a => `<option value="${a.id}">${esc(a.n)}</option>`).join('')}</select><button class="btn btn-sm btn-solid m-press" data-act="subAdd">Add</button><button class="btn btn-sm m-press" data-act="subCancel">Cancel</button></div>` : `<button class="btn btn-sm m-press" data-act="subNew">${icon('plus', 14)}Add a route</button>`) : '<p class="muted t-12">Managers and Administrators change these routes.</p>'}`, { icon: 'merge', find: 'Where sub-tasks go' }); };
    ST.controls && ST.controls.providers && ST.controls.providers.push('Where sub-tasks go');
  }
  Object.assign(A, {
    subNew(app) { app.mem.subNew = true; redraw(app); setTimeout(() => { const i = document.querySelector('[data-sub-k]'); i && i.focus(); }, 30); },
    subCancel(app) { app.mem.subNew = false; redraw(app); },
    subAdd(app) { const k = document.querySelector('[data-sub-k]'), a = document.querySelector('[data-sub-a]'); if (!k || !k.value.trim()) { k && k.setAttribute('aria-invalid', 'true'); k && k.focus(); return; }
      const ag = GW.agent(a.value), r = { kind: k.value.trim().slice(0, 60), to: ag.id, model: ag.model || 'its own model' }; GW.subRoutes.push(r); app.mem.subNew = false; redraw(app);
      app.toast(`Sub-tasks of the kind “${r.kind}” now go to ${ag.n}.`, () => { GW.subRoutes.splice(GW.subRoutes.indexOf(r), 1); redraw(app); }); },
    subRm(app, el) { const i = +el.dataset.arg, r = GW.subRoutes.splice(i, 1)[0]; if (!r) return; redraw(app); app.toast(`Removed the route for “${r.kind}”.`, () => { GW.subRoutes.splice(i, 0, r); redraw(app); }); }
  });

  /* ── 19. Your account: your webhooks, next to your Board API tokens ── */
  GW.myHooks = GW.myHooks || {};
  const HK = () => (GW.myHooks[GW.me] = GW.myHooks[GW.me] || (GW.me === 'omar' ? [{ url: 'https://hooks.pqlearn.example/cards', events: 'Card moved, card made' }] : []));
  if (ST.sec.account) {
    const baseAcc = ST.sec.account;
    ST.sec.account = app => { const h = baseAcc(app), f = app.mem.hookNew;
      const sec = U.sec('Your webhooks', `<p class="ink2 t-12">gtmworks calls these addresses when something happens on the boards you can see. They use your Board API tokens’ access.</p>${HK().map((w, i) => `<div class="ag-row"><code class="grow">${esc(w.url)}</code><span class="muted t-12">${esc(w.events)}</span><button class="btn btn-sm m-press" data-act="myHookDel" data-arg="${i}" aria-label="Delete the webhook ${esc(w.url)}">Delete</button></div>`).join('') || '<p class="muted t-12">No webhooks yet.</p>'}
        ${f ? `<div class="od-row ag-wrap"><label class="sr-only" for="mh-u">Address</label><input class="input input-sm" id="mh-u" type="url" placeholder="https://…" data-mh-u><label class="sr-only" for="mh-e">Events</label><select class="input input-sm" id="mh-e" data-mh-e><option>Card moved</option><option>Card made</option><option>Comment added</option><option>Card moved, card made</option></select><button class="btn btn-sm btn-solid m-press" data-act="myHookAdd">Add</button><button class="btn btn-sm m-press" data-act="myHookCancel">Cancel</button></div>` : `<button class="btn btn-sm m-press" data-act="myHookNew">${icon('plus', 14)}Add a webhook</button>`}`, { icon: 'link', find: 'Webhooks' });
      const at = h.indexOf('Board API tokens'); if (at < 0) return h + sec;
      const next = h.indexOf('<section', at); return next < 0 ? h + sec : h.slice(0, next) + sec + h.slice(next); };
  }
  Object.assign(A, {
    myHookNew(app) { app.mem.hookNew = true; redraw(app); setTimeout(() => { const i = document.querySelector('[data-mh-u]'); i && i.focus(); }, 30); },
    myHookCancel(app) { app.mem.hookNew = false; redraw(app); },
    myHookAdd(app) { const u = document.querySelector('[data-mh-u]'), e = document.querySelector('[data-mh-e]'); if (!u || !/^https:\/\/\S+\.\S+/.test(u.value.trim())) { u && u.setAttribute('aria-invalid', 'true'); u && u.focus(); app.toast('A webhook address starts with https:// and has a dot.'); return; }
      const w = { url: u.value.trim(), events: e.value }; HK().push(w); app.mem.hookNew = false; redraw(app); app.toast('Webhook added. gtmworks sends a test call now.', () => { HK().splice(HK().indexOf(w), 1); redraw(app); }); },
    myHookDel(app, el) { const i = +el.dataset.arg, w = HK().splice(i, 1)[0]; if (!w) return; redraw(app); app.toast('Webhook deleted.', () => { HK().splice(i, 0, w); redraw(app); }); }
  });
})();
