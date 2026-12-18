/* gtmworks · round 7 · A1, A3–A6. Accounts sign in as a person (with that person's password) and never raise a role;
   pages an Administrator owns refuse everyone else; the Viewer's Kanban has nothing to press and no crash. */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon, U = GW.u;
  const ROLE = { omar: 'admin', mona: 'manager', karim: 'member', nour: 'observer' };
  /* prototype passwords: the first name and the year */
  const PW = k => `${k}-2026`;

  /* A1. The browser starts signed in as the current person only. "View as" (the prototype's role strip) is a
     different person sitting down, so it resets the list; signing in from the You menu keeps it. */
  GW.signedIn = [GW.me];
  let signing = false;
  const baseSet = GW.setRole;
  GW.setRole = r => { baseSet(r); if (!signing) GW.signedIn = [GW.me]; else if (!GW.signedIn.includes(GW.me)) GW.signedIn.push(GW.me); };
  const signInAs = (app, k) => { signing = true; try { baseSet(ROLE[k]); } finally { signing = false; } if (!GW.signedIn.includes(k)) GW.signedIn.push(k); app.toast(`Signed in as ${GW.people[k].n}.`); };
  const pwDlg = (app, k, why) => app.openModal(`<div class="pop-head"><span class="pop-title">Sign in as ${esc(GW.people[k].n)}</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad">
      <p class="ink2">${esc(why)}</p><p class="muted t-12">${esc(GW.people[k].email)}</p>
      <label class="field-label" for="ac-pw">Password</label><input class="input" id="ac-pw" type="password" autocomplete="current-password" data-ac-pw="${k}">
      <p class="field-error" id="ac-pw-err" role="alert" hidden>That password doesn’t match. Nothing changed.</p>
      <p class="muted t-12">Prototype: each password is the first name and -2026 (for example karim-2026).</p>
      <div class="od-row"><button class="btn m-press" data-act="closeModal">Cancel</button><button class="btn btn-solid m-press" data-act="acctPwGo">Sign in</button></div></div>`, { cls: 'modal r5-dialog', label: `Sign in as ${GW.people[k].n}` });
  A.acctSwitch = (app, el) => { app.closePop(false); const k = el.dataset.arg; if (k === GW.me) return; if (!GW.signedIn.includes(k)) { app.toast('That account isn’t signed in on this browser. Use Add another account.'); return; } pwDlg(app, k, `Switching accounts signs you in as ${GW.people[k].n}, with ${GW.people[k].n}’s own role.`); setTimeout(() => { const i = app.modal && app.modal.wrap.querySelector('[data-ac-pw]'); i && i.focus(); }, 30); };
  A.acctAddGo = app => { const box = app.modal.wrap.querySelector('[data-ac-e]'), e = box.value.trim().toLowerCase(), k = Object.keys(GW.people).find(x => GW.people[x].email === e); if (!k) { box.setAttribute('aria-invalid', 'true'); app.toast('No gtmworks account uses that email. Ask an Administrator to invite it.'); return; } if (k === GW.me) { app.toast('You are already signed in as that account.'); return; } app.closeModal(false); pwDlg(app, k, `Adding ${GW.people[k].n}’s account signs you in as ${GW.people[k].n}.`); setTimeout(() => { const i = app.modal && app.modal.wrap.querySelector('[data-ac-pw]'); i && i.focus(); }, 30); };
  A.acctPwGo = app => { const i = app.modal.wrap.querySelector('[data-ac-pw]'), k = i.dataset.acPw; if (i.value !== PW(k)) { i.setAttribute('aria-invalid', 'true'); app.modal.wrap.querySelector('#ac-pw-err').hidden = false; i.focus(); GW.refused.push('acctPw'); return; } app.closeModal(false); signInAs(app, k); };
  const baseOutGo = A.acctOutGo;
  A.acctOutGo = (app, el) => { const all = el.dataset.arg === 'all', me = GW.me; if (!all && GW.signedIn.length > 1) { app.closeModal(false); GW.signedIn = GW.signedIn.filter(k => k !== me); signInAs(app, GW.signedIn[0]); GW.signedIn = GW.signedIn.filter(k => k !== me); return; } return baseOutGo(app, el); };
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches && e.target.matches('[data-ac-pw]')) { e.preventDefault(); A.acctPwGo(GW.app); } }, true);

  /* A4. Home › Export: Administrators only */
  const baseHome = S.home.body;
  S.home.body = app => { const h = baseHome(app), p = (app.mem.hm || {}).page; if (!GW.atLeast('admin') && ['export', 'guests', 'reported', 'newco'].includes(p)) return h.replace(/(<div class="ag-in r5-in"[^>]*>)[\s\S]*<\/div><\/div><\/div>$/, `$1<p class="refused">${icon('lock', 14)}<span>Only an Administrator can ${p === 'export' ? 'export every board' : 'open this page'}. Ask Omar if you need it.</span></p></div></div></div>`); return h; };

  /* A5–A6. Kanban for a Viewer: no task the Viewer can't see, nothing to press in the task window */
  const baseK = S.kanban.body;
  S.kanban.body = app => {
    if (app.s.task) { const t = GW.tasks.find(x => x.id === app.s.task); if (!t || (GW.viewerOnly() && t.a && !GW.mayWork(t.a))) { app.s.task = null; const sh = app.root.querySelector('.shell'); if (sh) sh.dataset.peek = 0; } }
    let h = baseK(app);
    if (!GW.atLeast('writer') && app.s.task) {
      h = h.replace(/<button class="btn btn-icon m-press" data-act="pop" data-arg="taskActions"[^>]*>[\s\S]*?<\/button>/, '')
        .replace(/<section class="sec"><div class="sec-head">(?:(?!<section).)*?<h3>Actions<\/h3>[\s\S]*?<\/section>/, '')
        .replace(/<div class="comment-new">[\s\S]*?<\/div><\/div>/, `<p class="refused">${icon('lock', 14)}<span>Viewers read tasks; commenting needs a Contributor.</span></p>`)
        .replace(/<footer class="peek-foot">[\s\S]*?<span class="grow"><\/span>/, '<footer class="peek-foot"><span class="grow"></span>');
    }
    return h;
  };
})();
