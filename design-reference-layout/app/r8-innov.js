/* gtmworks · round 8 · D. Lead understands more, and says what it can do when it doesn't.
   20: one sentence also archives cards, labels a person's cards and adds a checklist ("archive every card in Triage",
   "add the label Excel to Mona's cards", "add a QA checklist to every reel"), with the same preview, Apply and Undo.
   21: Create a board with AI takes its lists from the description's own nouns and stages. */
(function () {
  const GW = window.GW;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const listOf = id => GW.lists.find(l => l.cards.includes(id));
  const findList = s => GW.lists.slice().sort((a, b) => b.n.length - a.n.length).find(l => new RegExp(`\\b${l.n.replace(/[^\w ]/g, '.?')}\\b`, 'i').test(s));
  const findPerson = s => Object.keys(GW.people).find(p => new RegExp(`\\b${GW.people[p].n}\\b`, 'i').test(s));
  const findLabel = s => GW.labels.find(L => L.n && new RegExp(`\\b${L.n.replace(/[^\w]/g, '.?')}s?\\b`, 'i').test(s));
  const CAN = 'Lead can move cards to a list, give them to someone, add or remove a label, add a checklist, archive them, or move their dates.';
  const EX = ['archive every card in Triage', 'add the label Excel to Mona’s cards', 'add a QA checklist to every reel', 'move all reels one week later'];

  /* the cards a sentence is about, read from what is left once the action words are taken out */
  const whichCards = rest => {
    let ids = GW.viewIds.shown(); const what = [];
    const fl = findLabel(rest); if (fl) { ids = ids.filter(id => (GW.cards[id].l || []).includes(fl.id)); what.push(`labelled ${fl.n}`); }
    const fli = findList(rest); if (fli) { ids = ids.filter(id => fli.cards.includes(id)); what.push(`in ${fli.n}`); }
    const fp = findPerson(rest); if (fp) { ids = ids.filter(id => (GW.cards[id].m || []).includes(fp)); what.push(`${GW.people[fp].n}’s`); }
    if (/overdue|late\b/i.test(rest)) { ids = ids.filter(id => GW.cards[id].due && GW.cards[id].due.s === 'over'); what.push('overdue'); }
    return { ids, what, all: /\b(all|every|everything)\b/i.test(rest) };
  };
  /* a checklist Lead writes for a name it knows */
  const ITEMS = { qa: ['Numbers and spelling checked', 'Links open', 'Brand voice and tone', 'Approved by the owner'], launch: ['Brief signed off', 'Assets ready', 'Scheduled', 'Announced'], review: ['First read', 'Fixes made', 'Final read'] };
  const itemsFor = n => ITEMS[n.toLowerCase()] || ITEMS[Object.keys(ITEMS).find(k => n.toLowerCase().includes(k))] || ['Draft', 'Check', 'Done'];

  const base = GW.r7Understand;
  GW.r7Understand = (q, view, old) => {
    const s = q.trim();
    const arch = /\barchive\b/i.test(s);
    const cl = /\badd\s+(?:a|an|the)?\s*["“]?([\w& -]*?)["”]?\s*checklist\b/i.exec(s);
    /* "put the label Excel on …" reads like "add the label Excel to …" */
    const putL = /\bput\s+(?:the\s+)?label\s+["“]?(\w[\w& ]*?)["”]?\s+on\b/i.exec(s);
    if (!arch && !cl && !putL) {
      const r = base(q, view, old);
      if (r && r.err && (/Say how far/.test(r.err) || (/^Say which cards/.test(r.err) && !/\b(move|put|give|assign|label|tag|due|later|earlier|forward|back)\b/i.test(s)))) {
        const hit = whichCards(s); const found = hit.what.length ? `I found the cards ${hit.what.join(', ')}, but not what to do with them. ` : '';
        return { err: `${found}${CAN} Try “${EX[0]}” or “${EX[1]}”.` };
      }
      return r;
    }
    if (putL) return GW.r7Understand(s.replace(putL[0], `add the label ${putL[1]} to`), view, old);
    let rest = s; if (arch) rest = rest.replace(/\barchive\b/i, ' '); if (cl) rest = rest.replace(cl[0], ' ');
    rest = rest.replace(/\b(?:to|on|in)\s+(?=(?:all|every)\b)/i, ' ');
    const hit = whichCards(rest);
    if (!hit.what.length && !hit.all) return { err: 'Say which cards: a label (“reels”), a list (“Triage”), a person (“Mona’s”), “overdue” or “every card”.' };
    const clName = cl ? (cl[1].trim() ? cl[1].trim().replace(/\b\w/g, c => c.toUpperCase()) : 'Checklist') : '';
    const rows = hit.ids.map(id => { const c = GW.cards[id], L = listOf(id), d = GW.card && GW.card.d(id);
      if (arch) { if (!L) return null; const ix = L.cards.indexOf(id);
        return { id, from: L.n, to: 'Archived', apply: () => { const at = L.cards.indexOf(id); if (at >= 0) L.cards.splice(at, 1); c.archived = true; GW.archive.cards.unshift({ id, t: c.t, list: L.id }); },
          undo: () => { c.archived = false; if (!L.cards.includes(id)) L.cards.splice(Math.min(ix, L.cards.length), 0, id); GW.archive.cards = GW.archive.cards.filter(x => x.id !== id); } }; }
      if (cl && d) { if (d.checklists.some(x => x.n === clName)) return null; let made = null;
        return { id, from: `${d.checklists.length} checklist${d.checklists.length === 1 ? '' : 's'}`, to: `+${clName} (${itemsFor(clName).length} items)`, apply: () => { made = { id: 'cl' + Date.now().toString(36) + id, n: clName, items: itemsFor(clName).map(t => ({ t, d: false })) }; d.checklists.push(made); },
          undo: () => { const i = d.checklists.indexOf(made); if (i >= 0) d.checklists.splice(i, 1); } }; }
      return null; }).filter(Boolean);
    return { what: `cards ${hit.what.join(', ') || 'on this view'}`, rows, skipped: hit.ids.length - rows.length };
  };

  /* an empty sentence gets an answer, not silence */
  const basePv = GW.acts.lvPreview;
  GW.acts.lvPreview = (app, ...r) => { const box = (app.modal && app.modal.wrap.querySelector('[data-lv-q]')) || app.root.querySelector('[data-lv-q]');
    if (box && !box.value.trim()) { box.setAttribute('aria-invalid', 'true'); box.focus(); app.toast(`Write what Lead should change, like “${EX[0]}”.`); return; } return basePv(app, ...r); };

  /* ── 21. Create a board with AI: lists from the description's own stages and nouns ── */
  const STAGES = [
    [/\b(sale|offer|discount|ramadan|eid|black friday)\b/i, ['Products', 'Offers', 'Ads', 'Orders']],
    [/\b(shop|store|bakery|restaurant|caf[eé])\b/i, ['Products', 'Offers', 'Posts', 'Orders']],
    [/\b(rebrand|brand|logo)\b/i, ['Research', 'Concepts', 'Feedback', 'Final files']],
    [/\b(fundrais|donat|charity)\w*/i, ['Donors', 'Asks', 'Pledged', 'Received']],
    [/\b(app|feature|website|site)\b/i, ['Ideas', 'Design', 'Build', 'Test', 'Live']]
  ];
  const baseAi = GW.aiBoard;
  GW.aiBoard = text => {
    const t = (text || '').trim(), r = baseAi(t);
    /* "… from X to Y to Z" or "stages: A, B, C" name the lists outright */
    const named = /\b(?:stages?|steps?|lists?|columns?)\s*[:\-]\s*([^.]+)/i.exec(t) || /\bfrom\s+(\w[\w ]*?)\s+(?:to|through|→)\s+(\w[\w ]*?(?:\s+(?:to|→)\s+\w[\w ]*?)*)\s*(?:[.,]|$)/i.exec(t);
    if (named) { const parts = (named[2] ? [named[1]].concat(named[2].split(/\s+(?:to|→)\s+/)) : named[1].split(/,\s*|\s+and\s+|\s*→\s*/)).map(x => cap(x.trim())).filter(x => x && x.length < 30);
      if (parts.length >= 2) { r.lists = parts.slice(0, 7).map((n, i) => [n, i === 0 ? (r.lists[0] ? r.lists[0][1] : []) : []]); r.title = cap(r.title.split(/\s+(?:from|stages?|steps?)\b/i)[0].trim()) || r.title; return r; } }
    if (r.lists.map(x => x[0]).join() !== 'Ideas,To do,Doing,Review,Done') return r; /* only the generic five are replaced */
    const st = STAGES.find(([re]) => re.test(t)); if (!st) return r;
    const lists = st[1].slice();
    /* the description's own nouns become the first cards, not a stray word like "the bakery" */
    const who = /\bfor\s+(?:the|my|our)?\s*(\w[\w ]*?)(?:[.,]|$)/i.exec(t), subject = who ? who[1].trim() : '';
    const firsts = { Products: [`List the ${subject ? subject + ' ' : ''}products for the sale`.replace(/\s+/g, ' '), 'Pick the hero product'], Research: ['Collect what customers say', 'Three competitor examples'], Donors: ['Last year’s donors', 'Ten new names'], Ideas: ['Problem to solve', 'First sketch'] };
    r.lists = lists.map((n, i) => [n, i === 0 ? (firsts[n] || ['First card']) : i === 1 && n === 'Offers' ? ['The main offer and its end date'] : []]);
    const occasion = (/\b(ramadan|eid|black friday|summer|winter|spring|new year)\b/i.exec(t) || [])[1];
    if (/ board$/.test(r.title) && occasion) r.title = `${cap(occasion)} sale${subject ? ` · ${cap(subject)}` : ''}`;
    return r;
  };
})();
