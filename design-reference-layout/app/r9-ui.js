/* gtmworks · round 9 · B. Hierarchy and detail.
   Inbox's head counts what it lists. (The Kanban footer, the bell's card button, Numbers' "Waiting on" line, the
   Viewer's task card and the disabled solid button are fixed where they are drawn; see NOTES "Round 9".) */
(function () {
  const GW = window.GW, S = GW.screens;
  /* B6. "4 waiting · 1 mention": the Waiting list holds the asks and the unread mentions, so the head says both */
  const baseHead = S.inbox.head;
  S.inbox.head = app => { const h = baseHead(app), mine = GW.inbox.filter(i => GW.forOf(i) === GW.me), m = mine.filter(i => i.kind === 'mention' && !(i.seen || i.read) && !i.done).length;
    if ((app.mem.ibxFilter || 'wait') !== 'wait' || !m) return h;
    return app.s.inboxCount ? h.replace('&nbsp;waiting</span>', `&nbsp;waiting · ${m} mention${m === 1 ? '' : 's'}</span>`)
      : h.replace('<h1 class="ph-title">Waiting on you</h1>', `<h1 class="ph-title">Waiting on you</h1><span class="tag tag-wait">${m} mention${m === 1 ? '' : 's'}</span>`); };
})();
