/* gtmworks Plan board · board: data, lists, card fronts, drag, list menu, composer, quick card editor, filter, shortcuts, boot.
   Part A writes this file; later parts ADD to it. */
(function () {
  const GW = window.GW, t = GW.t, esc = GW.esc, icon = GW.icon, P = GW.panels, Pop = GW.Pop;
  const I = window.GWIcons;

  /* ───────── data ───────── */
  GW.data = {
    board: {
      name: 'RS Marketing Pipeline', starred: false, visibility: 'workspace', watching: false, template: false, closed: false,
      description: '', bg: null, labelsOpen: false, colorblind: false, email: 'rsmarketingpipeline+k4m2q9@boards.gtmworks.app',
      settings: { comment: 'members', addRemove: 'members', wsEditing: true, showComplete: true, covers: true }
    },
    members: [
      { id: 'g', initials: 'G', name: 'gtmworks', user: 'gtmworks', bg: '#5E4DB2', me: true, role: 'admin' },
      { id: 'oa', initials: 'OA', name: 'Omar Abdelrahman', user: 'omarabdelrahman', bg: '#44546F', role: 'admin' },
      { id: 'st', initials: 'ST', name: 'ST', user: 'st', bg: '#1F845A' },
      { id: 'aa', initials: 'AA', name: 'AA', user: 'aa', bg: '#FCA700', darkText: true },
      { id: 'ne', initials: 'NE', name: 'NE', user: 'ne', bg: '#1F845A' },
      { id: 'sh', initials: 'SH', name: 'SH', user: 'sh', bg: '#22A06B' },
      { id: 'mh', initials: 'MH', name: 'MH', user: 'mh', bg: '#C9372C' }
    ],
    boardMembers: ['g', 'oa', 'st', 'aa', 'ne', 'sh', 'mh'],
    labels: [
      { id: 'carousel', name: 'Carousel', color: 'sky-light' }, { id: 'reel', name: 'Reel', color: 'yellow' },
      { id: 'design', name: 'Design', color: 'purple-light' }, { id: 'landing', name: 'Landing Page', color: 'green-light' },
      { id: 'campaign', name: 'Campaign', color: 'green-dark' }, { id: 'tax', name: 'Tax', color: 'orange' },
      { id: 'ads', name: 'Ads', color: 'blue' }, { id: 'static', name: 'Static', color: 'black' },
      { id: 'odoo', name: 'Odoo', color: 'red' }, { id: 'copy', name: 'Copy', color: 'yellow-light' }, { id: 'cartoon', name: 'Cartoon', color: 'green' }
    ],
    lists: JSON.parse(JSON.stringify(window.GWSeedLists)),
    notifications: [
      { id: 'n1', who: 'st', what: 'nfMention', card: 'c1-0', comment: 'nfComment1', when: 'when2h', read: false },
      { id: 'n2', who: 'aa', what: 'nfAdded', card: 'c0-5', when: 'whenYest', read: false },
      { id: 'n3', who: 'ne', what: 'nfDue', card: 'c1-0', when: 'whenDec7', read: true }
    ],
    activity: [
      { who: 'st', card: 'c1-0', when: 'when2h', comment: '@gtmworks the copy is ready, check the second slide please', commentAr: '@gtmworks الكوبي جاهز، بص على السلايد التانية لو سمحت' },
      { who: 'g', card: 'c1-5', when: 'whenYest', list: 'Brief & Copy', en: 'added {card} to {list}', ar: 'ضاف {card} على {list}' },
      { who: 'aa', card: 'c3-0', when: 'whenYest', list: 'Review', en: 'moved {card} from In Production to {list}', ar: 'نقل {card} من In Production لـ {list}' },
      { who: 'ne', card: 'arch1', cardName: 'ريل قديم: مراجعة محاضرة الضرائب ١', when: 'whenDec7', en: 'archived {card}', ar: 'ودّى {card} للأرشيف' },
      { who: 'g', card: 'c5-0', when: 'whenDec7', en: 'marked {card} as complete', ar: 'علّم {card} إنه خلص' }
    ],
    archivedCards: [{ listId: 'l0', card: { id: 'arch1', name: 'ريل قديم: مراجعة محاضرة الضرائب ١', labels: ['reel'], members: [], created: -1, active: 3 } }],
    archivedLists: [],
    customFields: [{ key: 'cfPlatform', type: 'dropdown', front: true }, { key: 'cfPublishDate', type: 'date', front: true }]
  };
  const D = GW.data;
  const ui = { composer: null, composerTop: false, collapsed: new Set(), drag: null };

  /* ───────── look-ups ───────── */
  const Board = (GW.Board = {});
  Board.findCard = function (id) {
    for (const l of D.lists) { const i = l.cards.findIndex(c => c.id === id); if (i >= 0) return { list: l, card: l.cards[i], index: i }; }
    return null;
  };
  const listById = id => D.lists.find(l => l.id === id);
  let uid = 100;
  const newId = p => p + (uid++) + '-' + Date.now().toString(36).slice(-3);

  function dueState(c) {
    if (!c.due) return null;
    if (c.due.done) return 'done';
    const diff = new Date(c.due.at) - GW.NOW;
    if (diff < 0) return 'over';
    if (diff <= 24 * 3600e3) return 'soon';
    return 'plain';
  }
  Board.dueState = dueState;

  /* code-drawn stand-in for the team's poster cover (no photo downloaded or generated) */
  function posterSVG() {
    return `<svg viewBox="0 0 246 260" role="img" style="direction:ltr" aria-label="المحاسب المالي: 3 مواعيد بتبدأ في ديسمبر">
      <rect width="246" height="260" fill="#0B3F9C"/><circle cx="62" cy="196" r="78" fill="#0E4FBE"/><circle cx="62" cy="196" r="52" fill="#1660D6" opacity=".55"/>
      <text x="226" y="54" direction="rtl" text-anchor="start" font-family="IBM Plex Sans Arabic, sans-serif" font-size="27" font-weight="700" fill="#FFFFFF">المحاسب المالي</text>
      <rect x="104" y="66" width="122" height="20" rx="3" fill="#FFFFFF"/>
      <text x="219" y="80" direction="rtl" text-anchor="start" font-family="IBM Plex Sans Arabic, sans-serif" font-size="10.5" font-weight="700" fill="#0B3F9C">3 مواعيد بتبدأ في ديسمبر</text>
      <text x="22" y="236" direction="ltr" text-anchor="start" font-family="InterVariable, sans-serif" font-size="132" font-weight="800" fill="#EEF3FB">3</text>
      <g font-family="IBM Plex Sans Arabic, sans-serif" fill="#FFFFFF" direction="rtl" text-anchor="start">
        <text x="226" y="118" font-size="11" font-weight="700">المكثف · حضوري</text><text x="226" y="131" font-size="8" opacity=".8">بيبدأ الأربعاء 23 ديسمبر</text>
        <text x="226" y="152" font-size="11" font-weight="700">الجمعة · حضوري</text><text x="226" y="165" font-size="8" opacity=".8">بيبدأ الجمعة 25 ديسمبر</text>
        <text x="226" y="186" font-size="11" font-weight="700">أونلاين لايف</text><text x="226" y="199" font-size="8" opacity=".8">بيبدأ الجمعة 25 ديسمبر</text>
      </g><rect x="140" y="222" width="86" height="1" fill="#FFFFFF" opacity=".5"/>
    </svg>`;
  }
  Board.posterSVG = posterSVG;

  /* ───────── card front ───────── */
  function cardInner(c, opt) {
    opt = opt || {};
    const s = D.board.settings;
    let h = '';
    if (c.cover && s.covers) {
      h += c.cover.image === 'poster' ? `<div class="card-cover is-image">${posterSVG()}</div>`
        : c.cover.upload ? `<div class="card-cover is-image"><img class="od-media" src="${c.cover.upload}" alt=""></div>`
        : `<div class="card-cover" style="--cover-bg:var(--acc-${c.cover.color}-2)"></div>`;
    }
    h += `<div class="card-body">`;
    if (c.labels.length) {
      h += `<div class="card-labels">${c.labels.map(id => { const l = GW.labelById(id); if (!l) return ''; return `<button type="button" class="lb ${l.color ? 'lb-' + l.color : 'lb-none'}" data-toggle-labels aria-label="${esc(t('labelColor', { x: GW.colorName(l.color), y: l.name || t('noTitle') }))}"><span class="t">${esc(l.name || '')}</span></button>`; }).join('')}</div>`;
    }
    h += `<div class="card-title-row">`;
    if (s.showComplete && !opt.qe) h += `<button type="button" class="done-btn" data-done aria-label="${c.done ? t('markIncomplete') : t('markComplete')}">${icon(c.done ? 'checkCircle' : 'circle')}</button>`;
    h += opt.qe ? `<textarea data-qe-name aria-label="${t('title')}" dir="auto">${esc(c.name)}</textarea>`
      : `<a class="card-name" href="${GW.HREF.card}?card=${c.id}" draggable="false" dir="auto">${esc(c.name)}</a>`;
    h += `</div>`;
    const b = [];
    if (c.template) b.push(`<span class="badge has-text" style="background:var(--ds-background-selected);color:var(--selected-fg)">${icon('template')}${t('templateCard')}</span>`);
    if (c.watch) b.push(`<span class="badge" title="${t('watchingCard')}">${icon('eye')}<span class="sr-only">${t('watchingCard')}</span></span>`);
    if (c.notif) b.push(`<span class="badge notif" title="${t('unreadN')}">${icon('comment')}${c.notif}</span>`);
    const ds = dueState(c);
    if (ds) {
      const d = new Date(c.due.at);
      const lab = { soon: 'dueSoonL', over: 'overdueL', done: 'doneL', plain: 'dueLaterL' }[ds];
      b.push(`<button type="button" class="badge due-${ds} has-text" data-due-toggle aria-label="${GW.fmtDate(d)} · ${t(lab)}" style="position:relative;z-index:2">${icon('clock')}<span>${GW.fmtDate(d)}</span></button>`);
    }
    if (c.desc) b.push(`<span class="badge" title="${t('hasDesc')}">${icon('desc')}<span class="sr-only">${t('hasDesc')}</span></span>`);
    if (c.comments) b.push(`<span class="badge has-text" title="${t('commentsN')}">${icon('comment')}${c.comments}</span>`);
    if (c.attach) b.push(`<span class="badge has-text" title="${t('attachN')}">${icon('clip')}${c.attach}</span>`);
    if (c.check) { const done = c.check[0] === c.check[1]; b.push(`<span class="badge has-text${done ? ' check-done' : ''}" title="${t('checklistN')}">${icon('checkSq')}${c.check[0]}/${c.check[1]}</span>`); }
    const mem = c.members.map(id => GW.avatar(GW.member(id))).join('');
    if (b.length || mem) h += `<div class="card-badges">${b.join('')}${mem ? `<span class="card-members">${mem}</span>` : ''}</div>`;
    h += `</div>`;
    if (c.stickers && c.stickers.length) h += `<span class="card-stickers">${c.stickers.map(s => I.sticker(s)).join('')}</span>`;
    return h;
  }
  Board.cardInner = cardInner;
  function cardLI(c) {
    return `<li class="card-li" data-card="${c.id}"><div class="card${c.done && D.board.settings.showComplete ? ' is-done' : ''}" data-card-id="${c.id}">${cardInner(c)}<button type="button" class="card-edit" data-qe aria-label="${t('editCard')}">${icon('pencil')}</button></div></li>`;
  }

  /* ───────── board render ───────── */
  Board.render = function () {
    const ol = document.getElementById('lists'); if (!ol) return;
    const keepScroll = ol.scrollLeft;
    const listScroll = {};
    ol.querySelectorAll('.list-cards').forEach(x => listScroll[x.dataset.cards] = x.scrollTop);
    document.body.classList.toggle('labels-open', D.board.labelsOpen);
    document.documentElement.classList.toggle('cb-mode', D.board.colorblind);
    const filtering = GW.filter.count() > 0;
    const ordered = [...D.lists.filter(l => l.pinned), ...D.lists.filter(l => !l.pinned)];
    let html = '';
    ordered.forEach(l => {
      const cards = filtering ? l.cards.filter(GW.filter.match) : l.cards;
      const collapsed = ui.collapsed.has(l.id);
      const color = l.color ? ` style="--list-user-bg:var(--acc-${l.color}-1)"` : '';
      let inner = cards.map(cardLI).join('');
      if (ui.composer === l.id) {
        const comp = `<li class="composer-li"><div class="composer"><textarea data-composer placeholder="${t('enterTitle')}" aria-label="${t('enterTitle')}" dir="auto"></textarea></div></li>`;
        inner = ui.composerTop ? comp + inner : inner + comp;
      }
      html += `<li class="list-wrap${collapsed ? ' is-collapsed' : ''}" data-list="${l.id}">
        <div class="list${collapsed ? ' collapsed' : ''}" data-list-id="${l.id}"${color}>
          <div class="list-head">
            <h2 class="list-name" tabindex="0" role="button" data-rename-list aria-label="${esc(l.name)}">${esc(l.name)}</h2>
            ${l.pinned ? icon('pin', 16, 'mark') : ''}${l.watching ? icon('eye', 16, 'mark') : ''}
            <span class="list-count" aria-label="${cards.length} ${t('cards')}">${filtering ? cards.length + '/' + l.cards.length : l.cards.length}</span>
            <button class="ibtn collapse-btn" type="button" data-collapse aria-label="${t('collapseList')}">${icon('collapse')}</button>
            <button class="ibtn" type="button" data-list-menu aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(t('moreOn', { x: l.name }))}">${icon('more')}</button>
          </div>
          <ol class="list-cards" data-cards="${l.id}">${inner}</ol>
          ${ui.composer === l.id
            ? `<div class="list-foot"><div class="composer-actions" style="width:100%"><button class="btn btn-primary" type="button" data-composer-add>${t('addCardBtn')}</button><button class="ibtn" type="button" data-composer-cancel aria-label="${t('cancelNewCard')}">${icon('close')}</button><span class="grow"></span></div></div>`
            : `<div class="list-foot"><button class="add-card-btn" type="button" data-add-card>${icon('plus')}<span>${t('addACard')}</span></button><button class="ibtn" type="button" data-from-template aria-haspopup="dialog" aria-expanded="false" aria-label="${t('fromTemplate')}" title="${t('fromTemplate')}">${icon('template')}</button></div>`}
          <button type="button" class="list-collapsed-body" data-expand aria-label="${t('expandList')}: ${esc(l.name)}">${icon('expand')}<span class="vname">${esc(l.name)}</span><span class="list-count">${l.cards.length}</span></button>
        </div></li>`;
    });
    html += `<li class="add-list-wrap" id="add-list">${ui.addingList
      ? `<div class="list-composer"><input data-new-list placeholder="${t('enterListName')}" aria-label="${t('enterListName')}"><div class="composer-actions"><button class="btn btn-primary" type="button" data-new-list-add>${t('addListBtn')}</button><button class="ibtn" type="button" data-new-list-cancel aria-label="${t('cancel')}">${icon('close')}</button></div></div>`
      : `<button class="add-list-btn" type="button" data-add-list>${icon('plus')}<span>${D.lists.length ? t('addAnotherList') : t('addAList')}</span></button>`}</li>`;
    ol.innerHTML = html;
    ol.scrollLeft = keepScroll;
    ol.querySelectorAll('.list-cards').forEach(x => { if (listScroll[x.dataset.cards] != null) x.scrollTop = listScroll[x.dataset.cards]; });
    const ta = ol.querySelector('[data-composer]');
    if (ta) { ta.focus(); ta.scrollIntoView({ block: 'nearest' }); }
    const nl = ol.querySelector('[data-new-list]'); if (nl) nl.focus();
  };

  /* ───────── board events ───────── */
  function bindBoard() {
    const ol = document.getElementById('lists');
    ol.addEventListener('click', e => {
      const x = e.target;
      const cardEl = x.closest('.card[data-card-id]');
      const listEl = x.closest('[data-list-id]');
      const lid = listEl && listEl.dataset.listId;
      if (x.closest('[data-toggle-labels]')) { e.preventDefault(); D.board.labelsOpen = !D.board.labelsOpen; document.body.classList.toggle('labels-open', D.board.labelsOpen); return; }
      if (x.closest('[data-done]') && cardEl) { e.preventDefault(); const f = Board.findCard(cardEl.dataset.cardId); f.card.done = !f.card.done; if (f.card.due) f.card.due.done = f.card.done; Board.render(); focusCard(f.card.id, '[data-done]'); return; }
      if (x.closest('[data-due-toggle]') && cardEl) { e.preventDefault(); const f = Board.findCard(cardEl.dataset.cardId); f.card.due.done = !f.card.due.done; f.card.done = f.card.due.done; Board.render(); focusCard(f.card.id, '[data-due-toggle]'); return; }
      if (x.closest('[data-qe]') && cardEl) { e.preventDefault(); Board.openQE(cardEl.dataset.cardId); return; }
      if (x.closest('[data-list-menu]')) { Pop.open(x.closest('[data-list-menu]'), P.listMenu(lid)); return; }
      if (x.closest('[data-from-template]')) { Pop.open(x.closest('[data-from-template]'), P.cardTemplates(lid)); return; }
      if (x.closest('[data-collapse]')) { ui.collapsed.add(lid); Board.render(); const b = ol.querySelector(`[data-list-id="${lid}"] [data-expand]`); b && b.focus(); return; }
      if (x.closest('[data-expand]')) { ui.collapsed.delete(lid); Board.render(); const b = ol.querySelector(`[data-list-id="${lid}"] [data-collapse]`); b && b.focus(); return; }
      if (x.closest('[data-add-card]')) { openComposer(lid, false); return; }
      if (x.closest('[data-composer-add]')) { submitComposer(); return; }
      if (x.closest('[data-composer-cancel]')) { closeComposer(); return; }
      if (x.closest('[data-rename-list]')) { renameList(x.closest('[data-rename-list]'), lid); return; }
      if (x.closest('[data-add-list]')) { ui.addingList = true; closeComposer(true); Board.render(); return; }
      if (x.closest('[data-new-list-add]')) { addList(); return; }
      if (x.closest('[data-new-list-cancel]')) { ui.addingList = false; Board.render(); ol.querySelector('[data-add-list]').focus(); return; }
      /* the rest of a card front (badges, members, cover, the gaps between labels) opens the card, as in Trello */
      if (cardEl && !x.closest('a, button, input, textarea, select, label')) { const a = cardEl.querySelector('a.card-name'); if (a) a.click(); }
    });
    ol.addEventListener('keydown', e => {
      if (e.target.matches('[data-composer]')) {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitComposer(); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeComposer(); }
      }
      if (e.target.matches('[data-new-list]')) {
        if (e.key === 'Enter') { e.preventDefault(); addList(); }
        else if (e.key === 'Escape') { e.stopPropagation(); ui.addingList = false; Board.render(); }
      }
      if (e.target.matches('[data-rename-list]') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); renameList(e.target, e.target.closest('[data-list-id]').dataset.listId); }
    });
    ol.addEventListener('input', e => { if (e.target.matches('[data-composer]')) autosize(e.target); });
    /* sticker drop onto a card */
    ol.addEventListener('dragover', e => { if (e.target.closest('.card[data-card-id]') && [...e.dataTransfer.types].includes('text/gw-sticker')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    ol.addEventListener('drop', e => {
      const el = e.target.closest('.card[data-card-id]'); const s = e.dataTransfer.getData('text/gw-sticker');
      if (!el || !s) return; e.preventDefault();
      const f = Board.findCard(el.dataset.cardId); f.card.stickers = [...(f.card.stickers || []), s].slice(-3); Board.render(); GW.flag(t('stickerAdded', { x: f.card.name }));
    });
    /* track the hovered card/list for keyboard shortcuts */
    ol.addEventListener('pointerover', e => { const c = e.target.closest('.card[data-card-id]'); ui.hoverCard = c ? c.dataset.cardId : null; const l = e.target.closest('[data-list-id]'); ui.hoverList = l ? l.dataset.listId : null; });
    /* outside click closes the composer (and keeps typed text as a card) */
    document.addEventListener('pointerdown', e => {
      if (ui.composer && !e.target.closest('.composer-li') && !e.target.closest('.list-foot') && !e.target.closest('.pop')) {
        const ta = document.querySelector('[data-composer]');
        if (ta && ta.value.trim()) submitComposer(true); else closeComposer(true);
      }
      if (ui.addingList && !e.target.closest('#add-list')) { ui.addingList = false; Board.render(); }
    });
    bindDrag(ol);
  }
  function focusCard(id, sel) { const el = document.querySelector(`[data-card="${id}"] ${sel || '.card-name'}`); el && el.focus({ preventScroll: true }); }
  function autosize(ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }

  function openComposer(lid, top) { ui.composer = lid; ui.composerTop = !!top; ui.addingList = false; Board.render(); }
  function closeComposer(silent) {
    const lid = ui.composer; ui.composer = null; Board.render();
    if (!silent && lid) { const b = document.querySelector(`[data-list-id="${lid}"] [data-add-card]`); b && b.focus(); }
  }
  function submitComposer(andClose) {
    const ta = document.querySelector('[data-composer]'); if (!ta) return;
    const name = ta.value.trim(); const l = listById(ui.composer);
    if (!name) { ta.focus(); return; }
    const c = { id: newId('c'), name, labels: [], members: [], created: Date.now(), active: 0 };
    if (ui.composerTop) l.cards.unshift(c); else l.cards.push(c);
    if (andClose) ui.composer = null;
    Board.render();
    const cards = document.querySelector(`[data-cards="${l.id}"]`);
    if (cards && !ui.composerTop) cards.scrollTop = cards.scrollHeight;
  }
  function addList() {
    const inp = document.querySelector('[data-new-list]'); const name = inp && inp.value.trim();
    if (!name) { inp && inp.focus(); return; }
    D.lists.push({ id: newId('l'), name, cards: [] });
    Board.render();
    const ol = document.getElementById('lists'); ol.scrollLeft = isRTLsign() * ol.scrollWidth;
  }
  const isRTLsign = () => (GW.isRTL() ? -1 : 1);
  function renameList(h, lid) {
    const l = listById(lid);
    const inp = document.createElement('input');
    inp.className = 'list-name-input'; inp.value = l.name; inp.setAttribute('aria-label', t('name'));
    h.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const finish = save => { if (done) return; done = true; if (save && inp.value.trim()) l.name = inp.value.trim(); Board.render(); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') { e.stopPropagation(); finish(false); } });
    inp.addEventListener('blur', () => finish(true));
  }

  /* ───────── drag: pointer drag with the tilted lifted card and grey placeholder ───────── */
  function bindDrag(ol) {
    let st = null;
    ol.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const card = e.target.closest('.card[data-card-id]');
      if (!card || e.target.closest('button:not(.lb), textarea, input')) return;
      st = { x: e.clientX, y: e.clientY, card, id: card.dataset.cardId, li: card.parentElement, started: false };
    });
    window.addEventListener('pointermove', e => {
      if (!st) return;
      if (!st.started) {
        if (Math.hypot(e.clientX - st.x, e.clientY - st.y) < 5) return;
        start(e);
      }
      move(e);
    });
    window.addEventListener('pointerup', () => { if (!st) return; if (st.started) drop(); st = null; });
    window.addEventListener('pointercancel', () => { if (st && st.started) cancel(); st = null; });
    function start(e) {
      st.started = true;
      Pop.close(true);
      const r = st.card.getBoundingClientRect();
      st.dx = e.clientX - r.left; st.dy = e.clientY - r.top;
      st.ghost = st.card.cloneNode(true);
      st.ghost.classList.add('drag-ghost');
      st.ghost.style.width = r.width + 'px';
      document.body.appendChild(st.ghost);
      st.ph = document.createElement('li');
      st.ph.className = 'drag-placeholder';
      st.ph.style.height = r.height + 'px';
      st.li.after(st.ph);
      st.li.classList.add('is-source');
      document.body.classList.add('is-dragging');
      ui.drag = st;
    }
    function move(e) {
      st.ghost.style.left = (e.clientX - st.dx) + 'px';
      st.ghost.style.top = (e.clientY - st.dy) + 'px';
      const lists = [...document.querySelectorAll('.list:not(.collapsed)')];
      const target = lists.find(l => { const r = l.getBoundingClientRect(); return e.clientX >= r.left - 6 && e.clientX <= r.right + 6; });
      if (target) {
        const cardsOl = target.querySelector('.list-cards');
        const items = [...cardsOl.querySelectorAll('.card-li:not(.is-source)')];
        let before = null;
        for (const it of items) { const r = it.getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { before = it; break; } }
        if (before) { if (st.ph.nextSibling !== before) cardsOl.insertBefore(st.ph, before); }
        else if (cardsOl.lastElementChild !== st.ph) cardsOl.appendChild(st.ph);
        const cr = cardsOl.getBoundingClientRect();
        if (e.clientY > cr.bottom - 40) cardsOl.scrollTop += 10; else if (e.clientY < cr.top + 40) cardsOl.scrollTop -= 10;
      }
      const lr = ol.getBoundingClientRect();
      if (e.clientX > lr.right - 60) ol.scrollLeft += 14; else if (e.clientX < lr.left + 60) ol.scrollLeft -= 14;
    }
    function cleanup() {
      st.ghost.remove(); st.ph.remove(); st.li.classList.remove('is-source'); document.body.classList.remove('is-dragging'); ui.drag = null;
      /* swallow the click that follows a drag */
      const swallow = ev => { ev.preventDefault(); ev.stopPropagation(); };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50);
    }
    function drop() {
      const destOl = st.ph.parentElement;
      const destId = destOl && destOl.dataset.cards;
      let nextId = null; let n = st.ph.nextElementSibling;
      while (n && !(n.classList.contains('card-li') && !n.classList.contains('is-source'))) n = n.nextElementSibling;
      if (n) nextId = n.dataset.card;
      const id = st.id;
      cleanup();
      if (!destId) return;
      const from = Board.findCard(id); from.list.cards.splice(from.index, 1);
      const dest = listById(destId);
      const at = nextId ? dest.cards.findIndex(c => c.id === nextId) : dest.cards.length;
      dest.cards.splice(at < 0 ? dest.cards.length : at, 0, from.card);
      from.card.active = 0;
      Board.render();
    }
    function cancel() { cleanup(); }
  }
  /* a frozen "card being dragged" state for review (a/board.html#dragging) */
  Board.demoDrag = function () {
    const src = document.querySelector('[data-card="c1-1"] .card'); if (!src) return;
    const r = src.getBoundingClientRect();
    const ghost = src.cloneNode(true); ghost.classList.add('drag-ghost');
    ghost.style.width = r.width + 'px'; ghost.style.left = (r.left + (GW.isRTL() ? -150 : 150)) + 'px'; ghost.style.top = (r.top + 40) + 'px';
    const ph = document.createElement('li'); ph.className = 'drag-placeholder'; ph.style.height = r.height + 'px';
    src.parentElement.after(ph); src.parentElement.classList.add('is-source');
    document.body.appendChild(ghost);
    const end = () => { ghost.remove(); ph.remove(); src.parentElement && src.parentElement.classList.remove('is-source'); document.removeEventListener('pointerdown', end, true); };
    document.addEventListener('pointerdown', end, true);
  };

  /* ───────── list menu and its sub-panels ───────── */
  P.listMenu = (lid, opts) => {
    const st = Object.assign({ color: false, auto: true }, opts || {});
    return {
      title: t('listActions'),
      render: () => {
        const l = listById(lid);
        const names = t('listColorNames').split('|');
        return `
          ${GW.mi('', t('addCard'), 'data-x="add"')}${GW.mi('', t('copyList'), 'data-x="copy"')}${GW.mi('', t('moveList'), 'data-x="move"')}
          ${GW.mi('', t('moveAllCards'), 'data-x="moveall"')}${GW.mi('', t('sortBy'), 'data-x="sort"')}
          ${GW.mi('', l.pinned ? t('unpinList') : t('pinList'), 'data-x="pin"')}${GW.mi('', t('watch'), 'data-x="watch"', l.watching ? icon('check') : '')}
          <div class="sep"></div>
          <button type="button" class="sec-h" data-x="sec-color" aria-expanded="${st.color}">${t('changeListColor')}${icon('chevUp')}</button>
          ${st.color ? `<div class="swatches">${GW.COLORS.map((c, i) => `<button type="button" class="swatch" data-color="${c}" style="--sw:var(--acc-${c}-1);box-shadow:inset 0 0 0 1px var(--ds-border)" aria-pressed="${l.color === c}" aria-label="${names[i]}"></button>`).join('')}</div>
            <div class="pop-pad" style="margin-bottom:4px"><button type="button" class="btn btn-block" data-color="" ${l.color ? '' : 'disabled'}>${icon('close')}${t('removeColor')}</button></div>` : ''}
          <div class="sep"></div>
          <button type="button" class="sec-h" data-x="sec-auto" aria-expanded="${st.auto}">${t('automation')}${icon('chevUp')}</button>
          ${st.auto ? `${GW.mi('', t('whenCardAdded'), 'data-x="r1"')}${GW.mi('', t('everyDaySort'), 'data-x="r2"')}${GW.mi('', t('everyMondaySort'), 'data-x="r3"')}${GW.miLink('', t('createRule'), GW.HREF.automation + '#create-rule')}` : ''}
          <div class="sep"></div>
          ${GW.mi('', t('archiveList'), 'data-x="archive"')}${GW.mi('', t('archiveAllCards'), 'data-x="archiveall"')}`;
      },
      bind: (b, ctx) => {
        const on = (k, fn) => { const x = b.querySelector(`[data-x="${k}"]`); if (x) x.onclick = fn; };
        on('add', () => { ctx.close(); openComposer(lid, true); });
        on('copy', () => ctx.push(P.copyList(lid)));
        on('move', () => ctx.push(P.moveList(lid)));
        on('moveall', () => ctx.push(P.moveAll(lid)));
        on('sort', () => ctx.push(P.sortList(lid)));
        on('pin', () => { const l = listById(lid); l.pinned = !l.pinned; ctx.close(); Board.render(); });
        on('watch', () => { const l = listById(lid); l.watching = !l.watching; Board.render(); reanchor(ctx, lid); ctx.rerender(); });
        on('sec-color', () => { st.color = !st.color; ctx.rerender(); });
        on('sec-auto', () => { st.auto = !st.auto; ctx.rerender(); });
        b.querySelectorAll('[data-color]').forEach(x => x.onclick = () => { listById(lid).color = x.dataset.color || null; Board.render(); reanchor(ctx, lid); ctx.rerender(); });
        on('r1', () => ctx.push(P.listRule(lid, 'whenCardAdded', ['markComplete', 'joinCard', 'dueIn2'])));
        on('r2', () => ctx.push(P.listRule(lid, 'everyDaySort', ['dateNewest', 'dateOldest', 'cardNameAlpha', 'sortDue'])));
        on('r3', () => ctx.push(P.listRule(lid, 'everyMondaySort', ['dateNewest', 'dateOldest', 'cardNameAlpha', 'sortDue'])));
        on('archive', () => { ctx.close(); Board.archiveList(lid); });
        on('archiveall', () => ctx.push(P.archiveAll(lid)));
      }
    };
  };
  function reanchor(ctx, lid) {
    const a = document.querySelector(`[data-list-id="${lid}"] [data-list-menu]`);
    if (a && Pop.cur) { Pop.cur.anchor = a; a.setAttribute('aria-expanded', 'true'); }
  }
  P.copyList = lid => ({
    title: t('copyList'),
    render: () => `<div class="field"><label for="cl-name">${t('name')}</label><textarea id="cl-name" class="textarea" data-autofocus style="min-height:60px">${esc(listById(lid).name)}</textarea></div><div class="pop-pad"><button class="btn btn-primary" type="button" data-x="go">${t('createListBtn')}</button></div>`,
    bind: (b, ctx) => {
      const go = () => {
        const name = b.querySelector('#cl-name').value.trim(); if (!name) { b.querySelector('#cl-name').classList.add('is-invalid'); return; }
        const src = listById(lid); const i = D.lists.indexOf(src);
        const copy = { id: newId('l'), name, cards: src.cards.map(c => Object.assign(JSON.parse(JSON.stringify(c)), { id: newId('c') })) };
        D.lists.splice(i + 1, 0, copy); ctx.close(); Board.render();
      };
      b.querySelector('[data-x="go"]').onclick = go;
      b.querySelector('#cl-name').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } };
    }
  });
  P.moveList = lid => ({
    title: t('moveList'),
    render: () => { const i = D.lists.findIndex(l => l.id === lid);
      return `<div class="field"><label for="ml-board">${t('board')}</label><select id="ml-board" class="select"><option>${esc(D.board.name)}</option></select></div>
        <div class="field"><label for="ml-pos">${t('position')}</label><select id="ml-pos" class="select">${D.lists.map((l, k) => `<option value="${k}" ${k === i ? 'selected' : ''}>${k + 1}${k === i ? ' ' + t('current') : ''}</option>`).join('')}</select></div>
        <div class="pop-pad"><button class="btn btn-primary" type="button" data-x="go">${t('move')}</button></div>`; },
    bind: (b, ctx) => b.querySelector('[data-x="go"]').onclick = () => {
      const to = +b.querySelector('#ml-pos').value; const i = D.lists.findIndex(l => l.id === lid);
      const [l] = D.lists.splice(i, 1); D.lists.splice(to, 0, l); ctx.close(); Board.render();
    }
  });
  P.moveAll = lid => ({
    title: t('moveAllCardsH'),
    render: () => D.lists.map(l => l.id === lid ? `<button type="button" class="mi is-current" aria-disabled="true">${esc(l.name)} ${t('current')}</button>` : `<button type="button" class="mi" data-to="${l.id}">${esc(l.name)}</button>`).join(''),
    bind: (b, ctx) => b.querySelectorAll('[data-to]').forEach(x => x.onclick = () => {
      const src = listById(lid), dst = listById(x.dataset.to); dst.cards.push(...src.cards); src.cards = []; ctx.close(); Board.render();
    })
  });
  P.sortList = lid => ({
    title: t('sortList'),
    render: () => ['dateNewest', 'dateOldest', 'cardNameAlpha', 'sortDue'].map(k => GW.mi('', t(k), `data-s="${k}"`)).join(''),
    bind: (b, ctx) => b.querySelectorAll('[data-s]').forEach(x => x.onclick = () => {
      const l = listById(lid); const k = x.dataset.s;
      const cmp = {
        dateNewest: (a, b) => b.created - a.created, dateOldest: (a, b) => a.created - b.created,
        cardNameAlpha: (a, b) => a.name.localeCompare(b.name, GW.isAr() ? 'ar' : 'en'),
        sortDue: (a, b) => (a.due ? new Date(a.due.at) : Infinity) - (b.due ? new Date(b.due.at) : Infinity)
      }[k];
      l.cards.sort(cmp); ctx.close(); Board.render();
    })
  });
  S_extra();
  function S_extra() {
    const S = window.GWStrings.S;
    S.joinCard = S.joinCard || ['Join the card', 'ضيفني على الكارت'];
    S.dueIn2 = S.dueIn2 || ['Set due date in 2 days', 'خلّي الميعاد بعد يومين'];
    S.ruleFor = S.ruleFor || ['{x}: {y}', '{x}: {y}'];
    S.addRule = S.addRule || ['Add rule', 'ضيف القاعدة'];
    S.information = S.information || ['Information', 'معلومات'];
  }
  P.listRule = (lid, key, actions) => ({
    title: t(key),
    render: () => `<p class="pop-note">${esc(listById(lid).name)}</p>${actions.map((a, i) => `<label class="check"><input type="radio" name="rule" value="${a}" ${i === 0 ? 'checked' : ''}><span>${t(a)}</span></label>`).join('')}
      <div class="actions"><button class="btn btn-primary" type="button" data-x="go">${t('addRule')}</button><a class="link-btn" href="${GW.HREF.automation}">${t('automation')}</a></div>`,
    bind: (b, ctx) => b.querySelector('[data-x="go"]').onclick = () => {
      const v = b.querySelector('input:checked').value; ctx.close(); GW.flag(t('ruleSaved', { x: t(key) + ' ' + t(v) }));
    }
  });
  P.archiveAll = lid => ({
    title: t('archiveAllQ'),
    render: () => `<p class="pop-note">${t('archiveAllSub')}</p><div class="pop-pad"><button class="btn btn-danger btn-block" type="button" data-x="go">${t('archiveAll')}</button></div>`,
    bind: (b, ctx) => b.querySelector('[data-x="go"]').onclick = () => {
      const l = listById(lid); const n = l.cards.length;
      l.cards.forEach(c => D.archivedCards.unshift({ listId: lid, card: c })); l.cards = []; ctx.close(); Board.render(); GW.flag(t('cardsArchived', { n }));
    }
  });
  P.cardTemplates = lid => ({
    title: t('cardTemplates'),
    render: () => {
      const tpls = D.lists.flatMap(l => l.cards.filter(c => c.template));
      return `${tpls.length ? tpls.map(c => `<button type="button" class="mi" data-tpl="${c.id}">${icon('template')}<span class="od-fill od-truncate" dir="auto">${esc(c.name)}</span></button>`).join('') : `<p class="pop-note">${t('noTemplates')}</p>`}
        <div class="pop-pad" style="margin-top:4px"><button class="btn btn-block" type="button" data-x="new">${icon('plus')}${t('createTemplate')}</button></div>`;
    },
    bind: (b, ctx) => {
      b.querySelector('[data-x="new"]').onclick = () => { listById(lid).cards.push({ id: newId('c'), name: t('newTemplateName'), labels: [], members: [], template: true, created: Date.now(), active: 0 }); ctx.close(); Board.render(); };
      b.querySelectorAll('[data-tpl]').forEach(x => x.onclick = () => {
        const src = Board.findCard(x.dataset.tpl).card;
        listById(lid).cards.push(Object.assign(JSON.parse(JSON.stringify(src)), { id: newId('c'), template: false, created: Date.now() })); ctx.close(); Board.render();
      });
    }
  });

  Board.archiveList = function (lid) {
    const i = D.lists.findIndex(l => l.id === lid); const [l] = D.lists.splice(i, 1);
    D.archivedLists.unshift({ list: l, index: i }); Board.render();
    GW.flag(t('listArchived'), () => { const k = D.archivedLists.findIndex(x => x.list === l); if (k >= 0) Board.restoreList(k); });
  };
  Board.restoreList = function (k) { const [x] = D.archivedLists.splice(k, 1); D.lists.splice(Math.min(x.index, D.lists.length), 0, x.list); Board.render(); };
  Board.archiveCard = function (id) {
    const f = Board.findCard(id); if (!f) return;
    f.list.cards.splice(f.index, 1); D.archivedCards.unshift({ listId: f.list.id, card: f.card, index: f.index }); Board.render();
    GW.flag(t('cardArchived'), () => { const k = D.archivedCards.findIndex(x => x.card === f.card); if (k >= 0) Board.restoreCard(k); });
  };
  Board.restoreCard = function (k) {
    const [x] = D.archivedCards.splice(k, 1); const l = listById(x.listId) || D.lists[0];
    l.cards.splice(x.index != null ? Math.min(x.index, l.cards.length) : l.cards.length, 0, x.card); Board.render();
  };

  /* ───────── quick card editor ───────── */
  const QE = { el: null, id: null };
  Board.openQE = function (id) {
    Board.closeQE(true);
    const f = Board.findCard(id); if (!f) return;
    const src = document.querySelector(`[data-card="${id}"] .card`);
    if (src) src.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = src ? src.getBoundingClientRect() : { left: 200, top: 160, width: 256, right: 456 };
    const ov = document.createElement('div');
    ov.className = 'qe';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', t('editCard'));
    document.body.appendChild(ov);
    QE.el = ov; QE.id = id; QE.rect = r;
    renderQE();
    ov.addEventListener('mousedown', e => {
      if (performance.now() - Pop.closedAt < 60) return;
      if (!e.target.closest('.qe-card')) { saveQE(); Board.closeQE(); }
    });
    const ta = ov.querySelector('[data-qe-name]'); ta.focus(); ta.select();
  };
  function renderQE() {
    const f = Board.findCard(QE.id); if (!f) return Board.closeQE();
    const c = f.card, r = QE.rect, vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const prevName = QE.el.querySelector('[data-qe-name]');
    const name = prevName ? prevName.value : c.name;
    const w = Math.max(r.width, 256);
    const sideFlip = GW.isRTL() ? r.left - 200 < 0 : r.left + w + 200 > vw;
    const top = Math.max(8, Math.min(r.top, vh - 420));
    const left = GW.isRTL() ? Math.min(r.right, vw - 8) - w : r.left;
    QE.el.innerHTML = `<div class="qe-card" style="left:${left}px;top:${top}px;width:${w}px">
      <div class="card">${cardInner(c, { qe: true })}</div>
      <button class="btn btn-primary qe-save" type="button" data-qx="save">${t('save')}</button>
      <div class="qe-side${sideFlip ? ' flip' : ''}">
        <a href="${GW.HREF.card}?card=${c.id}">${icon('card')}${t('openCard')}</a>
        <button type="button" data-qx="labels" aria-haspopup="dialog">${icon('tag')}${t('editLabels')}</button>
        <button type="button" data-qx="members" aria-haspopup="dialog">${icon('user')}${t('changeMembers')}</button>
        <button type="button" data-qx="cover" aria-haspopup="dialog">${icon('cover')}${t('changeCover')}</button>
        <button type="button" data-qx="dates" aria-haspopup="dialog">${icon('clock')}${t('editDates')}</button>
        <button type="button" data-qx="move" aria-haspopup="dialog">${icon('arrowRight', 16, 'flip-rtl')}${t('moveCard')}</button>
        <button type="button" data-qx="copy" aria-haspopup="dialog">${icon('copy')}${t('copyCard')}</button>
        <button type="button" data-qx="link">${icon('link')}${t('copyLinkCard')}</button>
        <button type="button" data-qx="mirror" aria-haspopup="dialog">${icon('mirror')}${t('mirror')}</button>
        <button type="button" data-qx="archive">${icon('archive')}${t('archiveCard')}</button>
      </div></div>`;
    QE.el.querySelectorAll('.qe-side > *').forEach((b, i) => b.style.animationDelay = (i * 30) + 'ms');
    const ta = QE.el.querySelector('[data-qe-name]');
    ta.value = name; autosize(ta);
    ta.addEventListener('input', () => autosize(ta));
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveQE(); Board.closeQE(); } });
    const q = k => QE.el.querySelector(`[data-qx="${k}"]`);
    const refresh = () => { Board.render(); renderQE(); };
    q('save').onclick = () => { saveQE(); Board.closeQE(); };
    q('labels').onclick = e => Pop.open(e.currentTarget, P.labelsManage({ card: c, width: 304, onChange: refresh }));
    q('members').onclick = e => Pop.open(e.currentTarget, P.cardMembers(c, refresh));
    q('cover').onclick = e => Pop.open(e.currentTarget, P.cardCover(c, refresh));
    q('dates').onclick = e => Pop.open(e.currentTarget, P.cardDates(c, refresh));
    q('move').onclick = e => Pop.open(e.currentTarget, P.cardMove(c, 'move'));
    q('copy').onclick = e => Pop.open(e.currentTarget, P.cardMove(c, 'copy'));
    q('mirror').onclick = e => Pop.open(e.currentTarget, P.cardMove(c, 'mirror'));
    q('link').onclick = () => { GW.copyText(new URL(GW.HREF.card + '?card=' + c.id, location.href).href); GW.flag(t('linkCopied')); };
    q('archive').onclick = () => { Board.closeQE(); Board.archiveCard(c.id); };
  }
  Board.renderQE = () => QE.el && renderQE();
  function saveQE() {
    if (!QE.el) return; const ta = QE.el.querySelector('[data-qe-name]'); const f = Board.findCard(QE.id);
    if (ta && f && ta.value.trim()) f.card.name = ta.value.trim().replace(/\s*\n\s*/g, ' ');
  }
  Board.closeQE = function (silent) {
    if (!QE.el) return; const id = QE.id; QE.el.remove(); QE.el = null; QE.id = null; Pop.close(true);
    Board.render(); if (!silent) focusCard(id, '.card-edit');
  };
  GW.onEscape = function () { if (QE.el) { Board.closeQE(); return true; } if (ui.composer) { closeComposer(); return true; } return false; };

  /* quick-editor popovers */
  P.cardMembers = (c, refresh) => {
    const st = { q: '' };
    return {
      title: t('members'),
      render: () => {
        const q = st.q.toLowerCase();
        const match = m => !q || m.name.toLowerCase().includes(q) || m.user.includes(q);
        const onCard = c.members.map(GW.member).filter(match);
        const rest = D.boardMembers.map(GW.member).filter(m => !c.members.includes(m.id) && match(m));
        return `<div class="field"><input class="input" data-x="q" data-autofocus placeholder="${t('searchMembers')}" aria-label="${t('searchMembers')}" value="${esc(st.q)}"></div>
          ${onCard.length ? `<div class="sec-h">${t('cardMembers')}</div>${onCard.map(m => `<button type="button" class="mi" data-m="${m.id}">${GW.avatar(m, 32)}<span class="od-fill">${esc(m.name)}</span><span class="end">${icon('close')}</span></button>`).join('')}` : ''}
          ${rest.length ? `<div class="sec-h">${t('boardMembers')}</div>${rest.map(m => `<button type="button" class="mi" data-m="${m.id}">${GW.avatar(m, 32)}<span class="od-fill">${esc(m.name)}</span></button>`).join('')}` : ''}`;
      },
      bind: (b, ctx) => {
        const q = b.querySelector('[data-x="q"]');
        q.oninput = () => { st.q = q.value; ctx.rerender(); const n = ctx.el.querySelector('[data-x="q"]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
        b.querySelectorAll('[data-m]').forEach(x => x.onclick = () => {
          const id = x.dataset.m; c.members = c.members.includes(id) ? c.members.filter(z => z !== id) : [...c.members, id];
          refresh(); reanchorQE(ctx, 'members'); ctx.rerender();
        });
      }
    };
  };
  function reanchorQE(ctx, k) { const a = QE.el && QE.el.querySelector(`[data-qx="${k}"]`); if (a && Pop.cur) { Pop.cur.anchor = a; a.setAttribute('aria-expanded', 'true'); } }
  P.cardCover = (c, refresh) => ({
    title: t('coverH'),
    render: () => {
      const sel = c.cover && c.cover.color;
      return `<div class="sec-h">${t('size')}</div>
        <div class="od-row pop-pad" style="--od-gap:8px;margin-bottom:8px">
          <button type="button" class="od-fill" data-size="normal" aria-pressed="${!(c.cover && c.cover.full)}" style="height:62px;border-radius:4px;box-shadow:inset 0 0 0 ${!(c.cover && c.cover.full) ? '2px var(--focus)' : '1px var(--ds-border)'};padding:4px;display:grid;grid-template-rows:24px 1fr;gap:4px"><span style="border-radius:3px 3px 0 0;background:${sel ? `var(--acc-${sel}-2)` : 'var(--btn-bg)'}"></span><span style="display:grid;gap:3px;padding:0 4px"><span style="height:4px;border-radius:2px;background:var(--btn-hover);width:80%"></span><span style="height:4px;border-radius:2px;background:var(--btn-hover);width:50%"></span></span></button>
          <button type="button" class="od-fill" data-size="full" aria-pressed="${!!(c.cover && c.cover.full)}" style="height:62px;border-radius:4px;box-shadow:inset 0 0 0 ${c.cover && c.cover.full ? '2px var(--focus)' : '1px var(--ds-border)'};padding:4px;background:${sel ? `var(--acc-${sel}-2)` : 'var(--btn-bg)'};display:grid;align-content:end;gap:3px"><span style="height:4px;border-radius:2px;background:#FFFFFFB3;width:80%"></span><span style="height:4px;border-radius:2px;background:#FFFFFFB3;width:50%"></span></button>
        </div>
        ${c.cover ? `<div class="pop-pad" style="margin-bottom:8px"><button class="btn btn-block" type="button" data-x="rm">${t('removeCover')}</button></div>` : ''}
        <div class="sec-h">${t('colors')}</div>
        <div class="swatches">${GW.COLORS.map(k => `<button type="button" class="swatch" data-c="${k}" style="--sw:var(--acc-${k}-2)" aria-pressed="${sel === k}" aria-label="${GW.colorName(k)}"></button>`).join('')}</div>
        <div class="sec-h">${t('attachmentsH')}</div>
        <div class="pop-pad"><label class="btn btn-block" style="cursor:pointer">${icon('upload')}${t('uploadCover')}<input type="file" accept="image/*" class="sr-only" data-x="up"></label></div>
        <p class="pop-note small" style="margin-top:8px">${t('coverTip')}</p>`;
    },
    bind: (b, ctx) => {
      const ch = () => { refresh(); reanchorQE(ctx, 'cover'); ctx.rerender(); };
      b.querySelectorAll('[data-c]').forEach(x => x.onclick = () => { c.cover = { color: x.dataset.c, full: c.cover && c.cover.full }; ch(); });
      b.querySelectorAll('[data-size]').forEach(x => x.onclick = () => { if (!c.cover) c.cover = { color: 'blue' }; c.cover.full = x.dataset.size === 'full'; ch(); });
      const rm = b.querySelector('[data-x="rm"]'); if (rm) rm.onclick = () => { delete c.cover; ch(); };
      b.querySelector('[data-x="up"]').onchange = e => { const f = e.target.files && e.target.files[0]; if (!f) return; c.cover = { upload: URL.createObjectURL(f) }; ch(); };
    }
  });
  P.cardDates = (c, refresh) => {
    const due = c.due ? new Date(c.due.at) : new Date(2026, 11, 10, 12, 0);
    const st = { y: due.getFullYear(), m: due.getMonth(), sel: new Date(due), start: false, startDate: null, dueOn: !!c.due || true, time: `${due.getHours()}:${String(due.getMinutes()).padStart(2, '0')}` };
    const fmt = d => `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
    return {
      title: t('datesH'),
      render: () => {
        const first = new Date(st.y, st.m, 1); const startDow = first.getDay(); const days = new Date(st.y, st.m + 1, 0).getDate();
        const prevDays = new Date(st.y, st.m, 0).getDate();
        let cells = GW.dow().map(d => `<span class="dow">${d}</span>`).join('');
        for (let i = 0; i < 42; i++) {
          const dn = i - startDow + 1; let d, out = false;
          if (dn < 1) { d = new Date(st.y, st.m - 1, prevDays + dn); out = true; } else if (dn > days) { d = new Date(st.y, st.m + 1, dn - days); out = true; } else d = new Date(st.y, st.m, dn);
          const isSel = st.sel && d.toDateString() === st.sel.toDateString();
          const isToday = d.toDateString() === GW.NOW.toDateString();
          cells += `<button type="button" class="${out ? 'out' : ''}${isToday ? ' today' : ''}" data-d="${d.getFullYear()}-${d.getMonth()}-${d.getDate()}" aria-pressed="${isSel}" aria-label="${GW.fmtDate(d)}">${d.getDate()}</button>`;
        }
        return `<div class="cal"><div class="cal-h"><button class="ibtn" type="button" data-nav="-1" aria-label="${t('back')}">${GW.isRTL() ? icon('chevRight') : icon('chevLeft')}</button><span class="t">${GW.monthLong(st.m)} ${st.y}</span><button class="ibtn" type="button" data-nav="1" aria-label="${t('more')}">${GW.chevFwd()}</button></div><div class="cal-g">${cells}</div></div>
          <div class="field" style="margin-bottom:4px"><span class="field-label">${t('startDate')}</span></div>
          <div class="date-row"><input type="checkbox" class="cbx" data-x="start" ${st.start ? 'checked' : ''} aria-label="${t('startDate')}"><input class="input" ${st.start ? '' : 'disabled'} value="${st.start && st.startDate ? fmt(st.startDate) : 'M/D/YYYY'}" aria-label="${t('startDate')}"></div>
          <div class="field" style="margin-bottom:4px"><span class="field-label">${t('dueDateL')}</span></div>
          <div class="date-row"><input type="checkbox" class="cbx" data-x="dueon" ${st.dueOn ? 'checked' : ''} aria-label="${t('dueDateL')}"><input class="input" data-x="duedate" ${st.dueOn ? '' : 'disabled'} value="${st.sel ? fmt(st.sel) : ''}" aria-label="${t('dueDateL')}"><input class="input" data-x="time" ${st.dueOn ? '' : 'disabled'} value="${st.time}" aria-label="${t('time')}" style="width:80px"></div>
          <div class="field"><label for="dt-rec">${t('recurring')}</label><select id="dt-rec" class="select"><option>${t('never')}</option><option>${t('daily')}</option><option>${t('weekly')}</option><option>${t('monthly')}</option></select></div>
          <div class="field"><label for="dt-rem">${t('reminder')}</label><select id="dt-rem" class="select"><option>${t('none')}</option><option>${t('atDue')}</option><option>${t('min5')}</option><option>${t('hour1')}</option><option selected>${t('day1')}</option><option>${t('day2')}</option></select></div>
          <p class="pop-note small">${t('reminderNote')}</p>
          <div class="pop-pad od-stack"><button class="btn btn-primary btn-block" type="button" data-x="save">${t('save')}</button><button class="btn btn-block" type="button" data-x="rm">${t('remove')}</button></div>`;
      },
      bind: (b, ctx) => {
        b.querySelectorAll('[data-nav]').forEach(x => x.onclick = () => { st.m += +x.dataset.nav; if (st.m < 0) { st.m = 11; st.y--; } if (st.m > 11) { st.m = 0; st.y++; } ctx.rerender(); });
        b.querySelectorAll('[data-d]').forEach(x => x.onclick = () => {
          const [y, m, d] = x.dataset.d.split('-').map(Number); const nd = new Date(y, m, d);
          if (st.start && !st.startDate) st.startDate = nd; else st.sel = nd;
          st.y = y; st.m = m; ctx.rerender();
        });
        b.querySelector('[data-x="start"]').onchange = e => { st.start = e.target.checked; ctx.rerender(); };
        b.querySelector('[data-x="dueon"]').onchange = e => { st.dueOn = e.target.checked; ctx.rerender(); };
        b.querySelector('[data-x="time"]').oninput = e => { st.time = e.target.value; };
        b.querySelector('[data-x="save"]').onclick = () => {
          if (st.dueOn && st.sel) {
            const [hh, mm] = (st.time.match(/(\d{1,2}):(\d{2})/) || [0, 12, '00']).slice(1).map(Number);
            const d = new Date(st.sel); d.setHours(hh || 0, mm || 0);
            c.due = { at: d.toISOString(), done: c.due ? c.due.done : false };
          } else delete c.due;
          ctx.close(); refresh();
        };
        b.querySelector('[data-x="rm"]').onclick = () => { delete c.due; ctx.close(); refresh(); };
      }
    };
  };
  P.cardMove = (c, mode) => {
    const f = Board.findCard(c.id);
    const st = { tab: 'board', list: f.list.id, pos: f.index };
    const title = { move: t('moveCardH'), copy: t('copyCardH'), mirror: t('mirrorH') }[mode];
    return {
      title,
      render: () => {
        const l = listById(st.list) || D.lists[0];
        const n = l.cards.length + (st.list === f.list.id && mode === 'move' ? 0 : 1);
        const keep = mode === 'copy' ? `<div class="field"><label for="cc-name">${t('title')}</label><textarea id="cc-name" class="textarea" data-autofocus style="min-height:56px" dir="auto">${esc(c.name)}</textarea></div>
          <div class="sec-h">${t('keep')}</div>
          ${c.check ? `<label class="check"><input type="checkbox" checked data-k="check"><span>${t('checklists')} (${c.check[1]})</span></label>` : ''}
          ${c.labels.length ? `<label class="check"><input type="checkbox" checked data-k="labels"><span>${t('labels')} (${c.labels.length})</span></label>` : ''}
          ${c.members.length ? `<label class="check"><input type="checkbox" checked data-k="members"><span>${t('members')} (${c.members.length})</span></label>` : ''}
          ${c.attach ? `<label class="check"><input type="checkbox" checked data-k="attach"><span>${t('attachmentsK')} (${c.attach})</span></label>` : ''}
          ${c.comments ? `<label class="check"><input type="checkbox" data-k="comments"><span>${t('commentsK')} (${c.comments})</span></label>` : ''}
          ${c.stickers && c.stickers.length ? `<label class="check"><input type="checkbox" checked data-k="stickers"><span>${t('stickersK')} (${c.stickers.length})</span></label>` : ''}
          <div class="sec-h">${t('copyTo')}</div>` : '';
        return `${mode !== 'copy' ? `<div class="tabs" role="tablist"><button class="tab" type="button" role="tab" data-tab="inbox" aria-selected="${st.tab === 'inbox'}">${t('inboxTab')}</button><button class="tab" type="button" role="tab" data-tab="board" aria-selected="${st.tab === 'board'}">${t('boardTab')}</button></div>` : ''}
          ${keep}
          ${st.tab === 'inbox' ? `<p class="pop-note od-row" style="--od-gap:6px">${icon('lock')}${t('inboxNote')}</p>` : `${mode !== 'copy' ? `<div class="sec-h">${t('selectDest')}</div>` : ''}
          <div class="field"><label for="mv-b">${t('board')}</label><select id="mv-b" class="select"><option>${esc(D.board.name)}</option></select></div>
          <div class="od-row pop-pad" style="margin-bottom:12px"><div class="field od-fill" style="padding:0;margin:0"><label for="mv-l">${t('list')}</label><select id="mv-l" class="select">${D.lists.map(x => `<option value="${x.id}" ${x.id === st.list ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
          <div class="field" style="padding:0;margin:0;width:96px"><label for="mv-p">${t('position')}</label><select id="mv-p" class="select">${Array.from({ length: Math.max(n, 1) }, (_, i) => `<option value="${i}" ${i === Math.min(st.pos, n - 1) ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></div></div>`}
          ${mode === 'mirror' ? `<p class="pop-note small">${t('mirrorNote')}</p>` : ''}
          <div class="pop-pad"><button class="btn btn-primary" type="button" data-x="go">${{ move: t('move'), copy: t('createCard'), mirror: t('mirror') }[mode]}</button></div>`;
      },
      bind: (b, ctx) => {
        b.querySelectorAll('[data-tab]').forEach(x => x.onclick = () => { st.tab = x.dataset.tab; ctx.rerender(); });
        const sl = b.querySelector('#mv-l'); if (sl) sl.onchange = () => { st.list = sl.value; st.pos = 0; ctx.rerender(); };
        const sp = b.querySelector('#mv-p'); if (sp) sp.onchange = () => { st.pos = +sp.value; };
        b.querySelector('[data-x="go"]').onclick = () => {
          const dest = listById(st.list);
          if (st.tab === 'inbox') { ctx.close(); Board.closeQE(true); Board.archiveCard(c.id); return; }
          if (mode === 'move') {
            const cur = Board.findCard(c.id); cur.list.cards.splice(cur.index, 1); dest.cards.splice(Math.min(st.pos, dest.cards.length), 0, c);
            ctx.close(); Board.closeQE(true); Board.render(); GW.flag(t('cardMoved', { x: dest.name }));
          } else {
            const cp = JSON.parse(JSON.stringify(c)); cp.id = newId('c'); cp.created = Date.now();
            if (mode === 'copy') {
              cp.name = (b.querySelector('#cc-name').value.trim() || c.name);
              b.querySelectorAll('[data-k]').forEach(k => { if (!k.checked) { if (k.dataset.k === 'labels') cp.labels = []; else if (k.dataset.k === 'members') cp.members = []; else delete cp[k.dataset.k]; } });
              const ck = b.querySelector('[data-k="comments"]'); if (!ck || !ck.checked) delete cp.comments;
            } else cp.mirror = true;
            dest.cards.splice(Math.min(st.pos, dest.cards.length), 0, cp);
            ctx.close(); Board.render(); renderQE(); GW.flag(mode === 'copy' ? t('cardCopied', { x: dest.name }) : t('mirrorAdded', { x: dest.name }));
          }
        };
      }
    };
  };

  /* ───────── filter ───────── */
  const F = { kw: '', members: new Set(), status: new Set(), due: new Set(), labels: new Set(), activity: new Set(), mode: 'any', showMembers: false, showLabels: false };
  GW.filter = {
    state: F,
    count() { return (F.kw.trim() ? 1 : 0) + F.members.size + F.status.size + F.due.size + F.labels.size + F.activity.size; },
    match(c) {
      const kw = F.kw.trim().toLowerCase();
      if (kw) {
        const hay = [c.name, ...c.labels.map(id => (GW.labelById(id) || {}).name || ''), ...c.members.map(id => (GW.member(id) || {}).name || '')].join(' ').toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      const all = F.mode === 'all';
      if (F.members.size) {
        const tests = [...F.members].map(m => m === 'none' ? c.members.length === 0 : m === 'me' ? c.members.includes('g') : c.members.includes(m));
        if (all ? !tests.every(Boolean) : !tests.some(Boolean)) return false;
      }
      if (F.status.size) { if (!((F.status.has('complete') && c.done) || (F.status.has('incomplete') && !c.done))) return false; }
      if (F.due.size) {
        const ds = dueState(c); const d = c.due ? new Date(c.due.at) - GW.NOW : null;
        const ok = (F.due.has('none') && !c.due) || (F.due.has('over') && ds === 'over') || (c.due && !c.due.done && d >= 0 && ((F.due.has('day') && d <= 864e5) || (F.due.has('week') && d <= 7 * 864e5) || (F.due.has('month') && d <= 31 * 864e5)));
        if (!ok) return false;
      }
      if (F.labels.size) {
        const tests = [...F.labels].map(l => l === 'none' ? c.labels.length === 0 : c.labels.includes(l));
        if (all ? !tests.every(Boolean) : !tests.some(Boolean)) return false;
      }
      if (F.activity.size) {
        const a = c.active || 0;
        const ok = (F.activity.has('1w') && a <= 7) || (F.activity.has('2w') && a <= 14) || (F.activity.has('4w') && a <= 28) || (F.activity.has('none') && a > 28);
        if (!ok) return false;
      }
      return true;
    },
    total() { return D.lists.reduce((n, l) => n + l.cards.filter(GW.filter.match).length, 0); },
    apply() { Board.render(); GW.renderBoardbar(); const a = document.querySelector('[data-act="filter"]'); if (Pop.cur && a) { Pop.cur.anchor = a; a.setAttribute('aria-expanded', 'true'); } },
    clear() { F.kw = ''; ['members', 'status', 'due', 'labels', 'activity'].forEach(k => F[k].clear()); F.mode = 'any'; GW.filter.apply(); if (Pop.cur) Pop.render(false); },
    panel() {
      return {
        title: t('filter'), width: 384,
        render: () => {
          const cb = (set, val, label, extra) => `<label class="check" style="padding-inline-start:8px"><input type="checkbox" data-set="${set}" value="${val}" ${F[set].has(val) ? 'checked' : ''}><span class="od-row" style="--od-gap:8px">${extra || ''}<span>${label}</span></span></label>`;
          const dueIco = (bg, fg, ic) => `<span style="width:24px;height:24px;border-radius:50%;display:grid;place-items:center;background:${bg};color:${fg}">${icon(ic)}</span>`;
          const me = GW.member('g');
          return `<div class="field"><label for="f-kw">${t('keyword')}</label><input id="f-kw" class="input" data-autofocus placeholder="${t('keywordPh')}" value="${esc(F.kw)}"><span class="helper">${t('keywordHelp')}</span></div>
            <div class="field" style="margin-bottom:0"><span class="field-label">${t('members')}</span></div>
            ${cb('members', 'none', `<strong style="font-size:12px">${t('noMembers')}</strong>`, `<span style="width:24px;height:24px;border-radius:50%;display:grid;place-items:center;background:var(--btn-bg)">${icon('user')}</span>`)}
            ${cb('members', 'me', `<strong style="font-size:12px">${t('assignedMe')}</strong>`, GW.avatar(me))}
            <div class="check" style="padding-inline-start:8px"><input type="checkbox" class="cbx" data-x="allmembers" ${D.boardMembers.filter(x => x !== 'g').every(x => F.members.has(x)) ? 'checked' : ''} aria-label="${t('selectMembers')}"><button type="button" class="od-fill od-row" data-x="showm" aria-expanded="${F.showMembers}" style="justify-content:space-between;color:var(--ds-text-subtle)">${t('selectMembers')}${icon(F.showMembers ? 'chevUp' : 'chevDown')}</button></div>
            ${F.showMembers ? D.boardMembers.filter(x => x !== 'g').map(id => cb('members', id, esc(GW.member(id).name), GW.avatar(GW.member(id)))).join('') : ''}
            <div class="field" style="margin:8px 0 0"><span class="field-label">${t('cardStatus')}</span></div>
            ${cb('status', 'complete', t('markedComplete'))}${cb('status', 'incomplete', t('notMarkedComplete'))}
            <div class="field" style="margin:8px 0 0"><span class="field-label">${t('dueDate')}</span></div>
            ${cb('due', 'none', t('noDates'), dueIco('var(--btn-bg)', 'var(--ds-text-subtle)', 'calendar'))}
            ${cb('due', 'over', t('overdue'), dueIco('var(--due-over-bg)', 'var(--due-over-fg)', 'clock'))}
            ${cb('due', 'day', t('dueNextDay'), dueIco('var(--due-soon-bg)', 'var(--due-soon-fg)', 'clock'))}
            ${cb('due', 'week', t('dueNextWeek'), dueIco('var(--btn-bg)', 'var(--ds-text-subtle)', 'clock'))}
            ${cb('due', 'month', t('dueNextMonth'), dueIco('var(--btn-bg)', 'var(--ds-text-subtle)', 'clock'))}
            <div class="field" style="margin:8px 0 0"><span class="field-label">${t('labels')}</span></div>
            ${cb('labels', 'none', t('noLabels'), `<span style="width:24px;height:24px;border-radius:50%;display:grid;place-items:center;background:var(--btn-bg)">${icon('tag')}</span>`)}
            ${D.labels.slice(0, 3).map(l => `<label class="check" style="padding-inline-start:8px"><input type="checkbox" data-set="labels" value="${l.id}" ${F.labels.has(l.id) ? 'checked' : ''}>${GW.labelHTML(l, 'big od-fill')}</label>`).join('')}
            <div class="check" style="padding-inline-start:8px"><input type="checkbox" class="cbx" data-x="alllabels" ${D.labels.slice(3).every(l => F.labels.has(l.id)) ? 'checked' : ''} aria-label="${t('selectLabels')}"><button type="button" class="od-fill od-row" data-x="showl" aria-expanded="${F.showLabels}" style="justify-content:space-between;color:var(--ds-text-subtle)">${t('selectLabels')}${icon(F.showLabels ? 'chevUp' : 'chevDown')}</button></div>
            ${F.showLabels ? D.labels.slice(3).map(l => `<label class="check" style="padding-inline-start:8px"><input type="checkbox" data-set="labels" value="${l.id}" ${F.labels.has(l.id) ? 'checked' : ''}>${GW.labelHTML(l, 'big od-fill')}</label>`).join('') : ''}
            <div class="field" style="margin:8px 0 0"><span class="field-label">${t('activity')}</span></div>
            ${cb('activity', '1w', t('act1w'))}${cb('activity', '2w', t('act2w'))}${cb('activity', '4w', t('act4w'))}${cb('activity', 'none', t('actNone'))}
            <div class="sep"></div>
            <div class="field"><select class="select" data-x="mode" aria-label="${t('matchAny')}"><option value="any" ${F.mode === 'any' ? 'selected' : ''}>${t('matchAny')}: ${t('matchAnySub')}</option><option value="all" ${F.mode === 'all' ? 'selected' : ''}>${t('matchAll')}: ${t('matchAllSub')}</option></select></div>
            ${GW.filter.count() ? `<div class="od-row pop-pad" style="justify-content:space-between"><span class="helper" style="font-size:14px">${t('cardsMatch', { n: GW.filter.total() })}</span><button class="btn" type="button" data-x="clear">${t('clearAll')}</button></div>` : ''}`;
        },
        bind: (b, ctx) => {
          const kw = b.querySelector('#f-kw');
          kw.oninput = () => { F.kw = kw.value; GW.filter.apply(); ctx.rerender(); const n = ctx.el.querySelector('#f-kw'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
          b.querySelectorAll('[data-set]').forEach(x => x.onchange = () => { const s = F[x.dataset.set]; x.checked ? s.add(x.value) : s.delete(x.value); GW.filter.apply(); ctx.rerender(); });
          b.querySelector('[data-x="showm"]').onclick = () => { F.showMembers = !F.showMembers; ctx.rerender(); };
          b.querySelector('[data-x="showl"]').onclick = () => { F.showLabels = !F.showLabels; ctx.rerender(); };
          b.querySelector('[data-x="allmembers"]').onchange = e => { D.boardMembers.filter(x => x !== 'g').forEach(id => e.target.checked ? F.members.add(id) : F.members.delete(id)); GW.filter.apply(); ctx.rerender(); };
          b.querySelector('[data-x="alllabels"]').onchange = e => { D.labels.slice(3).forEach(l => e.target.checked ? F.labels.add(l.id) : F.labels.delete(l.id)); GW.filter.apply(); ctx.rerender(); };
          b.querySelector('[data-x="mode"]').onchange = e => { F.mode = e.target.value; GW.filter.apply(); ctx.rerender(); };
          const c = b.querySelector('[data-x="clear"]'); if (c) c.onclick = () => GW.filter.clear();
        }
      };
    }
  };

  /* ───────── keyboard shortcuts (Trello's) ───────── */
  document.addEventListener('keydown', e => {
    if (e.target.closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (Pop.cur || GW.dialog.cur || QE.el) return;
    const focusedCard = document.activeElement && document.activeElement.closest && document.activeElement.closest('.card[data-card-id]');
    const cardId = (focusedCard && focusedCard.dataset.cardId) || ui.hoverCard;
    if (e.key === ';') { D.board.labelsOpen = !D.board.labelsOpen; document.body.classList.toggle('labels-open', D.board.labelsOpen); }
    else if ((e.key === 'e' || e.key === 'E') && cardId) { e.preventDefault(); Board.openQE(cardId); }
    else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); GW.openAct('filter'); }
    else if (e.key === 'x' || e.key === 'X') { GW.filter.clear(); }
    else if (e.key === 'q' || e.key === 'Q') { F.members.has('me') ? F.members.delete('me') : F.members.add('me'); GW.filter.apply(); }
    else if (e.key === '/') { e.preventDefault(); const s = document.getElementById('search-input'); s && s.focus(); }
    else if (e.key === ']') { GW.openAct('board-menu'); }
    else if ((e.key === 'n' || e.key === 'N') && ui.hoverList) { e.preventDefault(); openComposer(ui.hoverList, false); }
    else if ((e.key === 'c' || e.key === 'C') && cardId) { Board.archiveCard(cardId); }
  });

  /* ───────── boot ───────── */
  GW.boot = function (opts) {
    opts = opts || {};
    GW.mountApp();
    bindBoard();
    const hash = location.hash.replace('#', '');
    const open = hash || opts.open || '';
    if (opts.setup) opts.setup(GW);
    window.addEventListener('hashchange', () => location.reload());
    setTimeout(() => { if (opts.routes && opts.routes[open]) opts.routes[open](GW); else if (opts.routes && opts.routes['']) opts.routes[''](GW); }, 60);
  };
  Board.ui = ui;
  Board.openComposer = openComposer;
  Board.collapse = id => { ui.collapsed.add(id); Board.render(); };
})();
