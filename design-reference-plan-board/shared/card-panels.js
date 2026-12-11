/* gtmworks Plan board · Part B · every popover and panel the open card opens.
   Add menu, labels (Part A's label manager at 304), dates, checklist add, members, attach, cover, custom fields,
   Power-Ups, automation, the ⋯ actions menu with Move / Copy / Mirror / Share / Archive, and the small editor menus.
   Loaded after card.js; ADDS panels to GW.panels and changes none of Part A's. */
(function () {
  const GW = window.GW, t = GW.t, esc = GW.esc, icon = GW.icon, P = GW.panels, Pop = GW.Pop, D = GW.data, CB = GW.Card, Board = GW.Board;
  const isAr = GW.isAr, isRTL = GW.isRTL;
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const listById = id => D.lists.find(l => l.id === id);
  let nid = 1; const newCardId = () => 'cb' + (nid++) + '-' + Date.now().toString(36).slice(-4);
  const keepFocus = (ctx, sel) => { const n = ctx.el && ctx.el.querySelector(sel); if (n) { n.focus(); if (n.setSelectionRange && n.value != null) n.setSelectionRange(n.value.length, n.value.length); } };
  const refresh = ctx => { CB.changed(); if (Pop.cur) ctx.rerender(); };
  const DOWC = () => (isAr() ? window.GWStrings.DOW_CAL.ar : window.GWStrings.DOW_CAL.en);

  /* ───────── Add to card ───────── */
  P.cbAdd = c => ({
    title: t('addToCard'), width: 304,
    render: () => [
      ['labels', 'tag', t('labels'), t('labelsSub')], ['dates', 'clock', t('datesH'), t('datesSub')], ['checklist', 'checkSq', t('checklistBtn'), t('checklistSub')],
      ['members', 'user', t('members'), t('membersSub')], ['attach', 'clip', t('attachmentBtn'), t('attachmentSub')], ['cf', 'textField', t('customFields'), t('customFieldsSub')]
    ].map(([k, ic, n, s]) => `<button type="button" class="mi cb-add-row" data-p="${k}"><span class="cb-add-ic">${icon(ic)}</span><span class="stack"><span>${n}</span><span class="sub">${s}</span></span></button>`).join(''),
    bind: (b, ctx) => b.querySelectorAll('[data-p]').forEach(x => x.onclick = () => {
      const k = x.dataset.p;
      if (k === 'labels') { CB.markBoard(); ctx.push(P.labelsManage({ card: c, width: 304, onChange: () => CB.changed() })); }
      else if (k === 'dates') ctx.push(P.cbDates(c, { mode: 'card' }));
      else if (k === 'checklist') ctx.push(P.cbChecklistAdd(c));
      else if (k === 'members') ctx.push(P.cbMembers(c));
      else if (k === 'attach') ctx.push(P.cbAttach(c));
      else if (k === 'cf') { CB.markBoard(); ctx.push(Object.assign(P.customFields(), { width: 304 })); }
    })
  });

  /* ───────── Checklist add (with "copy items from") ───────── */
  P.cbChecklistAdd = c => {
    const st = { tried: false };
    return {
      title: t('addChecklistH'), width: 304,
      render: () => {
        D.lists.forEach(l => l.cards.forEach(x => { if (x.check && !x.x) CB.ensure(x); }));
        const groups = D.lists.flatMap(l => l.cards).filter(x => x.x && x.x.checklists.length);
        return `<div class="field"><label for="cl-new">${t('title')}</label><input id="cl-new" class="input${st.tried ? ' is-invalid' : ''}" data-autofocus value="${esc(t('checklistDefault'))}" dir="auto"></div>
          <div class="field"><label for="cl-from">${t('copyItemsFrom')}</label><select id="cl-from" class="select"><option value="">${t('noneParen')}</option>${groups.map(x => `<optgroup label="${esc(x.name)}">${x.x.checklists.map(cl => `<option value="${x.id}|${cl.id}">${esc(cl.title)}</option>`).join('')}</optgroup>`).join('')}</select></div>
          <div class="pop-pad"><button class="btn btn-primary" type="button" data-x="add">${t('add')}</button></div>
          <div class="sep"></div>
          <button type="button" class="mi" data-x="gen">${icon('sparkle')}<span class="od-fill">${t('generateChecklist')}</span></button>`;
      },
      bind: (b, ctx) => {
        const inp = b.querySelector('#cl-new');
        const add = () => {
          const title = inp.value.trim(); if (!title) { st.tried = true; inp.classList.add('is-invalid'); inp.focus(); return; }
          const from = b.querySelector('#cl-from').value; let items = [];
          if (from) { const [cid, clid] = from.split('|'); const src = CB.locate(cid).card.x.checklists.find(z => z.id === clid); items = src.items.map(i => ({ id: CB.uid('i'), text: i.text, done: false })); }
          const cl = { id: CB.uid('cl'), title, hide: false, items }; c.x.checklists.push(cl);
          CB.log(c, 'actChecklistAdded', { x: title });
          Object.assign(CB.ui, { addItem: cl.id, addDraft: '', addAssign: null, addDue: null, itemEdit: null });
          Pop.close(true); CB.changed({ focus: 'add-text' });
          const s = document.querySelector(`[data-cl="${cl.id}"]`); if (s) s.scrollIntoView({ block: 'center' });
        };
        b.querySelector('[data-x="add"]').onclick = add;
        inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
        inp.oninput = () => { if (inp.value.trim()) inp.classList.remove('is-invalid'); };
        b.querySelector('[data-x="gen"]').onclick = () => {
          const cl = { id: CB.uid('cl'), title: t('checklistDefault'), hide: false, items: t('genItems').split('|').map(text => ({ id: CB.uid('i'), text, done: false })) };
          c.x.checklists.push(cl); CB.log(c, 'actChecklistAdded', { x: cl.title });
          Pop.close(true); CB.changed({ focus: 'add-text' });
          const s = document.querySelector(`[data-cl="${cl.id}"]`); if (s) s.scrollIntoView({ block: 'center' });
        };
      }
    };
  };

  /* ───────── Members ───────── */
  P.cbMembers = c => {
    const st = { q: '' };
    return {
      title: t('members'), width: 304,
      render: () => {
        const q = st.q.toLowerCase();
        const match = m => !q || m.name.toLowerCase().includes(q) || m.user.includes(q);
        const onCard = c.members.map(GW.member).filter(match);
        const rest = D.boardMembers.map(GW.member).filter(m => !c.members.includes(m.id) && match(m));
        return `<div class="field"><input class="input" data-x="q" data-autofocus placeholder="${t('searchMembers')}" aria-label="${t('searchMembers')}" value="${esc(st.q)}"></div>
          ${onCard.length ? `<div class="sec-h">${t('cardMembers')}</div>${onCard.map(m => `<button type="button" class="mi" data-m="${m.id}" aria-label="${esc(m.name)}: ${t('removeFromCard')}">${GW.avatar(m, 32)}<span class="od-fill">${esc(m.name)}</span><span class="end">${icon('close')}</span></button>`).join('')}` : ''}
          ${rest.length ? `<div class="sec-h">${t('boardMembers')}</div>${rest.map(m => `<button type="button" class="mi" data-m="${m.id}">${GW.avatar(m, 32)}<span class="od-fill">${esc(m.name)}</span></button>`).join('')}` : ''}
          ${!onCard.length && !rest.length ? `<p class="pop-note">${t('noResults')}</p>` : ''}`;
      },
      bind: (b, ctx) => {
        const q = b.querySelector('[data-x="q"]');
        q.oninput = () => { st.q = q.value; ctx.rerender(); keepFocus(ctx, '[data-x="q"]'); };
        b.querySelectorAll('[data-m]').forEach(x => x.onclick = () => {
          const id = x.dataset.m; const on = c.members.includes(id);
          c.members = on ? c.members.filter(z => z !== id) : [...c.members, id];
          if (id === 'g') CB.log(c, on ? 'actLeft' : 'actJoined'); else CB.log(c, on ? 'actRemovedMember' : 'actAddedMember', { x: { member: id } });
          refresh(ctx);
        });
      }
    };
  };
  P.cbMember = (c, id) => {
    const m = GW.member(id);
    return {
      title: null, width: 304,
      render: () => `<div class="cb-profile">${GW.avatar(m, 48)}<div class="stack"><strong>${esc(m.name)}</strong><span class="sub">@${esc(m.user)}</span></div></div>
        ${GW.miLink('user', t('viewProfile'), GW.HREF.account)}
        <button type="button" class="mi" data-x="rm">${icon('userMinus')}<span class="od-fill">${t('removeFromCard')}</span></button>`,
      bind: (b) => b.querySelector('[data-x="rm"]').onclick = () => {
        c.members = c.members.filter(z => z !== id); CB.log(c, id === 'g' ? 'actLeft' : 'actRemovedMember', { x: { member: id } });
        Pop.close(true); CB.changed({ focus: 'mem-add' });
      }
    };
  };

  /* ───────── Dates (card, a custom date field, or a checklist item) ───────── */
  function fmtD(d) { return isAr() ? `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}` : `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`; }
  function parseD(s) {
    const m = String(s).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (!m) return null;
    const [a, b2, y] = [+m[1], +m[2], +m[3]]; const mo = isAr() ? b2 : a, da = isAr() ? a : b2;
    const d = new Date(y, mo - 1, da); return d.getMonth() === mo - 1 && d.getDate() === da ? d : null;
  }
  function parseT(s) {
    const m = String(s).trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM|am|pm|ص|م)?$/); if (!m) return null;
    let h = +m[1]; const mi = +m[2]; if (mi > 59 || h > 23) return null;
    if (m[3]) { const pm = /pm|م/i.test(m[3]); if (h > 12 || h === 0) return null; h = (h % 12) + (pm ? 12 : 0); }
    return [h, mi];
  }
  P.cbDates = (c, o) => {
    o = o || {};
    const x = c.x; const mode = o.mode;
    let item = null; if (mode === 'item' && o.item) item = CB.findItem(c, o.cl, o.item);
    const cfKey = mode === 'cf' ? CB.cfKey(o.field) : null;
    let due = mode === 'card' ? (c.due ? new Date(c.due.at) : null) : mode === 'cf' ? (x.cf[cfKey] ? new Date(x.cf[cfKey]) : null) : item ? (item.due ? new Date(item.due) : null) : (CB.ui.addDue ? new Date(CB.ui.addDue) : null);
    const start = mode === 'card' && x.start ? new Date(x.start) : null;
    const seed = due || new Date(GW.NOW.getFullYear(), GW.NOW.getMonth(), GW.NOW.getDate() + 1, 12, 0);
    const st = {
      y: seed.getFullYear(), m: seed.getMonth(), active: 'due', tried: false,
      startOn: !!start, dueOn: true, start: start, due: due || new Date(seed),
      dueText: fmtD(due || seed), startText: start ? fmtD(start) : '', timeText: CB.hm(due || seed),
      rec: x.recurring || 'never', rem: x.reminder || 'day1'
    };
    const title = mode === 'cf' ? CB.cfName(o.field) : t('datesH');
    return {
      title, width: 304,
      render: () => {
        const first = new Date(st.y, st.m, 1), off = first.getDay(), days = new Date(st.y, st.m + 1, 0).getDate();
        const s0 = st.startOn && st.start ? new Date(st.start.getFullYear(), st.start.getMonth(), st.start.getDate()) : null;
        const d0 = st.dueOn && st.due ? new Date(st.due.getFullYear(), st.due.getMonth(), st.due.getDate()) : null;
        let cells = DOWC().map(d => `<span class="dow">${d}</span>`).join('');
        for (let i = 0; i < 42; i++) {
          const d = new Date(st.y, st.m, i - off + 1); const out = d.getMonth() !== st.m;
          const isS = s0 && +d === +s0, isE = d0 && +d === +d0, inR = s0 && d0 && d > s0 && d < d0;
          const today = d.toDateString() === GW.NOW.toDateString();
          cells += `<button type="button" class="${out ? 'out' : ''}${today ? ' today' : ''}${isS ? ' is-start' : ''}${isE ? ' is-end' : ''}${inR ? ' in-range' : ''}" data-d="${d.getFullYear()}-${d.getMonth()}-${d.getDate()}" aria-pressed="${!!(isS || isE)}" aria-label="${GW.fmtDate(d)}">${d.getDate()}</button>`;
        }
        const prev2 = isRTL() ? 'chevsRight' : 'chevsLeft', prev1 = isRTL() ? 'chevRight' : 'chevLeft', next1 = isRTL() ? 'chevLeft' : 'chevRight', next2 = isRTL() ? 'chevsLeft' : 'chevsRight';
        const badDue = st.tried && st.dueOn && (!parseD(st.dueText) || !parseT(st.timeText));
        const badStart = st.tried && st.startOn && !parseD(st.startText);
        const startRow = mode === 'card' ? `<span class="cbd-lab" id="cbd-s-l">${t('startDate')}</span>
          <div class="cbd-row"><input type="checkbox" class="cbx" data-x="start-on" ${st.startOn ? 'checked' : ''} aria-labelledby="cbd-s-l"><input class="input${badStart ? ' is-invalid' : ''}" data-x="start" ${st.startOn ? '' : 'disabled'} value="${esc(st.startOn ? st.startText : '')}" placeholder="${t('dateFmtHint')}" aria-labelledby="cbd-s-l" dir="ltr"></div>
          ${badStart ? `<p class="field-error cbd-err">${icon('warning')}${t('badDate')}</p>` : ''}` : '';
        const dueRow = `<span class="cbd-lab" id="cbd-d-l">${mode === 'cf' ? esc(title) : t('dueDateL')}</span>
          <div class="cbd-row">${mode === 'card' ? `<input type="checkbox" class="cbx" data-x="due-on" ${st.dueOn ? 'checked' : ''} aria-labelledby="cbd-d-l">` : ''}<input class="input${badDue && !parseD(st.dueText) ? ' is-invalid' : ''}" data-x="due" ${st.dueOn ? '' : 'disabled'} value="${esc(st.dueOn ? st.dueText : '')}" placeholder="${t('dateFmtHint')}" aria-labelledby="cbd-d-l" dir="ltr"><input class="input${badDue && !parseT(st.timeText) ? ' is-invalid' : ''}" data-x="time" ${st.dueOn ? '' : 'disabled'} value="${esc(st.dueOn ? st.timeText : '')}" aria-label="${t('time')}" dir="ltr"></div>
          ${badDue ? `<p class="field-error cbd-err">${icon('warning')}${t('badDate')}</p>` : ''}`;
        const extras = mode === 'card' ? `<label class="cbd-lab" for="cbd-rec">${t('recurring')}</label><div class="pop-pad"><select id="cbd-rec" class="select cbd-sel" data-x="rec">${['never', 'daily', 'weekly', 'monthly'].map(k => `<option value="${k}" ${st.rec === k ? 'selected' : ''}>${t(k)}</option>`).join('')}</select></div>
          <label class="cbd-lab" for="cbd-rem">${t('reminder')}</label><div class="pop-pad"><select id="cbd-rem" class="select cbd-sel" data-x="rem">${['none', 'atDue', 'min5', 'min10', 'min15', 'hour1', 'hour2', 'day1', 'day2'].map(k => `<option value="${k}" ${st.rem === k ? 'selected' : ''}>${t(k)}</option>`).join('')}</select></div>
          <p class="pop-note small" style="padding-top:8px">${t('reminderNote')}</p>` : '';
        return `<div class="cbd-wrap"><div class="cbd-cal"><div class="cbd-h">
            <button class="ibtn" type="button" data-nav="-12" aria-label="${t('prevYear')}">${icon(prev2)}</button><button class="ibtn" type="button" data-nav="-1" aria-label="${t('prevMonth')}">${icon(prev1)}</button>
            <span class="t" aria-live="polite">${GW.monthLong(st.m)} ${st.y}</span>
            <button class="ibtn" type="button" data-nav="1" aria-label="${t('nextMonth')}">${icon(next1)}</button><button class="ibtn" type="button" data-nav="12" aria-label="${t('nextYear')}">${icon(next2)}</button></div>
            <div class="cbd-g">${cells}</div></div>
          ${startRow}${dueRow}${extras}
          <div class="pop-pad od-stack" style="--od-gap:8px;margin-top:12px"><button class="btn btn-primary btn-block" type="button" data-x="save">${t('save')}</button><button class="btn btn-block" type="button" data-x="rm">${t('remove')}</button></div></div>`;
      },
      bind: (b, ctx) => {
        b.querySelectorAll('[data-nav]').forEach(z => z.onclick = () => { const n = +z.dataset.nav; const d = new Date(st.y, st.m + n, 1); st.y = d.getFullYear(); st.m = d.getMonth(); ctx.rerender(); });
        b.querySelectorAll('[data-d]').forEach(z => z.onclick = () => {
          const [y, m, d] = z.dataset.d.split('-').map(Number); const nd = new Date(y, m, d);
          if (st.active === 'start' && st.startOn) { st.start = nd; st.startText = fmtD(nd); if (st.dueOn && st.due < nd) { st.due = new Date(nd); st.dueText = fmtD(nd); } st.active = 'due'; }
          else { st.dueOn = true; st.due = nd; st.dueText = fmtD(nd); if (st.startOn && st.start && st.start > nd) { st.start = new Date(nd); st.startText = fmtD(nd); } }
          st.y = y; st.m = m; ctx.rerender();
        });
        const so = b.querySelector('[data-x="start-on"]'); if (so) so.onchange = () => { st.startOn = so.checked; if (st.startOn && !st.start) { st.start = new Date((st.due || GW.NOW).getTime() - 864e5); st.startText = fmtD(st.start); } st.active = st.startOn ? 'start' : 'due'; ctx.rerender(); };
        const dn = b.querySelector('[data-x="due-on"]'); if (dn) dn.onchange = () => { st.dueOn = dn.checked; st.active = 'due'; ctx.rerender(); };
        const si = b.querySelector('[data-x="start"]'); if (si) { si.onfocus = () => { st.active = 'start'; }; si.oninput = () => { st.startText = si.value; const d = parseD(si.value); if (d) st.start = d; }; si.onchange = () => { const d = parseD(si.value); if (d) { st.y = d.getFullYear(); st.m = d.getMonth(); ctx.rerender(); } }; }
        const di = b.querySelector('[data-x="due"]'); if (di) { di.onfocus = () => { st.active = 'due'; }; di.oninput = () => { st.dueText = di.value; const d = parseD(di.value); if (d) st.due = d; }; di.onchange = () => { const d = parseD(di.value); if (d) { st.y = d.getFullYear(); st.m = d.getMonth(); ctx.rerender(); } }; }
        const ti = b.querySelector('[data-x="time"]'); if (ti) ti.oninput = () => { st.timeText = ti.value; };
        const rec = b.querySelector('[data-x="rec"]'); if (rec) rec.onchange = () => { st.rec = rec.value; };
        const rem = b.querySelector('[data-x="rem"]'); if (rem) rem.onchange = () => { st.rem = rem.value; };
        b.querySelector('[data-x="save"]').onclick = () => {
          const dd = parseD(st.dueText), tt = parseT(st.timeText), sd = parseD(st.startText);
          if ((st.dueOn && (!dd || !tt)) || (mode === 'card' && st.startOn && !sd)) { st.tried = true; ctx.rerender(); const bad = ctx.el.querySelector('.is-invalid'); bad && bad.focus(); return; }
          const at = st.dueOn ? iso(new Date(dd.getFullYear(), dd.getMonth(), dd.getDate(), tt[0], tt[1])) : null;
          if (mode === 'card') {
            if (at) { c.due = { at, done: c.due ? c.due.done : false }; CB.log(c, 'actDue', { x: { date: at } }); } else if (c.due) { delete c.due; CB.log(c, 'actDueRemoved'); }
            x.start = st.startOn ? iso(sd) : null; x.recurring = st.rec; x.reminder = st.rem;
          } else if (mode === 'cf') { x.cf[cfKey] = at || ''; CB.log(c, 'actCF', { x: o.field.key ? { k: o.field.key } : o.field.name }); }
          else if (item) item.due = at || undefined; else CB.ui.addDue = at;
          Pop.close(); CB.changed();
        };
        b.querySelector('[data-x="rm"]').onclick = () => {
          if (mode === 'card') { if (c.due) CB.log(c, 'actDueRemoved'); delete c.due; x.start = null; }
          else if (mode === 'cf') x.cf[cfKey] = '';
          else if (item) delete item.due; else CB.ui.addDue = null;
          Pop.close(); CB.changed();
        };
      }
    };
  };

  /* ───────── Attach ───────── */
  P.cbAttach = c => {
    const st = { url: '', text: '', tried: false };
    const recent = () => D.lists.flatMap(l => l.cards.map(x => ({ x, l }))).filter(o => o.x.id !== c.id).slice(0, 6);
    const recentHTML = () => {
      const q = st.url.trim().toLowerCase(); const isUrl = /^(https?:\/\/|www\.)/.test(q);
      const rows = recent().filter(o => !q || isUrl || o.x.name.toLowerCase().includes(q) || o.l.name.toLowerCase().includes(q));
      if (!rows.length) return `<div class="cba-empty" role="status">${icon('search')}<strong>${t('noMatchLink')}</strong><span>${t('tryAgain')}</span></div>`;
      const when = [t('hours18'), t('yesterdayW')];
      return `<div class="sec-h">${t('recentlyViewed')}</div>${rows.map((o, i) => `<button type="button" class="cba-recent" data-card="${o.x.id}">${icon('card')}<span><span class="ttl" dir="auto">${esc(o.x.name)}</span><span class="sub">${esc(D.board.name)} · ${t('viewedX', { x: when[i % 2] })}</span></span></button>`).join('')}`;
    };
    return {
      title: t('attachH'), width: 304,
      render: () => `<div class="sec-h">${t('attachFile')}</div><p class="pop-note small">${t('dragDrop')}</p>
        <div class="pop-pad"><label class="btn btn-block cb-pop-btn" style="cursor:pointer">${t('chooseFile')}<input type="file" class="sr-only" data-x="file"></label></div>
        <div class="sep"></div>
        <div class="field"><label for="att-url">${t('searchLink')} <span aria-hidden="true" style="color:var(--ds-text-danger)">*</span></label><input id="att-url" class="input${st.tried && !st.url.trim() ? ' is-invalid' : ''}" data-autofocus data-x="url" placeholder="${t('findLinkPh')}" value="${esc(st.url)}" aria-required="true" dir="auto">${st.tried && !st.url.trim() ? `<span class="field-error">${icon('warning')}${t('linkRequired')}</span>` : ''}</div>
        <div class="field"><label for="att-text">${t('displayText')}</label><input id="att-text" class="input" data-x="text" placeholder="${t('textToDisplay')}" value="${esc(st.text)}" dir="auto"><span class="helper">${t('linkHelper')}</span></div>
        <div data-recent>${recentHTML()}</div>
        <div class="cba-foot"><button class="btn btn-subtle" type="button" data-x="cancel">${t('cancel')}</button><button class="btn btn-primary" type="button" data-x="insert">${t('insert')}</button></div>`,
      bind: (b, ctx) => {
        const u = b.querySelector('[data-x="url"]'), tx = b.querySelector('[data-x="text"]'), box = b.querySelector('[data-recent]');
        const bindRecent = () => box.querySelectorAll('[data-card]').forEach(r => r.onclick = () => {
          const f = CB.locate(r.dataset.card); st.url = new URL(GW.HREF.card + '?card=' + f.card.id, location.href).href; st.text = f.card.name; st.tried = false; ctx.rerender();
        });
        bindRecent();
        u.oninput = () => { st.url = u.value; box.innerHTML = recentHTML(); bindRecent(); if (st.url.trim()) u.classList.remove('is-invalid'); };
        tx.oninput = () => { st.text = tx.value; };
        u.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); b.querySelector('[data-x="insert"]').click(); } };
        b.querySelector('[data-x="cancel"]').onclick = () => ctx.close();
        b.querySelector('[data-x="insert"]').onclick = () => {
          const url = st.url.trim(); if (!url) { st.tried = true; ctx.rerender(); keepFocus(ctx, '[data-x="url"]'); return; }
          const a = { id: CB.uid('l'), kind: 'link', name: st.text.trim() || url, url: /^https?:\/\//.test(url) ? url : 'https://' + url, at: 'now', by: 'g' };
          c.x.atts.unshift(a); CB.log(c, 'actAttached', { x: { att: a.id } }, { reply: true }); Pop.close(); CB.changed();
        };
        b.querySelector('[data-x="file"]').onchange = e => {
          const f = e.target.files && e.target.files[0]; if (!f) return;
          const img = /^image\//.test(f.type);
          const a = { id: CB.uid('f'), kind: 'file', name: f.name, src: img ? URL.createObjectURL(f) : null, art: null, thumb: 'var(--btn-bg)', at: 'now', by: 'g' };
          c.x.atts.push(a); if (img && !c.x.cover) c.x.cover = { att: a.id };
          CB.log(c, 'actAttached', { x: { att: a.id } }, { reply: true }); GW.flag(t('uploadedX', { x: f.name })); Pop.close(); CB.changed();
        };
      }
    };
  };

  /* ───────── Cover ───────── */
  P.cbCover = c => ({
    title: t('coverH'), width: 304,
    render: () => {
      const x = c.x; const cv = x.cover;
      const sw = cv && cv.color ? `var(--acc-${cv.color}-2)` : cv ? 'var(--cb-cover-navy)' : 'var(--btn-hover)';
      const imgs = x.atts.filter(a => a.kind === 'file' && (a.art || a.src));
      return `<div class="sec-h">${t('size')}</div>
        <div class="cbv-sizes" style="--cbv-c:${sw}">
          <button type="button" class="cbv-size" data-size="normal" aria-pressed="${!!cv && x.coverSize !== 'full'}" ${cv ? '' : 'aria-disabled="true"'} aria-label="${t('sizeNormal')}"><span class="top"></span><span class="lines"><i style="width:80%"></i><i style="width:56%"></i><i style="width:32%"></i></span></button>
          <button type="button" class="cbv-size full" data-size="full" aria-pressed="${!!cv && x.coverSize === 'full'}" ${cv ? '' : 'aria-disabled="true"'} aria-label="${t('sizeFull')}"><span class="lines"><i style="width:80%"></i><i style="width:56%"></i></span></button></div>
        ${cv ? `<div class="pop-pad" style="margin-bottom:8px"><button class="btn btn-block" type="button" data-x="rm">${t('removeCover')}</button></div>` : ''}
        <div class="sec-h">${t('colors')}</div>
        <div class="cbv-colors">${GW.COLORS.map(k => `<button type="button" data-c="${k}" style="--sw:var(--acc-${k}-2)" aria-pressed="${!!(cv && cv.color === k)}" aria-label="${GW.colorName(k)}">${cv && cv.color === k ? icon('check') : ''}</button>`).join('')}</div>
        <div class="pop-pad" style="margin-bottom:8px"><button class="btn btn-block" type="button" data-x="cb">${D.board.colorblind ? t('colorblindOff') : t('colorblindOn')}</button></div>
        <div class="cbv-ai">${icon('sparkle')}<div class="stack"><span>${t('createCoverImage')}</span><button type="button" class="link-btn" data-x="ai">${t('create')}</button></div></div>
        <div class="sec-h">${t('attachmentsH')}</div>
        ${imgs.length ? `<div class="cbv-thumbs">${imgs.map(a => `<button type="button" data-att="${a.id}" aria-pressed="${!!(cv && cv.att === a.id)}" aria-label="${esc(a.name)}" style="background:${a.thumb || 'var(--cb-cover-navy)'}">${a.src ? `<img src="${a.src}" alt="" style="height:48px;width:auto">` : CB.poster(a.art)}</button>`).join('')}</div>` : ''}
        <div class="pop-pad"><label class="btn btn-block" style="cursor:pointer">${icon('upload')}${t('uploadCover')}<input type="file" accept="image/*" class="sr-only" data-x="up"></label></div>
        <p class="pop-note small" style="margin-top:8px">${t('coverTip')}</p>
        <div class="sec-h">${t('photosH')}</div>
        <div class="cbv-photos">${CB.PHOTOS().map(p => `<button type="button" data-ph="${p.id}" style="--sw:${p.css}" aria-pressed="${!!(cv && cv.photo === p.id)}" aria-label="${esc(p.words.split(' ').slice(0, 2).join(' '))}"></button>`).join('')}</div>
        <div class="pop-pad"><button class="btn btn-block" type="button" data-x="search">${t('searchPhotos')}</button></div>`;
    },
    bind: (b, ctx) => {
      const x = c.x;
      b.querySelectorAll('[data-size]').forEach(z => z.onclick = () => { if (!x.cover) return; x.coverSize = z.dataset.size; refresh(ctx); });
      b.querySelectorAll('[data-c]').forEach(z => z.onclick = () => { x.cover = { color: z.dataset.c }; refresh(ctx); });
      b.querySelectorAll('[data-att]').forEach(z => z.onclick = () => { x.cover = { att: z.dataset.att }; refresh(ctx); });
      b.querySelectorAll('[data-ph]').forEach(z => z.onclick = () => { x.cover = { photo: z.dataset.ph }; refresh(ctx); });
      const rm = b.querySelector('[data-x="rm"]'); if (rm) rm.onclick = () => { x.cover = null; refresh(ctx); };
      b.querySelector('[data-x="cb"]').onclick = () => { D.board.colorblind = !D.board.colorblind; document.documentElement.classList.toggle('cb-mode', D.board.colorblind); ctx.rerender(); };
      b.querySelector('[data-x="ai"]').onclick = () => { const ph = CB.PHOTOS(); const n = [...c.name].reduce((a, ch) => a + ch.charCodeAt(0), 0); x.cover = { photo: ph[n % ph.length].id }; refresh(ctx); };
      b.querySelector('[data-x="search"]').onclick = () => ctx.push(P.cbPhotoSearch(c));
      b.querySelector('[data-x="up"]').onchange = e => {
        const f = e.target.files && e.target.files[0]; if (!f) return;
        const a = { id: CB.uid('f'), kind: 'file', name: f.name, src: URL.createObjectURL(f), thumb: 'var(--btn-bg)', at: 'now', by: 'g' };
        x.atts.push(a); x.cover = { att: a.id }; CB.log(c, 'actAttached', { x: { att: a.id } }, { reply: true }); refresh(ctx);
      };
    }
  });
  P.cbPhotoSearch = c => {
    const st = { q: '' };
    const grid = () => {
      const q = st.q.trim().toLowerCase(); const rows = CB.PHOTOS().filter(p => !q || p.words.toLowerCase().includes(q));
      return rows.length ? `<div class="cbv-photos">${rows.map(p => `<button type="button" data-ph="${p.id}" style="--sw:${p.css}" aria-label="${esc(p.words.split(' ').slice(0, 2).join(' '))}"></button>`).join('')}</div>` : `<p class="pop-note" role="status">${t('noPhotos', { x: esc(st.q) })}</p>`;
    };
    return {
      title: t('photosH'), width: 304,
      render: () => `<div class="field"><input class="input" data-autofocus data-x="q" placeholder="${t('searchPhotosPh')}" aria-label="${t('searchPhotos')}" value="${esc(st.q)}" dir="auto"></div><div data-grid>${grid()}</div>`,
      bind: (b, ctx) => {
        const g = b.querySelector('[data-grid]');
        const wire = () => g.querySelectorAll('[data-ph]').forEach(z => z.onclick = () => { c.x.cover = { photo: z.dataset.ph }; CB.changed(); ctx.back(); });
        wire();
        b.querySelector('[data-x="q"]').oninput = e => { st.q = e.target.value; g.innerHTML = grid(); wire(); };
      }
    };
  };

  /* ───────── bottom bar: Power-Ups and Automation (headless, above the bar) ───────── */
  P.cbPowerUps = () => ({
    title: null, width: 304,
    render: () => `<div class="sec-h">${t('powerUps')}</div>${GW.miLink('plus', t('addPowerUps'), GW.HREF.powerUps)}`
  });
  P.cbAutomation = c => ({
    title: null, width: 304,
    render: () => `<div class="sec-h">${t('automationH')}<a class="ibtn" href="${GW.HREF.automation}" aria-label="${t('aboutAutomation')}" title="${t('aboutAutomation')}">${icon('info')}</a></div>
      ${c.x.buttons.map((bt, i) => `<button type="button" class="mi" data-run="${i}">${icon('bolt')}<span class="od-fill" dir="auto">${esc(bt.title)}</span></button>`).join('')}
      <button type="button" class="mi" data-x="add">${icon('plus')}<span class="od-fill">${t('addButton')}</span></button>`,
    bind: (b, ctx) => {
      b.querySelector('[data-x="add"]').onclick = () => ctx.push(P.cbButtonNew(c));
      b.querySelectorAll('[data-run]').forEach(z => z.onclick = () => { const bt = c.x.buttons[+z.dataset.run]; runButton(c, bt); ctx.close(); });
    }
  });
  function buttonActions() {
    const a = D.lists.map(l => ({ v: 'move:' + l.id, label: t('moveToX', { x: l.name }) }));
    a.push({ v: 'done', label: t('markCompleteAct') }, { v: 'join', label: t('joinCardAct') });
    D.labels.slice(0, 4).forEach(l => a.push({ v: 'label:' + l.id, label: t('addLabelAct', { x: l.name }) }));
    return a;
  }
  function runButton(c, bt) {
    const [k, arg] = bt.action.split(':');
    if (k === 'move') { const w = CB.locate(c.id); const dest = listById(arg); if (w && !w.archived && dest && w.list !== dest) { w.list.cards.splice(w.index, 1); dest.cards.push(c); CB.log(c, 'actMoved', { a: w.list.name, b: dest.name }); } }
    else if (k === 'done') { c.done = true; if (c.due) c.due.done = true; CB.log(c, 'actCompleted'); }
    else if (k === 'join') { if (!c.members.includes('g')) { c.members.push('g'); CB.log(c, 'actJoined'); } }
    else if (k === 'label') { if (!c.labels.includes(arg)) c.labels.push(arg); }
    GW.flag(t('buttonRan', { x: bt.title })); CB.changed();
  }
  P.cbButtonNew = c => {
    const st = { title: '', action: 'move:' + (D.lists[3] ? D.lists[3].id : D.lists[0].id), tried: false };
    return {
      title: t('newCardButton'), width: 304,
      render: () => `<p class="pop-note small">${t('automationInfo')}</p>
        <div class="field"><label for="bt-t">${t('buttonTitle')}</label><input id="bt-t" class="input${st.tried && !st.title.trim() ? ' is-invalid' : ''}" data-autofocus value="${esc(st.title)}" dir="auto">${st.tried && !st.title.trim() ? `<span class="field-error">${icon('warning')}${t('buttonTitleReq')}</span>` : ''}</div>
        <div class="field"><label for="bt-a">${t('buttonAction')}</label><select id="bt-a" class="select">${buttonActions().map(o => `<option value="${o.v}" ${o.v === st.action ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>
        <div class="pop-pad"><button class="btn btn-primary" type="button" data-x="save">${t('saveButton')}</button></div>`,
      bind: (b, ctx) => {
        const ti = b.querySelector('#bt-t'), ac = b.querySelector('#bt-a');
        ti.oninput = () => { st.title = ti.value; }; ac.onchange = () => { st.action = ac.value; };
        b.querySelector('[data-x="save"]').onclick = () => {
          if (!st.title.trim()) { st.tried = true; ctx.rerender(); keepFocus(ctx, '#bt-t'); return; }
          c.x.buttons.push({ title: st.title.trim(), action: st.action }); ctx.back();
        };
      }
    };
  };

  /* ───────── ⋯ actions menu ───────── */
  P.cbActions = c => ({
    title: null,
    render: () => {
      const w = CB.locate(c.id); const joined = c.members.includes('g');
      return `<div class="cb-am">
        ${GW.mi(joined ? 'userMinus' : 'userPlus', joined ? t('leave') : t('join'), 'data-x="join"')}
        ${GW.mi('arrowRight', t('move'), 'data-x="move"')}
        ${GW.mi('copy', t('copy'), 'data-x="copy"')}
        ${GW.mi('mirror', t('mirror'), 'data-x="mirror"')}
        ${GW.mi('template', c.template ? t('convertTpl') : t('makeTemplate'), 'data-x="tpl"')}
        ${GW.mi('eye', t('watch'), `data-x="watch" aria-pressed="${!!c.watch}"`, c.watch ? `<span class="tick">${icon('check')}</span>` : '')}
        <div class="sep"></div>
        ${GW.mi('share', t('share'), 'data-x="share"')}
        ${w && w.archived ? `${GW.mi('undo', t('sendToBoard'), 'data-x="send"')}${GW.mi('trash', t('del'), 'data-x="del"')}` : GW.mi('archive', t('archiveA'), 'data-x="archive"')}
      </div>`;
    },
    bind: (b, ctx) => {
      const on = (k, f) => { const el = b.querySelector(`[data-x="${k}"]`); if (el) el.onclick = f; };
      on('join', () => { const j = c.members.includes('g'); c.members = j ? c.members.filter(z => z !== 'g') : [...c.members, 'g']; CB.log(c, j ? 'actLeft' : 'actJoined'); refresh(ctx); });
      on('move', () => ctx.push(P.cbMove(c)));
      on('copy', () => ctx.push(P.cbCopy(c)));
      on('mirror', () => ctx.push(P.cbMirror(c)));
      on('tpl', () => { c.template = !c.template; if (c.template) CB.log(c, 'actTemplate'); GW.flag(t(c.template ? 'tplOn' : 'tplOff')); Pop.close(); CB.changed({ focus: 'actions' }); });
      on('watch', () => { c.watch = !c.watch; GW.flag(t(c.watch ? 'watchOn' : 'watchOff')); refresh(ctx); });
      on('share', () => ctx.push(P.cbShare(c)));
      on('archive', () => { Pop.close(true); P.cbArchive(c); });
      on('send', () => { Pop.close(true); P.cbSendToBoard(c); });
      on('del', () => ctx.push(P.cbDeleteCard(c)));
    }
  });

  /* destination block shared by Move / Copy / Mirror (Board · List · Position) */
  function destHTML(st, c, sameListCounts) {
    const l = listById(st.list) || D.lists[0];
    const n = l.cards.length + (sameListCounts && l.cards.includes(c) ? 0 : 1);
    return `<div class="field"><label for="mv-b">${t('board')}</label><select id="mv-b" class="select"><option>${esc(D.board.name)}</option></select></div>
      <div class="od-row pop-pad" style="--od-gap:8px;margin-bottom:12px"><div class="field od-fill" style="padding:0;margin:0"><label for="mv-l">${t('list')}</label><select id="mv-l" class="select">${D.lists.map(x => `<option value="${x.id}" ${x.id === st.list ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
      <div class="field" style="padding:0;margin:0;width:96px;flex:none"><label for="mv-p">${t('position')}</label><select id="mv-p" class="select">${Array.from({ length: Math.max(n, 1) }, (_, i) => `<option value="${i}" ${i === Math.min(st.pos, n - 1) ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></div></div>`;
  }
  function bindDest(b, ctx, st) {
    const sl = b.querySelector('#mv-l'); if (sl) sl.onchange = () => { st.list = sl.value; st.pos = 0; ctx.rerender(); };
    const sp = b.querySelector('#mv-p'); if (sp) sp.onchange = () => { st.pos = +sp.value; };
  }
  function tabsHTML(st) {
    return `<div class="tabs" role="tablist"><button class="tab" type="button" role="tab" data-tab="inbox" aria-selected="${st.tab === 'inbox'}">${t('inboxTab')}</button><button class="tab" type="button" role="tab" data-tab="board" aria-selected="${st.tab === 'board'}">${t('boardTab')}</button></div>`;
  }
  function detach(c) {
    const w = CB.locate(c.id); if (!w) return null;
    if (w.archived) D.archivedCards.splice(w.k, 1); else w.list.cards.splice(w.index, 1);
    return w;
  }

  P.cbMove = c => {
    const w0 = CB.locate(c.id);
    const st = { tab: 'board', list: w0.list ? w0.list.id : D.lists[0].id, pos: w0.archived ? 0 : w0.index };
    return {
      title: t('moveCardH'), width: 304,
      render: () => `${tabsHTML(st)}${st.tab === 'inbox' ? `<p class="pop-note od-row" style="--od-gap:6px">${icon('lock')}${t('inboxNote')}</p>` : `<div class="sec-h">${t('selectDest')}</div>${destHTML(st, c, true)}`}
        <div class="pop-pad"><button class="btn btn-primary" type="button" data-x="go">${t('move')}</button></div>`,
      bind: (b, ctx) => {
        b.querySelectorAll('[data-tab]').forEach(x => x.onclick = () => { st.tab = x.dataset.tab; ctx.rerender(); });
        bindDest(b, ctx, st);
        b.querySelector('[data-x="go"]').onclick = () => {
          if (st.tab === 'inbox') { detach(c); (D.inbox = D.inbox || []).unshift(c); Pop.close(true); Board.render(); CB.close(); GW.flag(t('cardMovedInbox')); return; }
          const w = detach(c); const dest = listById(st.list);
          dest.cards.splice(Math.min(st.pos, dest.cards.length), 0, c);
          if (!w.list || w.list.id !== dest.id || w.archived) CB.log(c, 'actMoved', { a: w.list ? w.list.name : t('archived'), b: dest.name });
          Pop.close(); CB.changed(); GW.flag(t('cardMoved', { x: dest.name }));
        };
      }
    };
  };

  P.cbCopy = (c, o) => {
    o = o || {};
    const w0 = CB.locate(c.id);
    const st = { list: w0.list ? w0.list.id : D.lists[0].id, pos: 0, tried: false };
    const x = c.x; const nItems = x.checklists.reduce((n, cl) => n + cl.items.length, 0); const nCom = x.feed.filter(f => f.type === 'comment').length;
    const keep = [
      ['checklists', t('checklists'), nItems, true], ['labels', t('labels'), c.labels.length, true], ['members', t('members'), c.members.length, true],
      ['atts', t('attachmentsK'), x.atts.length, true], ['comments', t('commentsK'), nCom, false], ['cf', t('customFields'), Object.values(x.cf).filter(Boolean).length, true]
    ].filter(k => k[2]);
    return {
      title: o.fromTemplate ? t('createFromTpl') : t('copyCardH'), width: 304,
      render: () => `<div class="field"><label for="cc-name">${t('name')}</label><textarea id="cc-name" class="textarea${st.tried ? ' is-invalid' : ''}" data-autofocus style="min-height:56px" dir="auto">${esc(c.name)}</textarea></div>
        ${keep.length ? `<div class="sec-h">${t('keep')}</div>${keep.map(([k, n, cnt, on]) => `<label class="check"><input type="checkbox" data-keep="${k}" ${on ? 'checked' : ''}><span>${n} (${cnt})</span></label>`).join('')}` : ''}
        <div class="sec-h">${t('copyTo')}</div>${destHTML(st, c, false)}
        <div class="pop-pad"><button class="btn btn-primary" type="button" data-x="go">${t('createCard')}</button></div>`,
      bind: (b, ctx) => {
        bindDest(b, ctx, st);
        b.querySelector('[data-x="go"]').onclick = () => {
          const name = b.querySelector('#cc-name').value.trim(); if (!name) { st.tried = true; b.querySelector('#cc-name').classList.add('is-invalid'); b.querySelector('#cc-name').focus(); return; }
          const on = k => { const e = b.querySelector(`[data-keep="${k}"]`); return e ? e.checked : false; };
          const cp = JSON.parse(JSON.stringify(c)); cp.id = newCardId(); cp.name = name; cp.created = Date.now(); cp.template = false; cp.done = false;
          if (!on('labels')) cp.labels = []; if (!on('members')) cp.members = [];
          if (!on('checklists')) cp.x.checklists = []; if (!on('atts')) { cp.x.atts = []; if (cp.x.cover && cp.x.cover.att) cp.x.cover = null; }
          if (!on('cf')) cp.x.cf = {};
          cp.x.feed = (on('comments') ? cp.x.feed.filter(f => f.type === 'comment') : []);
          const dest = listById(st.list); cp.x.feed.push({ id: CB.uid('a'), type: 'action', who: 'g', at: 'now', key: 'actAdded', vars: { x: dest.name } });
          cp.x.shortLink = 'n' + cp.id; CB.sync(cp);
          dest.cards.splice(Math.min(st.pos, dest.cards.length), 0, cp);
          Pop.close(true); Board.render();
          if (o.fromTemplate) { CB.open(cp.id); GW.flag(t('cardCreatedX', { x: dest.name })); }
          else { CB.render(); GW.flag(t('cardCopied', { x: dest.name })); }
        };
      }
    };
  };

  P.cbMirror = c => {
    const w0 = CB.locate(c.id);
    const st = { tab: 'board', list: w0.list ? w0.list.id : D.lists[0].id, pos: 0 };
    return {
      title: t('mirrorH'), width: 304,
      render: () => `${tabsHTML(st)}${st.tab === 'inbox' ? `<p class="pop-note od-row" style="--od-gap:6px">${icon('lock')}${t('inboxNote')}</p>` : `<div class="sec-h">${t('selectDest')}</div>${destHTML(st, c, false)}`}
        <p class="pop-note small">${t('mirrorNote')}</p>
        <div class="pop-pad"><button class="btn btn-primary" type="button" data-x="go">${t('mirror')}</button></div>`,
      bind: (b, ctx) => {
        b.querySelectorAll('[data-tab]').forEach(x => x.onclick = () => { st.tab = x.dataset.tab; ctx.rerender(); });
        bindDest(b, ctx, st);
        b.querySelector('[data-x="go"]').onclick = () => {
          if (st.tab === 'inbox') { Pop.close(); GW.flag(t('mirrorAdded', { x: t('inbox') })); return; }
          const dest = listById(st.list);
          const m = { id: newCardId(), name: c.name, labels: c.labels.slice(), members: c.members.slice(), mirror: true, mirrorOf: c.id, created: Date.now(), active: 0 };
          if (c.due) m.due = Object.assign({}, c.due);
          dest.cards.splice(Math.min(st.pos, dest.cards.length), 0, m);
          Pop.close(); Board.render(); GW.flag(t('mirrorAdded', { x: dest.name }));
        };
      }
    };
  };

  /* Share and more… */
  function qrSVG(seedN) {
    let cells = ''; let seed = seedN || 7;
    const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const finder = (x, y) => `<rect x="${x}" y="${y}" width="7" height="7" fill="#000"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#fff"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" fill="#000"/>`;
    for (let y = 0; y < 25; y++) for (let x = 0; x < 25; x++) {
      if ((x < 8 && y < 8) || (x > 16 && y < 8) || (x < 8 && y > 16)) continue;
      if (rnd() > 0.52) cells += `<rect x="${x}" y="${y}" width="1" height="1" fill="#000"/>`;
    }
    return `<svg viewBox="-2 -2 29 29" shape-rendering="crispEdges" role="img" aria-label="${t('qrCode')}"><rect x="-2" y="-2" width="29" height="29" fill="#fff"/>${cells}${finder(0, 0)}${finder(18, 0)}${finder(0, 18)}</svg>`;
  }
  P.cbShare = c => {
    const st = { qr: false };
    const x = c.x;
    const link = `https://gtmworks.app/c/${x.shortLink}`;
    const embed = `<blockquote class="gtmworks-card"><a href="${link}">${c.name}</a></blockquote><script src="https://gtmworks.app/embed.js"></` + 'script>';
    const mail = `${GW.member('oa').user}+${x.shortLink.toLowerCase()}${x.cardNo}@boards.gtmworks.app`;
    return {
      title: t('shareMore'), width: 304,
      render: () => `<button type="button" class="mi" data-x="print"><span class="od-fill">${t('printDots')}</span></button>
        <button type="button" class="mi" data-x="json"><span class="od-fill">${t('exportJsonS')}</span></button>
        <div class="sep"></div>
        <label class="cbs-lab" for="sh-link">${t('linkToCard')}${icon('people')}</label>
        <div class="cbs-row"><input id="sh-link" class="input" readonly value="${esc(link)}" dir="ltr" data-copy></div>
        <div class="cbs-row" style="padding-top:4px"><button type="button" class="link-btn" data-x="qr" aria-expanded="${st.qr}">${st.qr ? t('hideQrCode') : t('showQrCode')}</button></div>
        ${st.qr ? `<div class="qr cb-qr">${qrSVG(x.cardNo + 11)}</div><p class="pop-note small" style="text-align:center">${t('qrCardNote')}</p>` : ''}
        <label class="cbs-lab" for="sh-embed">${t('embedCard')}</label>
        <div class="cbs-row"><input id="sh-embed" class="input" readonly value="${esc(embed)}" dir="ltr" data-copy></div>
        <label class="cbs-lab" for="sh-mail">${t('emailCard')}</label>
        <div class="cbs-row"><input id="sh-mail" class="input" readonly value="${esc(mail)}" dir="ltr" data-copy></div>
        <p class="cbs-note">${t('emailCardNote')}</p>
        <div class="sep"></div>
        <p class="cbs-foot">${t('cardNumber', { n: x.cardNo })}  ${t('addedWhen', { x: CB.fmtFull(new Date(x.created)) })}</p>`,
      bind: (b, ctx) => {
        b.querySelector('[data-x="print"]').onclick = () => { ctx.close(); setTimeout(() => window.print(), 50); };
        b.querySelector('[data-x="json"]').onclick = () => {
          const data = JSON.stringify({ id: c.id, name: c.name, labels: c.labels.map(id => (GW.labelById(id) || {}).name), members: c.members, due: c.due || null, desc: x.desc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), checklists: x.checklists, attachments: x.atts.map(a => ({ name: a.name, url: a.url || null })) }, null, 2);
          const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = `card-${x.shortLink}.json`; document.body.appendChild(a); a.click(); a.remove();
          GW.flag(t('exported', { x: a.download }));
        };
        b.querySelector('[data-x="qr"]').onclick = () => { st.qr = !st.qr; ctx.rerender(); keepFocus(ctx, '[data-x="qr"]'); };
        b.querySelectorAll('[data-copy]').forEach(i => i.onclick = () => { i.select(); GW.copyText(i.value); GW.flag(t('linkCopied')); });
      }
    };
  };

  /* Archive · Send to board · Delete */
  P.cbArchive = c => {
    const w = CB.locate(c.id); if (!w || w.archived) return;
    w.list.cards.splice(w.index, 1); D.archivedCards.unshift({ listId: w.list.id, card: c, index: w.index });
    CB.log(c, 'actArchived'); CB.changed({ focus: 'send-board' });
    GW.flag(t('cardArchived'), () => P.cbSendToBoard(c));
  };
  P.cbSendToBoard = c => {
    const k = D.archivedCards.findIndex(a => a.card === c); if (k < 0) return;
    Board.restoreCard(k); CB.log(c, 'actSent'); CB.changed({ focus: 'actions' }); GW.flag(t('cardSentBack'));
  };
  P.cbDeleteCard = c => ({
    title: t('deleteCardQ'), width: 304,
    render: () => `<p class="pop-note">${t('deleteCardSub')}</p><div class="pop-pad"><button class="btn btn-danger btn-block" type="button" data-x="del">${t('del')}</button></div>`,
    bind: (b) => b.querySelector('[data-x="del"]').onclick = () => {
      const k = D.archivedCards.findIndex(a => a.card === c); if (k >= 0) D.archivedCards.splice(k, 1); else detach(c);
      Pop.close(true); CB.close(); Board.render(); GW.flag(t('cardDeleted'));
    }
  });

  /* generic confirm (delete comment / checklist / attachment) */
  P.cbConfirm = (title, sub, btn, fn) => ({
    title, width: 304,
    render: () => `<p class="pop-note">${sub}</p><div class="pop-pad"><button class="btn btn-danger btn-block" type="button" data-x="ok">${btn}</button></div>`,
    bind: (b) => b.querySelector('[data-x="ok"]').onclick = () => { Pop.close(true); fn(); }
  });

  /* ───────── attachment ⋯ ───────── */
  P.cbAttMenu = (c, id) => {
    const a = c.x.atts.find(z => z.id === id);
    return {
      title: null, width: 232,
      render: () => {
        const isCover = c.x.cover && c.x.cover.att === id;
        return `<div class="cb-am">${GW.mi('pencil', t('editAtt'), 'data-x="edit"')}${GW.mi('comment', t('commentAtt'), 'data-x="comment"')}
          ${a.kind === 'file' ? `${GW.mi('cover', isCover ? t('removeCover') : t('makeCover'), 'data-x="cover"')}${GW.mi('download', t('download'), 'data-x="dl"')}` : GW.mi('external', t('openInTab'), 'data-x="open"')}
          <div class="sep"></div>${GW.mi('trash', a.kind === 'file' ? t('del') : t('removeLink'), 'data-x="del"')}</div>`;
      },
      bind: (b, ctx) => {
        const on = (k, f) => { const el = b.querySelector(`[data-x="${k}"]`); if (el) el.onclick = f; };
        on('edit', () => ctx.push(P.cbAttEdit(c, a)));
        on('comment', () => { Object.assign(CB.ui, { composing: true, commentDraft: `<a href="${a.kind === 'link' ? esc(a.url) : '#'}">${esc(a.name)}</a>&nbsp;` }); Pop.close(true); CB.render({ focus: 'ce-comment', caretEnd: true }); });
        on('cover', () => { const isCover = c.x.cover && c.x.cover.att === id; c.x.cover = isCover ? null : { att: id }; Pop.close(); CB.changed(); });
        on('dl', () => { GW.flag(t('exported', { x: a.name })); ctx.close(); });
        on('open', () => { window.open(a.url, '_blank', 'noopener'); ctx.close(); });
        on('del', () => ctx.push(P.cbConfirm(a.kind === 'file' ? t('deleteAttQ') : t('removeLinkQ'), a.kind === 'file' ? t('deleteAttSub') : t('removeLinkSub'), a.kind === 'file' ? t('del') : t('remove'), () => {
          c.x.atts = c.x.atts.filter(z => z !== a); if (c.x.cover && c.x.cover.att === id) c.x.cover = null; CB.changed({ focus: 'att-add' });
        })));
      }
    };
  };
  P.cbAttEdit = (c, a) => ({
    title: a.kind === 'file' ? t('editAttH') : t('editLinkH'), width: 304,
    render: () => `${a.kind === 'link' ? `<div class="field"><label for="ae-url">${t('linkL')}</label><input id="ae-url" class="input" value="${esc(a.url)}" dir="ltr"></div>` : ''}
      <div class="field"><label for="ae-name">${a.kind === 'file' ? t('fileNameL') : t('linkNameL')}</label><input id="ae-name" class="input" data-autofocus value="${esc(a.name)}" dir="auto"></div>
      <div class="pop-pad"><button class="btn btn-primary" type="button" data-x="save">${t('save')}</button></div>`,
    bind: (b) => b.querySelector('[data-x="save"]').onclick = () => {
      const n = b.querySelector('#ae-name').value.trim(); if (!n) { b.querySelector('#ae-name').classList.add('is-invalid'); return; }
      a.name = n; const u = b.querySelector('#ae-url'); if (u && u.value.trim()) a.url = u.value.trim();
      Pop.close(); CB.changed();
    }
  });

  /* ───────── checklist item: assign, ⋯ ───────── */
  P.cbAssign = (c, clId, itemId) => {
    const st = { q: '' };
    const item = itemId ? CB.findItem(c, clId, itemId) : null;
    const cur = () => (item ? item.assign : CB.ui.addAssign);
    return {
      title: t('assign'), width: 304,
      render: () => {
        const q = st.q.toLowerCase();
        const ms = D.boardMembers.map(GW.member).filter(m => !q || m.name.toLowerCase().includes(q) || m.user.includes(q));
        return `<div class="field"><input class="input" data-x="q" data-autofocus placeholder="${t('searchMembers')}" aria-label="${t('searchMembers')}" value="${esc(st.q)}"></div>
          <div class="sec-h">${t('boardMembers')}</div>
          ${ms.length ? ms.map(m => `<button type="button" class="mi${cur() === m.id ? ' is-selected' : ''}" data-m="${m.id}" aria-pressed="${cur() === m.id}">${GW.avatar(m, 32)}<span class="od-fill">${esc(m.name)}</span>${cur() === m.id ? `<span class="end">${icon('check')}</span>` : ''}</button>`).join('') : `<p class="pop-note">${t('noResults')}</p>`}
          ${cur() ? `<div class="pop-pad" style="margin-top:8px"><button class="btn btn-block" type="button" data-x="rm">${t('removeAssignee')}</button></div>` : ''}`;
      },
      bind: (b, ctx) => {
        const q = b.querySelector('[data-x="q"]');
        q.oninput = () => { st.q = q.value; ctx.rerender(); keepFocus(ctx, '[data-x="q"]'); };
        const set = v => { if (item) item.assign = v || undefined; else CB.ui.addAssign = v; Pop.close(); CB.changed(); };
        b.querySelectorAll('[data-m]').forEach(x => x.onclick = () => set(cur() === x.dataset.m ? null : x.dataset.m));
        const rm = b.querySelector('[data-x="rm"]'); if (rm) rm.onclick = () => set(null);
      }
    };
  };
  P.cbItemMenu = (c, clId, itemId) => ({
    title: t('itemActions'), width: 304,
    render: () => `${GW.mi('card', t('convertToCard'), 'data-x="convert"')}${GW.mi('trash', t('del'), 'data-x="del"')}`,
    bind: (b) => {
      const cl = c.x.checklists.find(z => z.id === clId); const it = CB.findItem(c, clId, itemId);
      b.querySelector('[data-x="convert"]').onclick = () => {
        const w = CB.locate(c.id); const l = w.list || D.lists[0];
        const nc = { id: newCardId(), name: it.text, labels: [], members: it.assign ? [it.assign] : [], created: Date.now(), active: 0 };
        if (it.due) nc.due = { at: it.due, done: false };
        l.cards.splice((w.archived ? l.cards.length - 1 : w.index) + 1, 0, nc);
        cl.items = cl.items.filter(z => z !== it); CB.ui.itemEdit = null;
        Pop.close(true); CB.changed(); GW.flag(t('itemConverted', { x: l.name }));
      };
      b.querySelector('[data-x="del"]').onclick = () => { cl.items = cl.items.filter(z => z !== it); CB.ui.itemEdit = null; Pop.close(true); CB.changed({ focus: 'ci-add-' + clId }); };
    }
  });

  /* ───────── reactions + emoji ───────── */
  const QUICK = ['👍', '👏', '🎉', '❤️', '😂', '🔥'];
  const ALL = ['😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😊', '🙂', '😉', '😍', '🤩', '😎', '🤔', '🤨', '😐', '😴', '😮', '😢', '😭', '😡', '🙏', '👌', '✌️', '💪', '👀', '✅', '❌', '⭐', '💡', '📌', '📣', '📅', '🖼️', '✍️', '🚀'];
  P.cbReactions = (c, fid) => ({
    title: t('reactionsH'), width: 304,
    render: () => `<div class="sec-h">${t('quickReactions')}</div><div class="cbr-row">${QUICK.map(e => `<button type="button" data-e="${e}" aria-label="${e}">${e}</button>`).join('')}</div>
      <div class="sec-h">${t('allEmoji')}</div><div class="cbr-grid">${ALL.map(e => `<button type="button" data-e="${e}" aria-label="${e}">${e}</button>`).join('')}</div>`,
    bind: (b) => b.querySelectorAll('[data-e]').forEach(z => z.onclick = () => {
      const f = c.x.feed.find(q => q.id === fid); if (!f) return; f.reactions = f.reactions || {};
      const arr = f.reactions[z.dataset.e] || (f.reactions[z.dataset.e] = []); if (!arr.includes('g')) arr.push('g');
      Pop.close(); CB.render();
    })
  });
  P.cbEmoji = (ce, pick) => ({
    title: t('emojiF'), width: 304,
    render: () => `<div class="sec-h">${t('quickReactions')}</div><div class="cbr-row">${QUICK.map(e => `<button type="button" data-e="${e}" aria-label="${e}">${e}</button>`).join('')}</div><div class="cbr-grid">${ALL.map(e => `<button type="button" data-e="${e}" aria-label="${e}">${e}</button>`).join('')}</div>`,
    bind: (b) => b.querySelectorAll('[data-e]').forEach(z => { z.onmousedown = e => e.preventDefault(); z.onclick = () => { Pop.close(true); pick(z.dataset.e); }; })
  });

  /* ───────── editor menus ───────── */
  const fmtMenu = (title, rows) => ({
    title, width: 224,
    render: () => rows.map(([k, ic, label, sc]) => `<button type="button" class="mi" data-f="${k}">${ic ? icon(ic) : ''}<span class="od-fill">${label}</span>${sc ? `<span class="end" dir="ltr">${sc}</span>` : ''}</button>`).join(''),
    bind: (b, ctx) => b.querySelectorAll('[data-f]').forEach(z => { z.onmousedown = e => e.preventDefault(); z.onclick = () => rows.find(r => r[0] === z.dataset.f)[4](ctx); })
  });
  P.cbTextStyles = ce => fmtMenu(t('textStyles'), [
    ['p', null, t('normalText'), 'Ctrl+Alt+0', () => { Pop.close(true); CB.exec(ce, 'formatBlock', 'p'); }],
    ['h1', 'heading', `<span style="font-size:20px;font-weight:var(--fw-bold)">${t('heading1')}</span>`, 'Ctrl+Alt+1', () => { Pop.close(true); CB.exec(ce, 'formatBlock', 'h1'); }],
    ['h2', 'heading', `<span style="font-size:16px;font-weight:var(--fw-bold)">${t('heading2')}</span>`, 'Ctrl+Alt+2', () => { Pop.close(true); CB.exec(ce, 'formatBlock', 'h2'); }],
    ['h3', 'heading', `<span style="font-weight:var(--fw-bold)">${t('heading3')}</span>`, 'Ctrl+Alt+3', () => { Pop.close(true); CB.exec(ce, 'formatBlock', 'h3'); }]
  ]);
  P.cbMoreFormat = ce => fmtMenu(t('moreFmt'), [
    ['s', null, `<s>${t('strikeF')}</s>`, 'Ctrl+Shift+S', () => { Pop.close(true); CB.exec(ce, 'strikeThrough'); }],
    ['code', 'code', t('codeF'), 'Ctrl+Shift+M', () => { Pop.close(true); const s = getSelection().toString() || 'code'; CB.insertHTML(ce, `<code>${esc(s)}</code>&nbsp;`); }],
    ['clear', null, t('clearFmt'), '', () => { Pop.close(true); CB.exec(ce, 'removeFormat'); }]
  ]);
  P.cbInsert = ce => fmtMenu(t('insertF'), [
    ['mention', 'at', t('mentionF'), '@', () => { Pop.close(true); CB.startMention(ce); }],
    ['emoji', 'smile', t('emojiF'), ':', ctx => ctx.push(P.cbEmoji(ce, e => CB.exec(ce, 'insertText', e)))],
    ['quote', 'quote', t('quoteF'), '>', () => { Pop.close(true); CB.exec(ce, 'formatBlock', 'blockquote'); }],
    ['code', 'code', t('codeBlockF'), '```', () => { Pop.close(true); CB.exec(ce, 'formatBlock', 'pre'); }],
    ['hr', 'minus', t('dividerF'), '---', () => { Pop.close(true); CB.exec(ce, 'insertHorizontalRule'); }]
  ]);
  P.cbLink = ce => {
    const st = { url: '', text: getSelection().toString(), tried: false };
    return {
      title: t('linkF'), width: 304,
      render: () => `<div class="field"><label for="lk-url">${t('linkUrlQ')}</label><input id="lk-url" class="input${st.tried && !st.url.trim() ? ' is-invalid' : ''}" data-autofocus value="${esc(st.url)}" placeholder="https://" dir="ltr">${st.tried && !st.url.trim() ? `<span class="field-error">${icon('warning')}${t('linkRequired')}</span>` : ''}</div>
        <div class="field"><label for="lk-text">${t('textToDisplay')}</label><input id="lk-text" class="input" value="${esc(st.text)}" dir="auto"></div>
        <div class="cba-foot"><button class="btn btn-subtle" type="button" data-x="cancel">${t('cancel')}</button><button class="btn btn-primary" type="button" data-x="ok">${t('insert')}</button></div>`,
      bind: (b, ctx) => {
        const u = b.querySelector('#lk-url'), tx = b.querySelector('#lk-text');
        u.oninput = () => { st.url = u.value; }; tx.oninput = () => { st.text = tx.value; };
        b.querySelector('[data-x="cancel"]').onclick = () => ctx.close();
        const ok = () => {
          const url = st.url.trim(); if (!url) { st.tried = true; ctx.rerender(); keepFocus(ctx, '#lk-url'); return; }
          const href = /^https?:\/\//.test(url) ? url : 'https://' + url;
          Pop.close(true); CB.insertHTML(ce, `<a href="${esc(href)}">${esc(st.text.trim() || url)}</a>&nbsp;`);
        };
        b.querySelector('[data-x="ok"]').onclick = ok;
        u.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } };
      }
    };
  };
  P.cbFmtHelp = () => ({
    title: t('formattingHelp'), width: 304,
    render: () => `<p class="pop-note">${esc(t('fmtHelpBody'))}</p>
      <div class="cb-kbd">${[['Ctrl+B', t('boldF')], ['Ctrl+I', t('italicF')], ['Ctrl+Enter', t('save')], ['@', t('mentionF')], ['Esc', t('cancel')]].map(([k, l]) => `<div><kbd dir="ltr">${k}</kbd><span>${l}</span></div>`).join('')}</div>`
  });
})();
