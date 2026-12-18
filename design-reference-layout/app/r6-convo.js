/* gtmworks · round 6 · E16–17. The private conversation page (FEATURES 2a) and the new-chat page (FEATURES 2b).
   A PAGE (round-5 rule): #/conversations/<id> and #/chat/<agent>. A private conversation belongs to the person who
   started it: its head ⋯ (Rename, Copy session ID…), the prompt rail ("Your prompts"), permission cards
   (Allow once / Always allow / Deny), Rerun from this prompt, Retry, Undo, Queue and Steer live here.
   Messages everywhere get real Copy, Read aloud, React and More. */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon, U = GW.u;
  const CV = id => (GW.allConvos || []).find(c => c.id === id);
  const ST = app => (app.mem.cp = app.mem.cp || {});
  const agentN = id => (GW.agent(id) || { n: 'the Agent' }).n;

  /* ── a conversation's turns, seeded once from its list row ── */
  const SEED = {
    c1: [['me', 'Plan our Q1 content: one theme a month, built around the courses we sell.'], ['ag', 'Three themes: January, closing the year; February, VAT returns; March, cash flow. Each gets 4 posts, 2 reels and 1 email.'], ['me', 'Good. Keep every reel under 45 seconds.'], ['ag', 'Done: 12 cards are drafted for Triage, reels under 45 seconds. The themes by month are ready for your OK.']],
    c2: [['me', 'Split January’s ad budget between Meta and Google.'], ['ag', 'I suggest EGP 18,000 on Meta and EGP 6,000 on Google, because Meta brought 58 of the last 114 leads.'], ['perm', 'Change the Meta ads budget for January to EGP 18,000', 'meta.budget.set campaign=jan-2027 amount=18000']],
    c3: [['me', 'Rewrite the course landing page: shorter, with one price block.'], ['ag', 'Starting with the hero and the price block. The old page is kept as a checkpoint.'], ['perm', 'Write landing/index.html', 'edit landing/index.html (14 lines changed)']]
  };
  const seed = c => (SEED[c.id] || [['me', `About “${c.t}”: what do you suggest?`], ['ag', c.line.replace(/^[^:]+:\s*/, '') || 'Here is where it stands.']])
    .map((r, i) => r[0] === 'perm' ? { kind: 'perm', text: r[1], cmd: r[2], state: 'ask', key: `p${i}` } : { who: r[0] === 'me' ? c.by || 'omar' : c.a, text: r[1], time: i < 2 ? c.time : 'now', key: `${c.id}-${i}` });
  const turns = (app, id) => { const s = ST(app); s[id] = s[id] || { msgs: seed(CV(id)), queue: [], working: false }; return s[id]; };

  /* ── reactions, shared with the Team chat (screens.js asks GW.reactsOf) ── */
  const RX = app => (app.mem.rx = app.mem.rx || {});
  GW.reactsOf = key => { const r = GW.app && RX(GW.app)[key]; return r && r.length ? `<div class="r6-rx" role="group" aria-label="Reactions">${r.map(n => `<button class="chip m-press" data-act="rxToggle" data-arg="${esc(key)}|${esc(n)}" aria-pressed="true">${esc(n)} 1</button>`).join('')}</div>` : ''; };

  const userMsg = (m, i, c) => `<article class="msg r6-mine" data-mkey="${m.key}" id="pr-${m.key}"><span>${GW.face(m.who, 28)}</span><div>
      <div class="msg-head"><span class="name">${esc(GW.people[m.who] ? GW.people[m.who].n : m.who)}</span><span class="meta">${esc(m.time)}</span></div>
      ${GW.app && GW.app.mem.cpEdit === m.key ? `<div class="r7-edit"><label class="sr-only" for="cp-ed">Edit your message</label><textarea class="textarea" id="cp-ed" rows="2" data-cp-ed dir="auto">${esc(m.text)}</textarea><div class="od-row"><button class="btn btn-sm btn-solid m-press" data-act="cpEditSave" data-arg="${i}">Save and rerun</button><button class="btn btn-sm m-press" data-act="cpEditCancel">Cancel</button></div></div>` : `<p class="msg-text" dir="auto">${esc(m.text)}</p>`}${GW.reactsOf(m.key)}
      <div class="msg-actions"><button class="btn btn-icon btn-sm m-press" data-act="msgCopy" aria-label="Copy">${icon('copy')}</button>${GW.ownConvo(c) ? `<button class="btn btn-sm m-press" data-act="cpEdit" data-arg="${m.key}">${icon('pen', 14)}Edit</button><button class="btn btn-sm m-press" data-act="cpRerun" data-arg="${i}">${icon('refresh', 14)}Rerun from this prompt</button>` : ''}</div></div></article>`;
  const permCard = (p, i, c) => { const a = agentN(c.a), mine = GW.ownConvo(c);
    return `<div class="r6-perm${p.state !== 'ask' ? ' is-done' : ''}" role="group" aria-label="${esc(a)} asks to act">${GW.orb(c.a, 24)}<div class="grow"><p class="semi">${esc(a)} wants to: ${esc(p.text)}</p><code class="r6-perm-cmd">${esc(p.cmd)}</code>
      ${p.state === 'ask' ? (mine ? `<div class="od-row"><button class="btn btn-sm btn-solid m-press" data-act="cpAllow" data-arg="${i}|once">Allow once</button><button class="btn btn-sm m-press" data-act="cpAllow" data-arg="${i}|session">For the rest of this conversation</button><button class="btn btn-sm m-press" data-act="cpAllow" data-arg="${i}|always">Always allow</button><button class="btn btn-sm m-press" data-act="cpAllow" data-arg="${i}|deny">Don’t allow</button></div>` : `<p class="muted t-12">${icon('lock', 12)} Waiting for the person who started this conversation.</p>`)
      : `<p class="muted t-12">${p.state === 'once' ? 'Allowed once by you' : p.state === 'session' ? 'Allowed for the rest of this conversation' : p.state === 'always' ? `Always allowed. Change it in ${esc(a)} › Tools.` : 'Denied by you'}</p>`}</div></div>`; };

  /* ═════ the page ═════ */
  S.convo = {
    title: 'Conversation', noPanel: true, mtitle: app => (CV(app.s.convo) || { t: 'Conversation' }).t,
    head(app) {
      const c = CV(app.s.convo); if (!c) return '<div class="ph-left"><h1 class="ph-title">Conversation</h1></div>';
      const t = turns(app, c.id);
      const pj = c.proj && (GW.projects || []).find(p => p.id === c.proj), pend = t.msgs.some(m => m.kind === 'perm' && m.state === 'ask');
      return `<div class="ph-left"><button class="btn btn-icon m-press" data-act="cpBack" aria-label="Back to All conversations" title="Back to All conversations">${icon('chevl')}</button>${pj ? `<button class="chip m-press r7-pj ph-hide-m" data-act="projAll" data-arg="${pj.id}" title="Folder: ${esc(pj.folder || '/home/rs-learning/' + pj.n.toLowerCase().replace(/\W+/g, '-'))}"><span class="r6-pmark" style="background:${pj.c}"></span>${esc(pj.n)}</button>` : ''}<button class="r7-titlepill m-press" data-act="cpDetails" aria-pressed="${!!app.mem.cpDetails}" aria-label="${esc(c.t)} · Details: ${esc(agentN(c.a))}">${GW.orb(c.a, 20, true)}<h1 class="ph-title od-truncate" dir="auto">${esc(c.t)}</h1></button><span class="muted t-12 ph-hide-m">Private · with ${esc(agentN(c.a))}</span>${t.working ? U.state('Running') : pend ? U.state('Waiting on you') : c.st !== 'Idle' ? U.state(c.st) : ''}</div>
        <div class="ph-right"><button class="btn btn-icon m-press" data-act="cpEar" aria-pressed="${!!GW.wakeOn}" aria-label="${GW.wakeOn ? 'Listening for “hey Lead”. Turn it off' : 'Listen for “hey Lead”'}" title="${GW.wakeOn ? 'Listening for “hey Lead”' : 'Wake word off'}">${icon('ear')}</button><button class="btn m-press r6-rail-btn" data-act="pop" data-arg="cpPrompts" aria-haspopup="menu">${icon('list', 14)}<span>Your prompts</span></button><button class="btn btn-icon m-press" data-act="pop" data-arg="cpHead" aria-haspopup="menu" aria-label="More for this conversation">${icon('dots')}</button></div>`;
    },
    body(app) {
      const c = CV(app.s.convo);
      if (!c) return `<div class="ag-page r5-page"><div class="ag-in r5-in">${U.empty('This conversation was deleted or moved.', '<button class="btn btn-sm m-press" data-act="cpBack">All conversations</button>')}</div></div>`;
      if (!GW.mayWork(c.a)) return `<div class="ag-page r5-page"><div class="ag-in r5-in">${U.empty('You don’t work with this agent. Ask a Manager for access.', '<button class="btn btn-sm m-press" data-act="cpBack">All conversations</button>')}</div></div>`;
      const t = turns(app, c.id), mine = GW.ownConvo(c), prompts = t.msgs.map((m, i) => [m, i]).filter(([m]) => m.who === c.by);
      const msgs = t.msgs.map((m, i) => m.kind && m.kind !== 'perm' && GW.cpCard ? GW.cpCard(app, m, i, c) : m.kind === 'perm' ? permCard(m, i, c) : m.who === c.by ? userMsg(m, i, c) : GW.msgHTML(Object.assign({}, m, { key: m.key }), i).replace('data-arg="msgMore"', 'data-arg="cpMore"')).join('');
      return `<div class="r6-convo"><div class="chat"><div class="chat-scroll" data-chat-scroll><div class="center-col">
          <p class="chat-note">${icon('lock')}Private: only ${mine ? 'you' : esc(GW.people[c.by] ? GW.people[c.by].n : 'its owner')} and ${esc(agentN(c.a))} write here.${c.by !== GW.me ? ' You are reading it.' : ''}</p>
          <div class="msgs" data-msgs>${msgs}</div>
          ${t.working ? `<div class="r5-working" role="status"><span class="dot dot-live"></span><span class="grow">${esc(agentN(c.a))} is working on your request.</span></div>` : ''}
        </div></div>
        ${mine ? `<div class="center-col composer-wrap${app.mem.cpFloat ? ' r7-float' : ''}">
          ${c.arch ? `<p class="r7-archline">${icon('archive', 14)}<span>Archived. Writing in it brings it back.</span></p>` : ''}${GW.cpShelf ? GW.cpShelf(app, c, t) : ''}
          ${t.queue.length ? `<div class="r6-queue" role="region" aria-label="Queued messages"><p class="field-label">Queued · ${t.queue.length}</p>${t.queue.map((q, i) => `<div class="ag-row"><span class="grow t-13" dir="auto">${esc(q)}</span><button class="btn btn-sm m-press" data-act="cpQSteer" data-arg="${i}">Steer with this</button><button class="btn btn-sm m-press" data-act="cpQNext" data-arg="${i}"${i ? '' : ' disabled'}>Send next</button><button class="btn btn-sm m-press" data-act="cpQEdit" data-arg="${i}">Edit</button><button class="btn btn-sm m-press" data-act="cpUnqueue" data-arg="${i}">Remove</button></div>`).join('')}</div>` : ''}
          <div class="composer"><label class="sr-only" for="cp-in">Write to ${esc(agentN(c.a))}</label><textarea id="cp-in" rows="1" placeholder="Write to ${esc(agentN(c.a))}…" data-cp-in></textarea>
            <div class="composer-row"><button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="plus" aria-haspopup="menu" aria-label="More: attach, add a link, connect apps, call someone, commands">${icon('plus')}</button><button class="btn btn-sm m-press" data-act="attachPick">${icon('clip')}<span class="ph-hide-m">Attach</span></button><button class="btn btn-sm m-press" data-act="pop" data-arg="commands" aria-haspopup="menu">${icon('hash')}<span class="ph-hide-m">Commands</span></button><button class="btn btn-icon btn-sm m-press" data-act="cpFloat" aria-pressed="${!!app.mem.cpFloat}" aria-label="${app.mem.cpFloat ? 'Dock the box' : 'Float the box'}" title="${app.mem.cpFloat ? 'Dock the box (Esc)' : 'Float the box'}">${icon(app.mem.cpFloat ? 'shrink' : 'expand', 14)}</button><span class="grow"></span>
              ${t.working ? `<button class="btn btn-sm m-press" data-act="cpQueue" title="Send it when this run ends">Queue</button><button class="btn btn-sm m-press" data-act="cpSteer" title="Steer ${esc(agentN(c.a))}… (Ctrl+Enter)">Steer</button><button class="btn btn-sm m-press" data-act="cpStop">${icon('stop', 14)}Stop ${esc(agentN(c.a))}</button>` : ''}
              <button class="btn btn-icon btn-sm m-press" data-act="mic" aria-pressed="false" aria-label="Dictate" title="Dictate (⌘⇧Space)">${icon('mic')}</button><button class="btn btn-icon btn-sm m-press" data-act="cpLive" aria-label="Talk with ${esc(agentN(c.a))}" title="Talk with ${esc(agentN(c.a))}">${icon('speaker')}</button>
              <button class="btn btn-solid send m-press" data-act="cpSend" aria-label="Send">${icon('send', 16)}</button></div></div>
          <p class="composer-hint ph-hide-m">${(t.tokIn || 0) + (t.tokOut || 0) ? `${((t.tokIn + t.tokOut) / 1000).toFixed(1)}k tokens used (${(t.tokIn / 1000).toFixed(1)}k in, ${(t.tokOut / 1000).toFixed(1)}k out) · ` : ''}Enter sends · / commands · @ references · ? help</p></div>`
        : `<div class="center-col composer-wrap"><p class="refused">${icon('lock', 14)}<span>Only the person who started this conversation writes in it.</span></p></div>`}
      </div>
      <nav class="r6-rail" aria-label="Your prompts">${app.mem.cpDetails && GW.cpDetails ? GW.cpDetails(app, c, t) : ''}<p class="field-label">Your prompts · ${prompts.length}</p>${prompts.map(([m]) => `<button class="r6-rail-i m-press" data-act="cpJump" data-arg="${m.key}" dir="auto">${esc(m.text)}</button>`).join('') || '<p class="muted t-12">None yet.</p>'}</nav></div>`;
    },
    after(app) {
      const sc = app.root.querySelector('[data-chat-scroll]'); if (sc) sc.scrollTop = sc.scrollHeight;
      const t = app.root.querySelector('[data-cp-in]');
      if (t && !t._bound) { t._bound = true; t.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); A.cpSend(app); } }); t.addEventListener('input', () => { if (t.value === '/') app.openPop('commands', t.closest('.composer')); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 160) + 'px'; }); }
    }
  };

  GW.pops.cpPrompts = app => { const c = CV(app.s.convo), t = turns(app, c.id); return { label: 'Your prompts', align: 'end', html: `<div class="pop-body"><div class="menu-label">Your prompts</div>${t.msgs.filter(m => m.who === c.by).map(m => GW.mi({ n: m.text.length > 48 ? m.text.slice(0, 46) + '…' : m.text, i: 'chat', act: 'cpJump', arg: m.key })).join('')}</div>` }; };
  GW.pops.cpHead = app => { const c = CV(app.s.convo), mine = GW.ownConvo(c);
    return { label: 'More for this conversation', align: 'end', html: `<div class="pop-body">${mine ? GW.mi({ n: 'Rename this chat…', i: 'pen', act: 'cpRename' }) : ''}${GW.mi({ n: 'Copy session ID', i: 'copy', act: 'copyText', arg: `sess_${c.id}_${c.a}_7f3a` })}${GW.mi({ n: 'Copy link', i: 'link', act: 'copyText', arg: `https://gtmworks.app/c/rs-learning/conversations/${c.id}` })}${GW.mi({ n: 'Export the conversation', i: 'download', act: 'cvExport', arg: c.id })}${GW.mi({ n: `Open ${agentN(c.a)}’s page`, i: 'bot', act: 'agOpen', arg: c.a })}${mine ? `<div class="menu-sep"></div>${GW.mi({ n: c.arch ? 'Restore' : 'Archive', i: 'archive', act: 'cpArchive' })}${GW.mi({ n: 'Delete the conversation', i: 'trash', act: 'cpDelete', danger: true })}` : ''}</div>` }; };
  GW.pops.cpMore = (app, a) => { const m = a && a.closest('.msg'); app.mem.msgTarget = m ? { key: m.dataset.mkey, text: m.querySelector('.msg-text').textContent } : null; const c = CV(app.s.convo), mine = c && GW.ownConvo(c);
    return { label: 'More', html: `<div class="pop-body">${mine ? `${GW.mi({ n: 'Retry: ask again', i: 'refresh', act: 'cpRetry' })}${GW.mi({ n: 'Undo your last turn', i: 'back', act: 'cpUndo' })}<div class="menu-sep"></div>` : ''}${GW.mi({ n: 'Copy full response', i: 'copy', act: 'msgCopyT' })}${GW.mi({ n: 'Branch into a new conversation', i: 'merge', act: 'msgBranch' })}${GW.mi({ n: 'Make a Plan card from this', i: 'checksq', act: 'msgCard' })}</div>` }; };
  /* the Team chat's ⋯ on a message: real Copy, Branch and Make a card */
  GW.pops.msgMore = (app, a) => { const m = a && a.closest('.msg'); app.mem.msgTarget = m ? { key: m.dataset.mkey, text: m.querySelector('.msg-text').textContent } : null;
    return { label: 'More', html: `<div class="pop-body">${GW.mi({ n: 'Copy full response', i: 'copy', act: 'msgCopyT' })}${GW.mi({ n: 'Branch into a new conversation', i: 'merge', act: 'msgBranch' })}${GW.mi({ n: 'Make a Plan card from this', i: 'checksq', act: 'msgCard' })}</div>` }; };
  GW.pops.react = (app, a) => { const m = a && a.closest('.msg'); app.mem.msgTarget = m ? { key: m.dataset.mkey } : null;
    return { label: 'React', html: `<div class="pop-body" style="display:flex;gap:2px;flex-wrap:wrap">${['Good', 'Not right', 'Love it', 'Done', 'Looking', 'Idea'].map(n => `<button class="btn btn-sm m-press" role="menuitem" data-act="rxAdd" data-arg="${n}">${n}</button>`).join('')}</div>` }; };

  /* ═════ the new-chat page ═════ */
  const SUGGEST = {
    lead: ['Plan next week’s posts from the Content Calendar', 'What is late on the board, and why?', 'Summarise yesterday in five lines', 'Brief Copywriter on the January reels'],
    copy: ['Three subject lines for the launch email', 'Rewrite this post in a warmer voice', 'Turn the course outline into a landing page', 'Arabic version of the price block'],
    ads: ['Which ad brought the cheapest leads this week?', 'Draft a January budget split', 'Pause ads with CPA over EGP 90', 'Compare Meta and Google for the course'],
    seo: ['Ten keywords for VAT articles', 'Outline an article on cash flow', 'Which posts lost traffic this month?', 'Meta descriptions for the course pages']
  };
  S.newchat = {
    title: 'New chat', noPanel: true, mtitle: () => 'New chat',
    head: app => `<div class="ph-left"><button class="btn btn-icon m-press" data-act="nav" data-arg="chats" aria-label="Back to Chats" title="Back to Chats">${icon('chevl')}</button><h1 class="ph-title">New chat</h1></div><div class="ph-right">${GW.atLeast('writer') ? `<button class="btn m-press" data-act="ncImport">${icon('upload')}<span class="ph-label">Continue from Claude Code or Codex</span></button>` : ''}</div>`,
    body(app) {
      const ag = app.s.ncAgent && GW.mayWork(app.s.ncAgent) ? app.s.ncAgent : 'lead', proj = (GW.projects || []).find(p => p.id === app.s.ncProj), can = GW.atLeast('writer');
      return `<div class="ag-page r5-page"><div class="ag-in r5-in r6-nc">
        <div class="r6-nc-hero">${GW.orb(ag, 40)}<h2 class="t-20 semi">What should ${esc(agentN(ag))} do?</h2><p class="muted">A private conversation: only you and ${esc(agentN(ag))} write in it.${proj ? ` It goes into the project “${esc(proj.n)}”.` : ''}</p></div>
        <div class="r5-bar"><div class="od-field">${U.sel('nc-ag', 'With', GW.agents.filter(a => GW.mayWork(a.id)).map(a => [a.id, a.n]), ag, 'nc.agent')}</div>${proj ? `<span class="chip r5-chip">${icon('folder', 12)} ${esc(proj.n)}<button class="btn btn-icon btn-sm m-press" data-act="ncNoProj" aria-label="Not in a project">${icon('x', 12)}</button></span>` : ''}</div>
        ${can ? `<div class="composer r6-nc-box"><label class="sr-only" for="nc-in">Write to ${esc(agentN(ag))}</label><textarea id="nc-in" rows="3" placeholder="Write to ${esc(agentN(ag))}…" data-nc-in></textarea><div class="composer-row"><button class="btn btn-sm m-press" data-act="attachPick">${icon('clip')}<span>Attach</span></button><span class="grow"></span><button class="btn btn-solid send m-press" data-act="ncSend" aria-label="Start the conversation">${icon('send', 16)}</button></div></div>
        <p class="field-label">Start from</p><div class="ag-chips">${(SUGGEST[ag] || SUGGEST.lead).map(s => `<button class="chip m-press" data-act="ncChip" data-arg="${esc(s)}">${esc(s)}</button>`).join('')}</div>`
        : `<p class="refused">${icon('lock', 14)}<span>Viewers read conversations; starting one needs a Contributor.</span></p>`}
      </div></div>`;
    },
    after(app) { const t = app.root.querySelector('[data-nc-in]'); if (t && !t._bound) { t._bound = true; t.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); A.ncSend(app); } }); } }
  };
  GW.r4on('nc', (app, k, v) => { if (k === 'agent') { app.s.ncAgent = v; app.update('body'); } });

  /* ── helpers ── */
  const go = (app, id) => app.go('convo', { convo: id }, `#/conversations/${id}`);
  const reply = (c, text) => {
    const a = agentN(c.a), q = text.replace(/[.?!]+$/, '');
    return /budget|ads?\b|spend/i.test(q) ? `${a}: I checked the last 7 days. The two weakest ads cost EGP 112 a lead; pausing them saves about EGP 1,900 a week.` : /post|reel|email|copy|subject/i.test(q) ? `${a}: Here is a first draft for “${q}”. Tell me what to keep and I’ll tighten it.` : `${a}: Done with “${q}”. The details are above; say the word and I’ll take the next step.`;
  };
  const runTurn = (app, c, text) => { const t = turns(app, c.id); t.msgs.push({ who: c.by, text, time: 'now', key: `${c.id}-u${Date.now()}` }); t.working = true; c.time = 'Just now'; app.update('head', 'body');
    setTimeout(() => { t.msgs.push({ who: c.a, text: reply(c, text), time: 'now', key: `${c.id}-a${Date.now()}`, rise: true }); t.working = false; const next = t.queue.shift(); if (app.s.route === 'convo' && app.s.convo === c.id) app.update('head', 'body'); if (next) runTurn(app, c, next); }, 1400); };
  const newConvo = (app, a, title, proj) => { const id = 'cn' + Date.now().toString(36); const c = { id, t: title.length > 60 ? title.slice(0, 58) + '…' : title, a, line: 'You: ' + title, time: 'Just now', created: 10, tok: 1, st: 'Idle', by: GW.me, proj }; GW.allConvos.unshift(c); (GW.convos || []).unshift({ id, t: c.t, a, time: 'now', g: 'Today' }); ST(app)[id] = { msgs: [], queue: [], working: false }; return c; };
  const target = app => app.mem.msgTarget || {};

  Object.assign(A, {
    cvOpen(app, el) { app.closePop(false); const c = CV(el.dataset.arg); if (!c) { app.toast('That conversation is gone.'); return; } go(app, c.id); },
    cvArchPop(app, el) { app.closePop(false); A.cvArch(app, el); },
    cvNewTab(app, el) { app.closePop(false); const url = `${location.href.split('#')[0]}#/conversations/${el.dataset.arg}`; try { window.open(url, '_blank', 'noopener'); } catch (e) { /* blocked */ } app.toast('Opened in a new tab.'); },
    cpBack(app) { app.go('conversations', {}, '#/conversations'); },
    cpJump(app, el) { app.closePop(false); const m = app.root.querySelector(`#pr-${CSS.escape(el.dataset.arg)}`); if (m) { m.scrollIntoView({ block: 'center' }); m.classList.add('is-flash'); setTimeout(() => m.classList.remove('is-flash'), 1200); } },
    cpSend(app) { const c = CV(app.s.convo), i = app.root.querySelector('[data-cp-in]'), v = i && i.value.trim(); if (!v) { i && i.focus(); return; } const no = GW.cmdRefusal && GW.cmdRefusal(v); if (no) { app.toast(no); return; } const t = turns(app, c.id); if (t.working) { A.cpQueue(app); return; } i.value = ''; runTurn(app, c, v); },
    cpQueue(app) { const c = CV(app.s.convo), i = app.root.querySelector('[data-cp-in]'), v = i && i.value.trim(); if (!v) { app.toast('Write the message to queue first.'); i && i.focus(); return; } turns(app, c.id).queue.push(v); i.value = ''; app.update('body'); app.toast(`Queued. ${agentN(c.a)} reads it when this run ends.`); },
    cpUnqueue(app, el) { const c = CV(app.s.convo), q = turns(app, c.id).queue, x = q.splice(+el.dataset.arg, 1)[0]; app.update('body'); app.toast('Removed from the queue.', () => { q.splice(+el.dataset.arg, 0, x); app.update('body'); }); },
    cpSteer(app) { const c = CV(app.s.convo), i = app.root.querySelector('[data-cp-in]'), v = i && i.value.trim(); if (!v) { app.toast(`Write how ${agentN(c.a)} should change course first.`); i && i.focus(); return; } const t = turns(app, c.id); t.msgs.push({ who: c.by, text: `↪ ${v}`, time: 'now', key: `${c.id}-s${Date.now()}` }); i.value = ''; app.update('body'); app.toast(`${agentN(c.a)} changes course now, without starting over.`); },
    cpRerun(app, el) { const c = CV(app.s.convo), t = turns(app, c.id), i = +el.dataset.arg, old = t.msgs.slice(); const p = t.msgs[i]; t.msgs = t.msgs.slice(0, i); app.update('body'); runTurn(app, c, p.text); t.msgs[t.msgs.length - 1].key = p.key; app.toast('Running again from this prompt. What came after it is set aside.', () => { t.msgs = old; t.working = false; app.update('head', 'body'); }); },
    cpRetry(app) { app.closePop(false); const c = CV(app.s.convo), t = turns(app, c.id), i = t.msgs.map(m => m.who).lastIndexOf(c.a); if (i < 0) { app.toast('Nothing to retry yet.'); return; } const old = t.msgs[i].text; t.msgs[i] = Object.assign({}, t.msgs[i], { text: `${agentN(c.a)}: Here is another take. I kept what worked and changed the order so the main point comes first.` }); app.update('body'); app.toast('Asked again. The new reply replaced the old one.', () => { t.msgs[i].text = old; app.update('body'); }); },
    cpUndo(app) { app.closePop(false); const c = CV(app.s.convo), t = turns(app, c.id), i = t.msgs.map(m => m.who).lastIndexOf(c.by); if (i < 0) { app.toast('Nothing to undo yet.'); return; } const gone = t.msgs.splice(i); app.update('body'); app.toast('Your last turn and its reply were taken back.', () => { t.msgs.push(...gone); app.update('body'); }); },
    cpAllow(app, el) { const [i, how] = el.dataset.arg.split('|'), c = CV(app.s.convo), t = turns(app, c.id), p = t.msgs[+i]; p.state = how;
      if (how === 'deny') { t.msgs.push({ who: c.a, text: `${agentN(c.a)}: Understood, I won’t. Tell me another way to go about it.`, time: 'now', key: `${c.id}-d${Date.now()}` }); c.st = 'Idle'; app.update('head', 'body'); return; }
      c.st = 'Running'; t.working = true; app.update('head', 'body');
      setTimeout(() => { t.working = false; c.st = 'Idle'; t.msgs.push({ who: c.a, text: `${agentN(c.a)}: Done: ${p.text.charAt(0).toLowerCase() + p.text.slice(1)}.`, time: 'now', key: `${c.id}-k${Date.now()}` }); if (app.s.convo === c.id) app.update('head', 'body'); }, 1200);
      if (how === 'always') app.toast(`From now on ${agentN(c.a)} does this without asking. Change it in ${agentN(c.a)} › Tools.`, () => { p.state = 'ask'; app.update('body'); }); },
    cpRename(app) { app.closePop(false); const c = CV(app.s.convo); app.openModal(`<div class="pop-head"><span class="pop-title">Rename this chat</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad"><label class="field-label" for="cp-t">Title</label><input class="input" id="cp-t" maxlength="80" value="${esc(c.t)}" data-cp-t><div class="od-row"><button class="btn btn-solid m-press" data-act="cpRenameGo">Save</button><button class="btn m-press" data-act="closeModal">Cancel</button></div></div>`, { cls: 'modal r5-dialog', label: 'Rename this chat' }); setTimeout(() => { const i = app.modal && app.modal.wrap.querySelector('[data-cp-t]'); if (i) { i.focus(); i.select(); } }, 30); },
    cpRenameGo(app) { const c = CV(app.s.convo), v = app.modal.wrap.querySelector('[data-cp-t]').value.trim(); if (!v) return; const old = c.t; c.t = v; app.closeModal(); app.render(); app.toast(`Renamed to “${v}”.`, () => { c.t = old; app.render(); }); },
    cpArchive(app) { app.closePop(false); const c = CV(app.s.convo); c.arch = !c.arch; app.update('head'); app.toast(c.arch ? `Archived “${c.t}”. It stays readable here.` : `Restored “${c.t}”.`, () => { c.arch = !c.arch; app.update('head'); }); },
    cpDelete(app) { app.closePop(false); const c = CV(app.s.convo); app.openModal(`<div class="pop-head"><span class="pop-title">Delete the conversation?</span></div><div class="pop-pad"><p>“${esc(c.t)}” and its files go for good. The Activity log keeps a line that it existed.</p><div class="od-row"><button class="btn btn-danger m-press" data-act="cpDeleteGo">Delete</button><button class="btn m-press" data-act="closeModal">Cancel</button></div></div>`, { cls: 'modal r5-dialog', label: 'Delete the conversation' }); },
    cpDeleteGo(app) { const c = CV(app.s.convo), i = GW.allConvos.indexOf(c); GW.allConvos.splice(i, 1); app.closeModal(false); A.cpBack(app); app.toast(`Deleted “${c.t}”.`); },

    /* new chat */
    newChat(app, el) { app.closePop(false); const a = (el && el.dataset.arg) || 'lead'; app.go('newchat', { ncAgent: GW.agent(a) ? GW.agent(a).id : 'lead', ncProj: el && el.dataset.proj || null }, `#/chat/${GW.agent(a) ? GW.agent(a).id : 'lead'}`); setTimeout(() => { const i = app.root.querySelector('[data-nc-in]'); i && i.focus(); }, 40); },
    ncChip(app, el) { const i = app.root.querySelector('[data-nc-in]'); i.value = el.dataset.arg; i.focus(); },
    ncNoProj(app) { app.s.ncProj = null; app.update('body'); },
    ncSend(app) { const i = app.root.querySelector('[data-nc-in]'), v = i && i.value.trim(); if (!v) { i && i.focus(); return; } const a = app.s.ncAgent && GW.mayWork(app.s.ncAgent) ? app.s.ncAgent : 'lead', c = newConvo(app, a, v, app.s.ncProj); go(app, c.id); runTurn(app, c, v); },
    ncImport(app) { app.openModal(`<div class="pop-head"><span class="pop-title">${icon('upload', 16)} Continue from Claude Code or Codex</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad"><p class="ink2">Sessions found on this computer. The one you pick becomes a private conversation and goes on from where it stopped.</p>${[['Claude Code', 'refactor the pricing page', '38 messages · 2 days ago'], ['Claude Code', 'VAT article outline', '12 messages · last week'], ['Codex', 'fix the signup form', '21 messages · yesterday']].map(([src, t, m], k) => `<button class="ag-row r6-pick m-press" data-act="ncImportGo" data-arg="${k}"><span class="grow"><span class="semi">${esc(t)}</span><br><span class="muted t-12">${src} · ${m}</span></span>${icon('chevr', 14)}</button>`).join('')}</div>`, { cls: 'modal r5-dialog', label: 'Continue from Claude Code or Codex' }); },
    ncImportGo(app, el) { const S2 = [['Claude Code', 'refactor the pricing page'], ['Claude Code', 'VAT article outline'], ['Codex', 'fix the signup form']][+el.dataset.arg], a = app.s.ncAgent || 'lead', c = newConvo(app, a, `${S2[0]}: ${S2[1]}`); c.line = `Imported from ${S2[0]}`; turns(app, c.id).msgs.push({ who: c.a, text: `${agentN(a)}: I read the ${S2[0]} session about “${S2[1]}”. Where it stopped: the last change was saved but not tested. Shall I test it now?`, time: 'now', key: `${c.id}-imp` }); app.closeModal(false); go(app, c.id); app.toast(`Continued from ${S2[0]}.`); },

    /* message actions, Team chat and private pages alike */
    msgCopy(app, el) { const m = el.closest('.msg'), t = m ? m.querySelector('.msg-text').textContent : ''; try { navigator.clipboard && navigator.clipboard.writeText(t).catch(() => {}); } catch (e) { /* blocked */ } app.toast('Copied the message.'); },
    msgCopyT(app) { app.closePop(false); const t = target(app).text || ''; try { navigator.clipboard && navigator.clipboard.writeText(t).catch(() => {}); } catch (e) { /* blocked */ } app.toast('Copied the full response.'); },
    msgRead(app, el) { const m = el.closest('.msg'), t = m ? m.querySelector('.msg-text').textContent : ''; const bar = document.querySelector('.r6-readbar'); if (bar) bar.remove(); try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.onend = () => { const b = document.querySelector('.r6-readbar'); b && b.remove(); }; speechSynthesis.speak(u); } catch (e) { /* no voice */ }
      const b = document.createElement('div'); b.className = 'r6-readbar'; b.setAttribute('role', 'status'); b.innerHTML = `${icon('speaker', 14)}<span class="grow">Reading aloud: “${esc(t.slice(0, 60))}${t.length > 60 ? '…' : ''}”</span><button class="btn btn-sm m-press" data-act="msgReadStop">Stop</button>`; app.root.querySelector('.layer').appendChild(b); },
    msgReadStop() { try { speechSynthesis.cancel(); } catch (e) { /* none */ } const b = document.querySelector('.r6-readbar'); b && b.remove(); },
    rxAdd(app, el) { app.closePop(false); const k = target(app).key; if (!k) return; const r = (RX(app)[k] = RX(app)[k] || []); if (!r.includes(el.dataset.arg)) r.push(el.dataset.arg); app.update('body'); },
    rxToggle(app, el) { const [k, n] = el.dataset.arg.split('|'), r = RX(app)[k] || []; const i = r.indexOf(n); if (i >= 0) r.splice(i, 1); app.update('body'); },
    msgBranch(app) { app.closePop(false); const t = target(app).text || '', a = (CV(app.s.convo) || { a: 'lead' }).a, c = newConvo(app, a, 'Branch: ' + t.replace(/^[^:]+:\s*/, '').slice(0, 40)); turns(app, c.id).msgs.push({ who: a, text: t, time: 'earlier', key: `${c.id}-b` }); go(app, c.id); app.toast('Branched. The new conversation starts from that message.'); },
    msgCard(app) { app.closePop(false); const t = (target(app).text || '').replace(/^[^:]+:\s*/, ''), id = 'k' + Date.now().toString(36), l = GW.lists[0]; GW.cards[id] = { t: t.length > 70 ? t.slice(0, 68) + '…' : t, l: [] }; l.cards.unshift(id); app.toast(`Card added to ${l.n} on ${GW.boardInfo.name}.`, () => { l.cards.splice(l.cards.indexOf(id), 1); }); },
    attachPick(app, el) { app.closePop(false); const f = document.createElement('input'); f.type = 'file'; f.multiple = true; f.addEventListener('change', () => { const n = [...f.files].map(x => x.name); if (!n.length) return; const box = app.root.querySelector('[data-composer], [data-cp-in], [data-nc-in], [data-dock-input]'); if (box) { box.value = (box.value ? box.value + ' ' : '') + n.map(x => `[${x}]`).join(' '); box.focus(); } app.toast(`Attached ${n.length} file${n.length === 1 ? '' : 's'}. ${n.length > 10 ? 'Only the first 10 are kept.' : ''}`); }); f.click(); }
  });

  /* the route, the address and the screen strip */
  const P = GW.App.prototype, baseGo = P.go;
  P.go = function (route, patch = {}, hash) { if (route === 'convo' && !hash) hash = `#/conversations/${patch.convo || this.s.convo}`; if (route === 'newchat' && !hash) hash = `#/chat/${patch.ncAgent || 'lead'}`; return baseGo.call(this, route, patch, hash); };
  GW.r6convoRoutes = (app, k, st) => { if (k === 'conversations' && st) { app.go('convo', { convo: st }, `#/conversations/${st}`); return true; } if (k === 'chat') { app.go('newchat', { ncAgent: GW.agent(st) ? st : 'lead' }, `#/chat/${st || 'lead'}`); return true; } return false; };
})();
