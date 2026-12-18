/* gtmworks · round 10 · D. Lead reads what it is told, or says what it can't.
   13: any date word Lead doesn't read is named back before a card is chosen. 14: "except X" takes X's cards out, or is
   named back. 15: a card named in the sentence wins over a label. 16: two actions keep both; a rename's new name ends at
   "and". 17: "assign" means "give", and the four core verbs are read in Egyptian Arabic. 18: the AI board's head noun
   wins over "course", and a "for X" qualifier goes into the title and the brief, never into a card. */
(function () {
  const GW = window.GW, A = GW.acts, esc = GW.esc;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const people = () => Object.keys(GW.people);
  const findPerson = s => people().find(p => new RegExp(`\\b${GW.people[p].n}(?:['’]s)?\\b`, 'i').test(s));
  const findLabel = s => GW.labels.find(L => L.n && new RegExp(`\\b${L.n.replace(/[^\w]/g, '.?')}s?\\b`, 'i').test(s));
  const findList = s => GW.lists.slice().sort((a, b) => b.n.length - a.n.length).find(l => new RegExp(`\\b${l.n.replace(/[^\w ]/g, '.?')}\\b`, 'i').test(s));
  const shown = () => (GW.viewIds && GW.viewIds.shown ? GW.viewIds.shown() : Object.keys(GW.cards));

  /* ── 17. Egyptian Arabic: move, give, archive, label. The sentence is read in English after these few words ── */
  const AR_NAMES = { 'كريم': 'Karim', 'منى': 'Mona', 'منا': 'Mona', 'عمر': 'Omar', 'نور': 'Nour' };
  const arabic = s => /[؀-ۿ]/.test(s);
  const fromArabic = s => {
    let t = ' ' + s.replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى(?=\s|$)/g, 'ى') + ' ';
    Object.entries(AR_NAMES).forEach(([ar, en]) => { t = t.replace(new RegExp(`(\\s)(?:ل|لـ)?${ar}(?=\\s)`, 'g'), (m, sp) => `${sp}${m.trim().startsWith('ل') && !m.trim().startsWith(ar) ? 'to ' : ''}${en}`); });
    t = t.replace(/\s(?:حط|ضيف|زود)\s+(?:لابل|ليبل|علامه|علامة)\s+(\S+)\s+(?:على|علي|لـ|ل)\s+/g, ' add the label $1 to ')
      .replace(/\s(?:شيل|امسح)\s+(?:لابل|ليبل|علامه|علامة)\s+(\S+)\s+(?:من)\s+/g, ' remove the label $1 from ')
      .replace(/\s(?:ارشف|ارشيف)(ها|هم|ه)?(?=\s)/g, (m, it) => ` archive${it ? ' it' : ''}`).replace(/\s(?:انقل|نقل|حرك|ودي)(ها|هم|ه)?(?=\s)/g, (m, it) => ` move${it ? ' it' : ''}`).replace(/\s(?:ادي|اعطي|سلم)(ها|هم|ه)?(?=\s)/g, (m, it) => ` give${it ? ' it' : ''}`)
      .replace(/\s(?:كل)\s+(?:الكروت|الكارتات|الكارت)(?=\s)/g, ' every card').replace(/\s(?:الكروت|الكارتات)\s+(?:المتاخره|المتاخرة|المتأخرة|المتأخره)(?=\s)/g, ' overdue cards')
      .replace(/\s(?:المتاخره|المتاخرة|المتأخرة|المتأخره|المتاخر|المتأخر)(?=\s)/g, ' overdue').replace(/\s(?:كروت|كارتات)\s+([A-Z]\w+)(?=\s)/g, " $1's cards")
      .replace(/\s(?:الريلز|ريلز)(?=\s)/g, ' reels').replace(/\s(?:لـ|ل|الى|إلى|علي|على)\s+(?=[A-Za-z])/g, ' to ').replace(/\s(?:لـ|ل)(?=[A-Z])/g, ' to ').replace(/\s(?:و)(?=\s)/g, ' and ');
    return t.replace(/\s+/g, ' ').trim(); };

  /* ── 13. date words Lead doesn't read. A shift ("one week later", "to next week") is read elsewhere and passes ── */
  const DAYS = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday';
  const MONTHS = 'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec';
  const UNREAD = [
    new RegExp(`\\b(tomorrow|yesterday|tonight|this\\s+weekend|next\\s+weekend|the\\s+weekend|weekend)\\b`, 'i'),
    new RegExp(`\\b((?:next|last|this coming)\\s+(?:${DAYS})|(?:on|by|before|after|due|until)\\s+(?:${DAYS})|(?:${DAYS}))\\b`, 'i'),
    new RegExp(`\\b((?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})\\b|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?)`, 'i'),
    /\b((?:next|last|this coming)\s+(?:month|year|quarter)|end\s+of\s+(?:the\s+)?(?:month|year|quarter|week)|(?:in|within)\s+\d+\s+(?:days?|weeks?|months?))\b/i,
    /\bdue\s+((?:next|last)\s+week)\b/i
  ];
  const READ_ALSO = /(\d+|a|an|one|two|three|four|five|six|seven|ten)\s+(day|week)s?\s+(later|earlier|forward|back|sooner)|\bto\s+(next|previous|last)\s+week\b/i;
  const unreadDate = s => { if (READ_ALSO.test(s)) return null; for (const re of UNREAD) { const m = re.exec(s); if (m) return m[1] || m[0]; } return null; };
  const DATE_HELP = 'Say “due today”, “due this week”, “due this month” or “overdue”.';

  /* ── 15. a card named in the sentence: every word that isn't a label, list, person or filler is in its title ── */
  const FILL = new Set('the a an this that card cards one ones it them every all each of on in to for with and my our their his her'.split(' '));
  const stem = w => w.toLowerCase().replace(/[’']s$/, '').replace(/s$/, '');
  const namedCard = phrase => { const words = phrase.split(/[^\p{L}\p{N}’']+/u).filter(Boolean); if (!words.length) return { none: true };
    const plain = words.filter(w => !FILL.has(w.toLowerCase()) && !findPerson(w) && !findLabel(w) && !findList(w));
    if (!plain.length || plain.every(w => /^(overdue|late|due|today|week|month|everything|reels?|posts?|emails?)$/i.test(w))) return { none: true };
    const want = words.filter(w => !FILL.has(w.toLowerCase())).map(stem);
    const hits = shown().filter(id => { const tw = (GW.cards[id].t || '').split(/[^\p{L}\p{N}]+/u).map(stem); return want.every(w => tw.includes(w)); });
    return { phrase: words.filter(w => !FILL.has(w.toLowerCase())).join(' '), hits }; };
  const verbSel = s => { const m = /^\s*(give|move|put|archive|assign)\s+(.+?)(?:\s+(?:to|into)\s+.+)?$/i.exec(s); return m ? m[2] : null; };

  /* ── 14. "except X": the cards X names ── */
  const exceptIds = phrase => { const ids = new Set(); const p = findPerson(phrase), L = findLabel(phrase), li = findList(phrase);
    const all = Object.keys(GW.cards); let what = null;
    if (p) { all.filter(id => (GW.cards[id].m || []).includes(p)).forEach(id => ids.add(id)); what = `${GW.people[p].n}’s`; }
    else if (L) { all.filter(id => (GW.cards[id].l || []).includes(L.id)).forEach(id => ids.add(id)); what = `the ones labelled ${L.n}`; }
    else if (li) { li.cards.forEach(id => ids.add(id)); what = `the ones in ${li.n}`; }
    else if (/\b(overdue|late)\b/i.test(phrase)) { all.filter(id => GW.cards[id].due && GW.cards[id].due.s === 'over').forEach(id => ids.add(id)); what = 'the overdue ones'; }
    else { const n = namedCard(phrase); if (n.hits && n.hits.length) { n.hits.forEach(id => ids.add(id)); what = `“${n.hits.map(id => GW.cards[id].t).join('”, “')}”`; } }
    return what ? { ids, what } : null; };

  /* two results become one preview: a card both touch shows both changes on one row, and Apply and Undo run both */
  const merge = (a, b) => { const rows = a.rows.map(x => Object.assign({}, x));
    b.rows.forEach(x => { const m = rows.find(y => y.id === x.id); if (!m) { rows.push(Object.assign({}, x)); return; } const ap = m.apply, un = m.undo;
      Object.assign(m, { to: `${m.to} · ${x.to}`, apply: () => { ap && ap(); x.apply && x.apply(); }, undo: () => { x.undo && x.undo(); un && un(); } }); });
    return { what: `${a.what} and ${b.what.replace(/^cards\b/, 'the cards')}`, rows, skipped: 0 }; };

  const base = GW.r7Understand;
  const read = (q, view, old) => {
    let s = q.trim();
    /* 17 */
    if (arabic(s)) { const t = fromArabic(s); if (arabic(t) || !/\b(move|give|archive|label)\b/i.test(t)) return { err: 'Lead reads four verbs in Arabic: «انقل» (move), «ادي» (give), «ارشف» (archive) and «حط لابل … على …» (label). Say which cards, as «كل الكروت» or «الكروت المتأخرة».' }; s = t; }
    s = s.replace(/^\s*assign\s+(\w+)\s+to\s+(.+)$/i, (m, who, rest) => (findPerson(who) ? `give ${rest} to ${who}` : m)).replace(/^\s*assign\b/i, 'give');
    /* 13: before any card is chosen */
    const ud = unreadDate(s); if (ud) return { err: `Lead can’t read “${ud}” as a date yet. ${DATE_HELP}` };
    /* 16: a rename ends at "and"; the rest is the next action */
    const rn = /^\s*(rename\s+.+?\s+(?:to|as)\s+.+?)\s+(?:and|then)\s+(?:then\s+)?(.+)$/i.exec(s);
    if (rn) { const a = read(rn[1], view, old); if (a.err) return a; const b = read(rn[2], view, old); if (b.err) return { err: `In “${rn[2]}”: ${b.err}` }; return merge(a, b); }
    /* 16: two actions where the second has its own verb but no cards of its own ("… and move it to Review") keep both */
    const two = /^(.+?)\s+(?:and|then)\s+(?:then\s+)?((?:move|put|give|assign|archive)\s+(?:it|them|those|these)\b.*)$/i.exec(s);
    if (two) { const a = read(two[1], view, old); if (a.err) return a; const sel = verbSel(two[1]) || 'every card'; const b = read(two[2].replace(/\b(it|them|those|these)\b/i, sel), view, old); if (b.err) return { err: `In “${two[2]}”: ${b.err}` };
      const m = merge(a, b); return Object.assign(m, { what: a.what, skipped: a.skipped || 0, why: a.skipped ? ((p => (p ? `already have ${GW.people[p].n}, so that part stays` : 'already read that way, so that part stays'))(/\bgive\b/i.test(two[1]) && findPerson((/\bto\s+(\w+)/i.exec(two[1]) || [])[1] || ''))) : undefined }); }
    /* 14: except */
    const ex = /\s+(?:except(?:\s+for)?|but\s+not|apart\s+from|other\s+than)\s+(.+?)\s*$/i.exec(s);
    if (ex) { const out = exceptIds(ex[1]); if (!out) return { err: `Lead can’t tell which cards “except ${ex[1]}” leaves out. Say a person (“Mona’s”), a label (“the reels”), a list (“Review”) or a card’s name.` };
      const r = read(s.slice(0, ex.index), view, old); if (r.err) return r; const rows = r.rows.filter(x => !out.ids.has(x.id)), left = r.rows.length - rows.length;
      return Object.assign({}, r, { rows, what: `${r.what}, except ${out.what}`, skipped: (r.skipped || 0) + left, why: left ? `are ${out.what.replace(/^the ones /, '')}, so they stay` : r.why }); }
    /* 15: a card named in the sentence wins over a label */
    const sel = verbSel(s);
    if (sel && !/\b(all|every|each|everything)\b/i.test(sel)) { const n = namedCard(sel);
      if (!n.none) { if (!n.hits.length) return { err: `There’s no card called “${n.phrase}” on this view. Say its name as it reads on the card, or a label, list or person.` };
        const whole = s.replace(sel, 'every card'), r = base(whole, view, old); if (r.err) return r; const want = new Set(n.hits);
        const rows = r.rows.filter(x => want.has(x.id)); return Object.assign({}, r, { rows, what: n.hits.length === 1 ? `cards called “${GW.cards[n.hits[0]].t}”` : `cards named like “${n.phrase}”`, skipped: n.hits.length - rows.length, why: n.hits.length > rows.length ? 'already read that way, so nothing changes' : undefined }); } }
    return base(s, view, old); };
  GW.r7Understand = (q, view, old) => read(q, view, old);

  /* ── 18. Create a board with AI ── */
  const HEADS = /\b(sale|sales|campaign|launch|channel|newsletter|podcast|webinar|giveaway|promo|promotion)\b/i;
  const baseAi = GW.aiBoard;
  GW.aiBoard = text => { const t = (text || '').trim(); const q = /^(.*?)\s+(for|about|aimed at|targeting)\s+((?:(?:our|my|the|a|an)\s+)?(.+?))\s*$/i.exec(t);
    const head = q ? q[1] : t, qual = q ? q[4] : null, raw = q ? `${q[2]} ${q[3]}` : null;
    let r = HEADS.test(head) || qual ? baseAi(head) : baseAi(t);
    if (/\bsales?\b/i.test(head) && /^(Outline|Recording)$/.test((r.lists[0] || [])[0] || '')) r = Object.assign({}, r, { lists: [['Offers', ['The main offer and its end date', 'Pick the hero product']], ['Ads', ['Three ad versions']], ['Emails', ['Teaser email', 'Last-day email']], ['Orders', []], ['Results', []]] });
    if (/\blaunch\b/i.test(head) && !/\bcourse\b/i.test(head) && /^(Outline)$/.test((r.lists[0] || [])[0] || '')) r = Object.assign({}, r, { lists: [['Plan', ['Launch date and offer']], ['Content', ['Launch email', 'Three teaser posts']], ['Ads', ['Launch ad set']], ['Live', []], ['Results', []]] });
    if (/\bpodcast\b/i.test(head)) r = Object.assign({}, r, { lists: [['Guest ideas', ['Shortlist five guests']], ['Booked', ['Write the episode outline']], ['Recording', ['Record the intro']], ['Editing', ['Cut the trailer']], ['Published', []]] });
    /* no card is the qualifier, or a word of it */
    const junk = qual ? new Set([qual, `For ${qual}`, cap(qual), `For ${cap(qual)}`].map(x => x.toLowerCase())) : new Set();
    const lists = r.lists.map(([n, cs]) => [n, (cs || []).filter(c => !junk.has(String(c).toLowerCase()) && !(qual && String(c).toLowerCase() === qual.toLowerCase()))]);
    const title = qual ? `${cap(head.replace(/^(a|an|the|our|my)\s+/i, '').trim()).slice(0, 48)} · ${cap(qual).slice(0, 30)}` : r.title;
    return Object.assign({}, r, { lists, title, brief: raw ? `${cap(raw)}.` : r.brief || '' }); };
  /* the brief shows in the proposal and becomes the new board's description */
  const baseGen = A.hmAiGen;
  if (baseGen) A.hmAiGen = (app, ...a) => { const out = baseGen(app, ...a); const show = () => { const H = app.mem.hm && app.mem.hm.ai, m = app.modal && app.modal.wrap.querySelector('.hm-create > p.ink2'); if (H && H.brief && m && !app.modal.wrap.querySelector('.r10-brief')) m.insertAdjacentHTML('afterend', `<p class="t-12 ink2 r10-brief">Brief: ${esc(H.brief)}</p>`); }; setTimeout(show, 950); return out; };
  const baseCreate = A.hmAiCreate;
  if (baseCreate) A.hmAiCreate = (app, ...a) => { const H = app.mem.hm && app.mem.hm.ai, brief = H && H.brief; const out = baseCreate(app, ...a); if (brief && GW.boardInfo && GW.boardInfo.name === H.title) GW.boardInfo.desc = brief; return out; };
})();
