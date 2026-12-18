/* gtmworks · round 9 · D. Lead reads more of a sentence, and never guesses "every card".
   13: time words are card filters ("due this week", "this month", "today", "overdue"); a time word it can't read is
   named back. 14: a sentence with two actions keeps each one's destination ("move Karim's reels to Review and add a QA
   checklist"). 15: unassign ("remove Mona from …") and rename ("rename Triage to Inbox"). 16: Create a board with AI
   weighs the head noun over a "for …" qualifier, and has stages for channels and seasons. */
(function () {
  const GW = window.GW, D = () => GW.viewDates;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const findList = s => GW.lists.slice().sort((a, b) => b.n.length - a.n.length).find(l => new RegExp(`\\b${l.n.replace(/[^\w ]/g, '.?')}\\b`, 'i').test(s));
  const findPerson = s => Object.keys(GW.people).find(p => new RegExp(`\\b${GW.people[p].n}\\b`, 'i').test(s));
  const findLabel = s => GW.labels.find(L => L.n && new RegExp(`\\b${L.n.replace(/[^\w]/g, '.?')}s?\\b`, 'i').test(s));
  const listOf = id => GW.lists.find(l => l.cards.includes(id));
  const VERB = /\b(move|put|give|assign|add|archive|remove|unassign|rename|label|tag|shift|push)\b/i;

  /* ── 13. time words ── */
  const TIME = [
    [/\bdue\s+this\s+week\b|\bthis\s+week\b/i, 'due this week', d => { const t = new Date(D().TODAY + 'T12:00'), mon = new Date(t); mon.setDate(t.getDate() - ((t.getDay() + 6) % 7)); const sun = new Date(mon); sun.setDate(mon.getDate() + 6); const iso = x => x.toISOString().slice(0, 10); return d >= iso(mon) && d <= iso(sun); }],
    [/\bdue\s+this\s+month\b|\bthis\s+month\b/i, 'due this month', d => d.slice(0, 7) === D().TODAY.slice(0, 7)],
    [/\bdue\s+today\b|\btoday\b/i, 'due today', d => d === D().TODAY],
    [/\boverdue\b|\blate\b/i, 'overdue', (d, id) => GW.cards[id].due && GW.cards[id].due.s === 'over']
  ];
  const UNREAD = /\bdue\s+(?!this\s+(?:week|month)\b|today\b)(next\s+\w+|soon|later|in\s+\w+(?:\s+\w+)?|on\s+\w+|by\s+\w+|before\s+\w+|after\s+\w+)/i;

  /* where a clause's card choice is: after the verb for move/give/archive, after "to/from/on" for add/remove */
  const selOf = c => { const v = (VERB.exec(c) || [])[1] || '';
    if (/^(move|put|give|assign|shift|push)$/i.test(v)) return c.replace(/^.*?\b(?:move|put|give|assign|shift|push)\b\s*/i, '').replace(/\s+(?:to|into)\s+.*$/i, '').trim();
    if (/^archive$/i.test(v)) return c.replace(/^.*?\barchive\b\s*/i, '').trim();
    const m = /\b(?:to|from|on)\s+(.+)$/i.exec(c); return m ? m[1].trim() : ''; };
  const hasSel = s => !!(findLabel(s) || findList(s) || findPerson(s) || /\b(all|every|each|overdue|late)\b/i.test(s) || TIME.some(t => t[0].test(s)));

  const base = GW.r7Understand;
  const DATEWORDS = /\b(day|week)s?\s+(later|earlier|forward|back)\b|\bdue\s+(?:on\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|dec|jan)/i;
  const said = (q, r) => { if (r && r.skipped && !r.why && DATEWORDS.test(q)) r.why = 'have no date, so they stay'; return r; };
  GW.r7Understand = (q, view, old) => said(q, understand(q, view, old));
  const understand = (q, view, old) => {
    let s = q.trim();
    /* a time word Lead can't read is named back, and nothing is applied */
    const un = UNREAD.exec(s); if (un) return { err: `Lead can't read “${un[1]}” as a date yet. Say “due today”, “due this week”, “due this month” or “overdue”.` };

    /* 15. rename a list */
    const rn = /^\s*rename\s+(?:the\s+)?(?:list\s+)?["“]?(.+?)["”]?\s+(?:to|as)\s+["“]?(.+?)["”]?\s*$/i.exec(s);
    if (rn) { const L = findList(rn[1]); if (!L) return { err: `There's no list called “${rn[1]}” on this board.` }; const was = L.n, to = cap(rn[2].trim()).slice(0, 60);
      return { what: `lists named ${was}`, rows: [{ id: L.cards[0] || 'list:' + L.id, label: `The list “${was}”`, from: was, to, apply: () => { L.n = to; }, undo: () => { L.n = was; } }], skipped: 0 }; }
    /* 15. unassign: "remove Mona from every card in Review", "unassign Karim from the reels" */
    const ua = /^\s*(?:remove|unassign|take)\s+(\w+)\s+(?:from|off)\s+(.+)$/i.exec(s);
    if (ua && findPerson(ua[1]) && !/\blabel\b/i.test(ua[1])) { const p = findPerson(ua[1]), all = pick(ua[2]);
      if (!all.what.length && !/\b(all|every|each)\b/i.test(ua[2])) return { err: 'Say which cards: a label (“reels”), a list (“Review”), “overdue” or “every card”.' };
      const rows = all.ids.filter(id => (GW.cards[id].m || []).includes(p)).map(id => { const c = GW.cards[id], was = (c.m || []).slice();
        return { id, from: was.map(x => GW.people[x].n).join(', '), to: was.filter(x => x !== p).map(x => GW.people[x].n).join(', ') || 'no one', apply: () => { c.m = was.filter(x => x !== p); }, undo: () => { c.m = was; } }; });
      return { what: `cards ${all.what.join(', ') || 'on this view'} with ${GW.people[p].n} on them`, rows, skipped: all.ids.length - rows.length }; }

    /* 13. time filter: take the words out, read the rest, keep only the cards in that time */
    const tm = TIME.find(t => t[0].test(s));
    if (tm && tm[1] !== 'overdue') { const rest = s.replace(tm[0], ' ').replace(/\s+/g, ' ').trim(); const r = GW.r7Understand(rest, view, old); if (r.err) return r;
      const ok = id => { const d = D().dueOf(id); return !!d && tm[2](d, id); };
      const rows = r.rows.filter(x => !GW.cards[x.id] || ok(x.id)); return Object.assign({}, r, { rows, what: r.what.replace(/^cards( on this view)?/, `cards ${tm[1]}`).replace(/cards due this (week|month)$|cards due today$/, m => m), skipped: 0 }); }

    /* 14. two actions in one sentence: each clause keeps its own destination; a clause without its own cards uses the first clause's */
    const parts = s.split(/\s+(?:and|then)\s+(?=(?:then\s+)?(?:move|put|give|assign|add|archive|remove|unassign|label|tag)\b)/i);
    if (parts.length > 1) { const sel = selOf(parts[0]); const merged = new Map(); let what = '';
      for (const [k, c] of parts.entries()) { const clause = k === 0 || hasSel(selOf(c)) || !sel ? c : `${c.replace(/\s+$/, '')} ${/^(move|put|give|assign)/i.test(c) ? '' : 'to '}${sel}`.replace(/^((?:move|put|give|assign)\b)/i, `$1 ${sel}`);
        const r = base(clause, view, old); if (r.err) return { err: `In “${c}”: ${r.err}` }; if (!what) what = r.what;
        r.rows.forEach(x => { const m = merged.get(x.id); if (!m) merged.set(x.id, Object.assign({}, x)); else { const a = m.apply, u = m.undo; merged.set(x.id, Object.assign(m, { from: m.from, to: `${m.to} · ${x.to}`, apply: () => { a(); x.apply(); }, undo: () => { x.undo(); u(); } })); } }); }
      return { what: what || 'cards on this view', rows: [...merged.values()], skipped: 0 }; }
    return base(q, view, old);
  };
  /* the cards a phrase names, for unassign */
  const pick = phrase => { let ids = GW.viewIds.shown(); const what = [];
    const fl = findLabel(phrase); if (fl) { ids = ids.filter(id => (GW.cards[id].l || []).includes(fl.id)); what.push(`labelled ${fl.n}`); }
    const li = findList(phrase); if (li) { ids = ids.filter(id => li.cards.includes(id)); what.push(`in ${li.n}`); }
    if (/overdue|late\b/i.test(phrase)) { ids = ids.filter(id => GW.cards[id].due && GW.cards[id].due.s === 'over'); what.push('overdue'); }
    return { ids, what }; };

  /* ── 16. Create a board with AI: the head noun wins over "for …"; channels and seasons have their own stages ── */
  const HEAD = [
    [/\bcampaign\b/i, ['Ideas', 'Brief', 'Production', 'Review', 'Live', 'Results'], ['Campaign brief', 'Audience and offer', 'Ad set']],
    [/\b(youtube|channel|podcast feed|vlog)\b/i, ['Ideas', 'Script', 'Shoot', 'Edit', 'Published'], ['Ten video ideas', 'Channel trailer script']],
    [/\b(tax\s+season|tax|vat|year-end|year end|fiscal)\b/i, ['Deadlines', 'Guides', 'Reminders', 'Q&A'], ['Key filing dates', 'Checklist for clients']],
  ];
  const baseAi = GW.aiBoard;
  GW.aiBoard = text => { const t = (text || '').trim(); const head = t.split(/\s+for\s+/i)[0];
    const h = HEAD.find(([re, l]) => l && re.test(head));
    if (!h) return baseAi(t);
    const r = baseAi(head);
    const qual = (/\bfor\s+(?:(?:our|my|the|a|an)\s+)?(.+?)\s*$/i.exec(t) || [])[1];
    r.lists = h[1].map((n, i) => [n, i === 0 ? h[2].concat(qual ? [`For ${qual}`] : []).slice(0, 4) : []]);
    r.title = cap(head.replace(/^(a|an|the|our|my)\s+/i, '').trim()).slice(0, 48) + (qual ? ` · ${cap(qual).slice(0, 30)}` : '');
    return r; };
})();
