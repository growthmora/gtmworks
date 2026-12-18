/* gtmworks · round 10 · B. Hierarchy and detail.
   B3: one visible icon per notification in the bell. B4: Inbox's title says what is there. B5: on Numbers, for someone
   who can't answer, the tile ends at the step line, with "Why" on it. B7: the board name keeps its full name in reach. */
(function () {
  const GW = window.GW, S = GW.screens, A = GW.acts, esc = GW.esc;

  /* B3. On a card group's first notification, the card's icon marks the card; the row's own "Mark as read" goes */
  const baseBell = GW.pops.bell;
  if (baseBell) GW.pops.bell = (app, ...r) => { const s = baseBell(app, ...r);
    s.html = s.html.replace(/(<button class="btn btn-icon btn-sm m-press r9-ntcard"[^>]*>[\s\S]*?<\/button>)<button class="btn btn-icon btn-sm m-press" data-act="ntRead"[^>]*>[\s\S]*?<\/button>/g, '$1');
    return s; };

  /* B4. "Waiting on you" only when something waits; otherwise "Inbox", with the mentions it lists */
  const baseHead = S.inbox.head;
  S.inbox.head = app => { const h = baseHead(app); if ((app.mem.ibxFilter || 'wait') !== 'wait' || app.s.inboxCount) return h;
    return h.replace('<h1 class="ph-title">Waiting on you</h1>', '<h1 class="ph-title">Inbox</h1>'); };

  /* B5. Numbers: "Why" is a link on the step line; the reason opens under it only when asked */
  const baseNb = S.numbers.body;
  S.numbers.body = app => baseNb(app).replace(/(<div class="r6-next" data-next="([^"]+)">)((?:(?!<div class="r6-next")[\s\S])*?)(<span class="t-12 muted r8-waiton">[\s\S]*?<\/span>)<\/p><details class="r7-why"><summary class="t-12">Why<\/summary>(<p class="t-12 ink2">[\s\S]*?<\/p>)<\/details>/g,
    (m, open, name, head, wait, why) => { const on = !!(app.mem.r10why || {})[name];
      return `${open}${head}${wait.replace(/<\/span>$/, `<span aria-hidden="true"> · </span><button class="linkbtn t-12 r10-why m-press" data-act="r10Why" data-arg="${name}" aria-expanded="${on}">Why</button></span>`)}</p>${on ? why.replace('<p class="', '<p class="r10-why-text ') : ''}`; });
  A.r10Why = (app, el) => { const k = el.dataset.arg, m = (app.mem.r10why = app.mem.r10why || {}); m[k] = !m[k]; app.update('body'); };

  /* B7. the board name: its full name as the tooltip, and a name that says it opens the board switcher */
  const baseHd = S.plan.head;
  S.plan.head = function (...a) { const h = baseHd.apply(this, a), n = esc(GW.boardInfo.name);
    return typeof h === 'string' ? h.replace(/aria-label="Board: [^"]*\. Switch board \(B\)"/, `aria-label="${n}. Opens the board switcher (B)" title="${n}"`) : h; };
})();
