// PROTOTYPE of Screen notes (throwaway). Question: does the mode feel right for many notes in a row, across screens?
// Voice is pretend: a recording writes one of the sample sentences. Nothing is saved or sent.
(() => {
  const svg = d => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = { note: svg('<path d="M12 21a9 9 0 1 0-8-4.9L3 21l4.9-1A9 9 0 0 0 12 21z"/><path d="M12 8.5v6M9 11.5h6"/>'), mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'), stop: svg('<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>'), send: svg('<path d="M12 19V5M6 11l6-6 6 6"/>'), x: svg('<path d="M6 6l12 12M18 6L6 18"/>') };
  const said = ['المسافة هنا كبيرة، قرّب السطرين من بعض', 'الزرار ده مش واضح بيعمل إيه', 'الكلام هنا مقصوص، عايزه يبان كله', 'لما بدوس هنا بتاخد وقت طويل', 'اللون ده مش باين على الخلفية'];
  const S = { on: false, mode: false, list: false, draft: null, notes: [], voice: false, n: 0 };
  S.notes.push({ n: 0, who: 'Karim', what: 'Button “Filter” · Work › Plan', text: 'الفلتر بيقفل لوحده لما بختار تاني اختيار', state: 'Waiting for your yes', hash: null });
  const root = document.createElement('div'); root.id = 'sn'; document.body.append(root);
  root.innerHTML = '<div data-hot></div><div data-pins></div><div data-strip></div><div data-list></div><div data-box></div><div data-toast role="status"></div>';
  const $ = k => root.querySelector(`[data-${k}]`), esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const phone = () => innerWidth <= 720;
  const ready = () => S.notes.filter(n => n.state === 'Saved');
  let hot = null, drag = null, saidAt = 0, rec = null;

  const place = () => { const c = document.querySelector('[aria-current="page"]'); return (c && c.textContent.trim().replace(/\s+/g, ' ').replace(/^\d+|\d+$/g, '')) || 'This page'; };
  const nameOf = el => {
    const t = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 34);
    const k = el.closest('button') ? 'Button' : el.closest('a') ? 'Link' : /^H\d$/.test(el.tagName) ? 'Title' : /INPUT|TEXTAREA/.test(el.tagName) ? 'Box' : el.closest('svg,img') ? 'Picture' : 'Part';
    return t ? `${k} “${t}”` : k;
  };
  const under = (x, y) => { let el = document.elementsFromPoint(x, y).find(e => !root.contains(e)); if (!el || el === document.body || el === document.documentElement) return null; return el.closest('button,a,svg') || el; };
  const box = (r, label) => `<div class="sn-hot${r.top < 26 ? ' low' : ''}" style="left:${r.left - 3}px;top:${r.top - 3}px;width:${r.width + 6}px;height:${r.height + 6}px"><span>${esc(label)}</span></div>`;
  const drawHot = () => { const d = S.draft; $('hot').innerHTML = d && d.rect ? box(d.rect, d.name) : S.on && drag && drag.moved ? box(drag.rect, 'Area') : S.on && hot && hot.isConnected ? box(hot.getBoundingClientRect(), nameOf(hot)) : ''; };
  const drawPins = () => { $('pins').innerHTML = S.mode ? S.notes.filter(n => n.at && n.hash === location.hash).map(n => `<span class="sn-pin" style="left:${n.at[0]}px;top:${n.at[1]}px">${n.n}</span>`).join('') : ''; };
  function drawStrip() {
    document.body.classList.toggle('sn-picking', S.on && !S.draft);
    document.querySelectorAll('.sn-open').forEach(b => b.setAttribute('aria-pressed', S.mode));
    const k = ready().length;
    $('strip').innerHTML = !S.mode ? '' : `<div class="sn-strip${S.on ? ' on' : ''}" role="toolbar" aria-label="Screen notes"><span class="sn-dot"></span>
      <button data-a="toggle">${S.on ? 'Pick a spot' : 'Paused'} <kbd>${S.on ? 'Esc' : 'Ctrl .'}</kbd></button>
      <button data-a="whole">Whole page</button><button data-a="list" aria-expanded="${S.list}">Notes ${S.notes.length}</button>
      <button class="${k ? 'solid' : ''}" data-a="done">${k ? `Send ${k}` : 'Close'}</button></div>`;
  }
  function drawList() {
    if (!S.list || !S.mode) { $('list').innerHTML = ''; return; }
    $('list').innerHTML = `<section class="sn-list" aria-label="Notes"><h2>Notes</h2>${[...S.notes].reverse().map(n => { const i = S.notes.indexOf(n); return `<div class="sn-item"><div class="meta">${n.n ? `<b>${n.n}</b>` : ''}<span>${esc(n.who ? n.who + ' · ' : '')}${esc(n.what)}</span><span class="sn-st ${n.state === 'Live' ? 'live' : /Waiting/.test(n.state) ? 'sn-wait' : ''}">${esc(n.state)}</span></div>
      ${n.edit ? `<textarea rows="2" dir="auto" data-edit="${i}" aria-label="Edit note">${esc(n.text)}</textarea>` : `<p dir="auto">${esc(n.text || 'Writing what you said…')}</p>`}
      <div class="sn-act">${n.state === 'Saved' ? `<button data-a="${n.edit ? 'keep' : 'edit'}" data-i="${i}">${n.edit ? 'Save' : 'Edit'}</button><button data-a="del" data-i="${i}">Delete</button>` : n.state === 'Live' ? `<button data-a="again" data-i="${i}">Still not fixed</button>` : /yes/.test(n.state) ? `<button data-a="yes" data-i="${i}">Approve</button><button data-a="del" data-i="${i}">Drop</button>` : ''}</div></div>`; }).join('') || '<p class="sn-empty">No notes yet.</p>'}</section>`;
  }
  function drawBox() {
    const d = S.draft; if (!d) { $('box').innerHTML = ''; return; }
    const w = 340, h = 170, r = d.rect || { left: innerWidth / 2 - w / 2, right: 0, top: 60, bottom: 60 };
    const left = Math.max(8, Math.min(innerWidth - w - 8, r.left)), top = r.bottom + h + 12 < innerHeight ? r.bottom + 10 : r.top - h - 10 > 50 ? r.top - h - 10 : Math.max(56, innerHeight - h - 40);
    $('box').innerHTML = `<div class="sn-box" role="dialog" aria-label="Write the note" style="left:${left}px;top:${top}px"><p class="sn-what">${esc(d.name)}</p>
      ${rec ? `<div class="sn-rec">${Array.from({ length: 18 }, (_, i) => `<i style="animation-delay:-${i * 0.13}s"></i>`).join('')}<span class="sn-grow"></span><span data-clock>0:00</span></div>` : `<textarea rows="2" dir="auto" placeholder="${d.writing ? 'Writing what you said…' : 'What is wrong here?'}" aria-label="Note">${esc(d.text)}</textarea>`}
      <div class="sn-row"><button class="ic" data-a="cancel" aria-label="Cancel" title="Cancel · Esc">${I.x}</button><span class="sn-grow"></span>
      ${rec ? `<button data-a="recstop" title="Stop and show the words">${I.stop} Stop</button><button class="solid" data-a="save" title="Save it now and go to the next · Enter">${I.send} Save</button>`
        : `<button class="ic" data-a="rec" aria-label="Record" title="Record · Ctrl Shift Space">${I.mic}</button><button class="solid" data-a="save" title="Enter">${I.send} Save</button>`}</div></div>`;
    const t = $('box').querySelector('textarea'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } else $('box').querySelector('[data-a="save"]').focus();
  }
  const draw = () => { drawStrip(); drawHot(); drawPins(); drawList(); };
  const toast = m => { $('toast').innerHTML = `<div class="sn-toast">${esc(m)}</div>`; clearTimeout(toast.t); toast.t = setTimeout(() => { $('toast').innerHTML = ''; }, 3500); };

  const start = () => { S.mode = true; S.on = true; S.list = false; if (phone() && window.GW.app && window.GW.app.s.drawer) window.GW.acts.drawer(window.GW.app); draw(); };
  const pause = () => { S.on = false; hot = null; draw(); };
  const open = (name, rect) => { S.draft = { name, rect, text: '', page: place(), hash: location.hash }; S.list = false; if (S.voice) startRec(); draw(); drawBox(); };
  const close = () => { endRec(); S.draft = null; drawBox(); draw(); };
  const startRec = () => { const at = Date.now(); rec = setInterval(() => { const c = $('box').querySelector('[data-clock]'), s = Math.floor((Date.now() - at) / 1000); if (c) c.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 250); S.voice = true; };
  const endRec = () => { clearInterval(rec); rec = null; };
  const typed = () => { const t = $('box').querySelector('textarea'); if (t) S.draft.text = t.value; };
  const nextSaid = () => said[saidAt++ % said.length];
  function save() {
    const d = S.draft; if (!d) return; typed(); const spoken = !!rec || d.writing;
    if (!spoken && !d.text.trim()) { $('box').querySelector('textarea').focus(); return; }
    if (!spoken && !d.usedVoice) S.voice = false;
    const note = { n: ++S.n, what: `${d.name} · ${d.page}`, text: spoken ? '' : d.text.trim(), state: 'Saved', hash: d.hash, at: d.rect ? [d.rect.left, d.rect.top] : null };
    S.notes.push(note); close();
    if (spoken) setTimeout(() => { note.text = (d.text + ' ' + nextSaid()).trim(); drawList(); }, 1200);
  }
  function stopRec() { typed(); endRec(); const d = S.draft; d.writing = true; d.usedVoice = true; drawBox(); setTimeout(() => { if (S.draft !== d) return; typed(); d.writing = false; d.text = (d.text + ' ' + nextSaid()).trim(); drawBox(); }, 900); }
  function build(list) { list.forEach(n => { n.state = 'Sent'; setTimeout(() => { n.state = 'Being built'; drawList(); }, 4000); setTimeout(() => { n.state = 'Live'; drawList(); }, 9000); }); }
  const acts = {
    toggle: () => { S.on ? pause() : start(); }, list: () => { S.list = !S.list; if (S.list) S.on = false; draw(); }, cancel: close, save, recstop: stopRec,
    whole: () => { S.on = true; open('Whole page', null); }, rec: () => { typed(); startRec(); drawBox(); },
    done: () => { const r = ready(); if (r.length) { build(r); toast(`${r.length} ${r.length === 1 ? 'note' : 'notes'} sent. See them under Notes.`); S.on = false; S.list = false; } else { S.mode = S.on = S.list = false; } draw(); },
    edit: i => { S.notes[i].edit = true; drawList(); $('list').querySelector('textarea').focus(); }, keep: i => { S.notes[i].text = $('list').querySelector(`[data-edit="${i}"]`).value; S.notes[i].edit = false; drawList(); },
    del: i => { S.notes.splice(i, 1); draw(); }, yes: i => { build([S.notes[i]]); drawList(); }, again: i => { build([S.notes[i]]); toast('Sent back with the same picture.'); drawList(); }
  };
  root.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) acts[b.dataset.a](b.dataset.i === undefined ? undefined : +b.dataset.i); });
  ['click', 'mousedown', 'pointerdown', 'keydown'].forEach(t => root.addEventListener(t, e => e.stopPropagation()));

  // Picking: every press on the page is the note's, not the page's, so an open menu or window stays open.
  const mine = e => root.contains(e.target), picking = e => S.on && !mine(e);
  addEventListener('pointermove', e => { if (!S.on || S.draft) return; if (drag) { const [x, y] = drag.at; drag.moved = drag.moved || Math.hypot(e.clientX - x, e.clientY - y) > 8; drag.rect = { left: Math.min(x, e.clientX), top: Math.min(y, e.clientY), width: Math.abs(e.clientX - x), height: Math.abs(e.clientY - y), bottom: Math.max(y, e.clientY) }; } hot = mine(e) ? null : under(e.clientX, e.clientY); drawHot(); }, true);
  addEventListener('pointerdown', e => { if (!picking(e)) return; e.preventDefault(); e.stopImmediatePropagation(); if (!S.draft) drag = { at: [e.clientX, e.clientY], moved: false }; }, true);
  addEventListener('pointerup', e => { if (!S.on || !drag) return; e.preventDefault(); e.stopImmediatePropagation(); const d = drag; drag = null; if (d.moved) return open('Area', d.rect); const el = under(e.clientX, e.clientY); if (el) { hot = null; open(nameOf(el), el.getBoundingClientRect()); } }, true);
  ['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'touchstart'].forEach(t => addEventListener(t, e => { if (picking(e)) { if (t !== 'touchstart') e.preventDefault(); e.stopImmediatePropagation(); } }, { capture: true, passive: false }));
  addEventListener('keydown', e => {
    if (e.code === 'Period' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopImmediatePropagation(); if (!S.draft) S.on ? pause() : start(); return; }
    if (S.draft) {
      if (e.code === 'Space' && e.shiftKey && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopImmediatePropagation(); rec ? stopRec() : acts.rec(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
      else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !(e.target.closest && e.target.closest('[data-a="cancel"],[data-a="recstop"],[data-a="rec"]'))) { e.preventDefault(); e.stopImmediatePropagation(); save(); }
      return;
    }
    if (e.key === 'Escape' && (S.on || S.list)) { e.preventDefault(); e.stopImmediatePropagation(); if (S.list) { S.list = false; draw(); } else pause(); }
  }, true);
  addEventListener('hashchange', draw); addEventListener('scroll', drawHot, true); addEventListener('resize', draw);

  // The button: beside the bell on a computer, in the side menu on a phone.
  const put = () => {
    document.querySelectorAll('.tb-right').forEach(h => { if (h.querySelector('.sn-open')) return; const b = document.createElement('button'); b.className = 'btn btn-icon m-press sn-open'; b.title = 'Leave a note · Ctrl .'; b.setAttribute('aria-label', 'Leave a note'); b.setAttribute('aria-pressed', S.mode); b.innerHTML = I.note; b.addEventListener('click', e => { e.stopPropagation(); start(); }); h.insertBefore(b, h.querySelector('.bell')); });
    document.querySelectorAll('.drawer-panel .ctx-scroll .ctx-sec:first-child').forEach(h => { if (h.querySelector('.sn-open2')) return; const b = document.createElement('button'); b.className = 'ctx-row m-press sn-open2'; b.innerHTML = I.note + '<span class="ctx-lbl">Leave a note</span>'; b.addEventListener('click', e => { e.stopPropagation(); start(); }); h.append(b); });
  };
  new MutationObserver(put).observe(document.getElementById('app'), { childList: true, subtree: true }); put();
})();
