/* gtmworks · round 7 · E30–E31. Lead reads what you typed.
   E30: Create a board with AI takes its name and lists from the description.
   E31: one sentence changes labels, lists, people and due dates at once ("give every overdue reel to Mona and move it
   to Review"), on every view, with a card-by-card preview, Apply and Undo. */
(function () {
  const GW = window.GW;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  /* ── E30 ── */
  const KINDS = [
    [/podcast/i, ['Guest ideas', 'Booked', 'Recording', 'Editing', 'Published'], ['Shortlist five guests', 'Write the episode outline', 'Record the intro', 'Cut the trailer']],
    [/webinar/i, ['Topics', 'Speakers', 'Promotion', 'Rehearsal', 'Follow-up'], ['Pick the topic', 'Invite the speaker', 'Announcement email', 'Dry run']],
    [/course|class|cohort/i, ['Outline', 'Recording', 'Editing', 'Sales page', 'Launch'], ['Module list', 'Record lesson 1', 'Early-bird offer', 'Launch email']],
    [/event|meetup|conference/i, ['Ideas', 'Venue and date', 'Invites', 'On the day', 'After'], ['Choose the venue', 'Guest list', 'Run sheet', 'Thank-you email']],
    [/newsletter|email/i, ['Ideas', 'Drafting', 'Review', 'Scheduled', 'Sent'], ['Subject lines', 'Main story', 'Call to action']],
    [/hiring|recruit|job/i, ['Roles', 'Applied', 'Interview', 'Offer', 'Hired'], ['Write the job post', 'Share on LinkedIn']],
    [/seo|blog|article/i, ['Keywords', 'Briefs', 'Writing', 'Review', 'Published'], ['Keyword list', 'First brief']],
    [/launch|campaign|product/i, ['Ideas', 'Brief', 'Production', 'Review', 'Live', 'Results'], ['Launch brief', 'Ad set', 'Launch email']],
    [/social|instagram|tiktok|reel/i, ['Ideas', 'Scripting', 'Shooting', 'Scheduled', 'Posted'], ['Ten hooks', 'Shot list']]
  ];
  GW.aiBoard = text => {
    const t = (text || '').trim().replace(/\s+/g, ' ');
    const head = t.replace(/^(please\s+)?(make|create|build|plan|set up|start)\s+(me\s+)?(a|an|the|my|our)?\s*(board|plan)?\s*(for|to|about)?\s*/i, '').replace(/^(a|an|the|my|our)\s+/i, '');
    let title = cap(head.split(/\s+(with|for|that|so|where|including)\s+|[,.;:]/i)[0].trim()).slice(0, 48) || 'New board';
    if (!/board|plan|calendar|tracker|launch|pipeline/i.test(title) && title.split(' ').length <= 2) title += ' board';
    const k = KINDS.find(([re]) => re.test(t)), lists = k ? k[1].slice() : ['Ideas', 'To do', 'Doing', 'Review', 'Done'];
    /* "with guests and episodes", "including X, Y and Z": these become the first cards */
    const m = /\b(with|including|covering|for)\s+(.+)$/i.exec(t), named = m ? m[2].replace(/[.]+$/, '').split(/,\s*|\s+and\s+/).map(x => cap(x.trim())).filter(x => x && x.length < 40).slice(0, 5) : [];
    const starters = named.length ? named : (k ? k[2] : ['First idea']);
    return { title, lists: lists.map((n, i) => [n, i === 0 ? starters : i === 1 && k && named.length ? k[2].slice(0, 2) : []]) };
  };

  /* ── E31 ── */
  const D = () => GW.viewDates;
  const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10 };
  const listOf = id => GW.lists.find(l => l.cards.includes(id));
  const findList = s => GW.lists.slice().sort((a, b) => b.n.length - a.n.length).find(l => new RegExp(`\\b${l.n.replace(/[^\w ]/g, '.?')}\\b`, 'i').test(s));
  const findPerson = s => Object.keys(GW.people).find(p => new RegExp(`\\b${GW.people[p].n}\\b`, 'i').test(s));
  const findLabel = s => GW.labels.find(L => L.n && new RegExp(`\\b${L.n.replace(/[^\w]/g, '.?')}s?\\b`, 'i').test(s));
  const WEEK = { monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, sunday: 0 };
  GW.r7Understand = (q, view, old) => {
    const s = q.trim();
    /* destinations come after "to" / "into" / "label" / "due": take them out before reading which cards are meant */
    const mv = /\b(?:move|put)\b[^.]*?\b(?:to|into)\s+(.+?)(?=\s+and\s+|,|$)/i.exec(s), mvList = mv && findList(mv[1]);
    const give = /\b(?:give|assign)\b[^.]*?\bto\s+(\w+)/i.exec(s) || /\bassign\s+(\w+)\b/i.exec(s), who = give && findPerson(give[1]);
    const addL = /\b(?:add|tag)\b[^.]*?\b(?:label|tag)?\s*["“]?(\w[\w& ]*?)["”]?(?=\s+(?:to|on)\b|\s+and\s+|,|$)/i.exec(s), lab = addL && /label|tag/i.test(s) && findLabel(addL[1]);
    const rmL = /\bremove\b[^.]*?\blabel\s+["“]?(\w[\w& ]*?)["”]?(?=\s+from\b|\s+and\s+|,|$)/i.exec(s), rmLab = rmL && findLabel(rmL[1]);
    const shift = /(\d+|a|an|one|two|three|four|five|six|seven|ten)\s+(day|week)s?\s+(later|earlier|forward|back)/i.exec(s);
    const dueDay = /\bdue\s+(?:on\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|dec(?:ember)?\s+\d+|jan(?:uary)?\s+\d+)/i.exec(s);
    const ops = [mvList && 'move', who && 'give', lab && 'label', rmLab && 'unlabel', (shift || dueDay) && 'date'].filter(Boolean);
    if (ops.length < 2 && !mvList && !who && !lab && !rmLab && !dueDay) return old(q, view);
    /* which cards: label, list (only if it isn't the destination), person (only if not the one given to), overdue, all */
    const dest = x => x && x.slice(x.search(/\b(?:to|into)\s+/i));
    let rest = s; [mv && dest(mv[0]), give && (/\bto\s/i.test(give[0]) ? dest(give[0]) : give[1]), addL && lab && addL[0], rmL && rmL[0], dueDay && dueDay[0]].filter(Boolean).forEach(x => { rest = rest.replace(x, ' '); });
    let ids = GW.viewIds.shown(), what = [];
    const fl = findLabel(rest); if (fl) { ids = ids.filter(id => (GW.cards[id].l || []).includes(fl.id)); what.push(`labelled ${fl.n}`); }
    const fli = findList(rest); if (fli) { ids = ids.filter(id => fli.cards.includes(id)); what.push(`in ${fli.n}`); }
    const fp = findPerson(rest); if (fp) { ids = ids.filter(id => (GW.cards[id].m || []).includes(fp)); what.push(`${GW.people[fp].n}’s`); }
    if (/overdue|late\b/i.test(rest)) { ids = ids.filter(id => GW.cards[id].due && GW.cards[id].due.s === 'over'); what.push('overdue'); }
    if (!what.length && !/\b(all|every|everything)\b/i.test(rest)) return { err: 'Say which cards: a label (“reels”), a list (“Review”), a person (“Mona’s”), “overdue” or “every card”.' };
    const n = shift ? (+shift[1] || NUM[shift[1].toLowerCase()] || 1) * (/week/i.test(shift[2]) ? 7 : 1) * (/later|forward/i.test(shift[3]) ? 1 : -1) : 0;
    const dueTo = due => { if (n) return D().add(due, n); if (!dueDay) return due; const w = dueDay[1].toLowerCase(); if (WEEK[w] != null) { let d = D().TODAY; for (let i = 1; i <= 7; i++) { d = D().add(D().TODAY, i); if (new Date(d + 'T12:00').getDay() === WEEK[w]) break; } return d; } const mm = /(dec|jan)\w*\s+(\d+)/i.exec(w); return `${/jan/i.test(mm[1]) ? 2027 : 2026}-${/jan/i.test(mm[1]) ? '01' : '12'}-${mm[2].padStart(2, '0')}`; };
    const rows = ids.map(id => { const c = GW.cards[id], L = listOf(id), was = { l: (c.l || []).slice(), m: (c.m || []).slice(), list: L, ix: L ? L.cards.indexOf(id) : -1, due: D().dueOf(id), start: D().startOf(id) };
      const from = [], to = [];
      if (mvList && L !== mvList) { from.push(L ? L.n : '—'); to.push(mvList.n); }
      if (who && !was.m.includes(who)) { from.push(was.m.length ? was.m.map(p => GW.people[p].n).join(', ') : 'no one'); to.push(GW.people[who].n); }
      if (lab && !was.l.includes(lab.id)) { to.push(`+${lab.n}`); }
      if (rmLab && was.l.includes(rmLab.id)) { to.push(`−${rmLab.n}`); }
      const nd = was.due && (n || dueDay) ? dueTo(was.due) : (!was.due && dueDay ? dueTo(D().TODAY) : null);
      if (nd && nd !== was.due) { from.push(was.due ? D().short(was.due) : 'no date'); to.push(D().short(nd)); }
      if (!to.length) return null;
      return { id, from: from.join(' · ') || '—', to: to.join(' · '),
        apply: () => { if (mvList && L !== mvList) { L.cards.splice(L.cards.indexOf(id), 1); mvList.cards.push(id); } if (who && !was.m.includes(who)) c.m = was.m.concat(who); if (lab && !was.l.includes(lab.id)) c.l = (c.l || []).concat(lab.id); if (rmLab) c.l = (c.l || []).filter(x => x !== rmLab.id); if (nd && nd !== was.due) D().setDates(id, nd, was.start && was.due ? D().add(was.start, Math.round((new Date(nd) - new Date(was.due)) / 864e5)) : null); },
        undo: () => { const cur = listOf(id); if (cur && was.list && cur !== was.list) { cur.cards.splice(cur.cards.indexOf(id), 1); was.list.cards.splice(Math.min(was.ix, was.list.cards.length), 0, id); } c.l = was.l; c.m = was.m; if (was.due) D().setDates(id, was.due, was.start); } }; }).filter(Boolean);
    return { what: `cards ${what.join(', ') || 'on this view'}`, rows, skipped: ids.length - rows.length };
  };
})();
