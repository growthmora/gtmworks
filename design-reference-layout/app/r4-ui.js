/* gtmworks · round 4 · small shared pieces for the Agents and Settings pages: sections, switches, choices,
   meters, read-only notes, held rows, confirm boxes and list bars. One delegated listener handles every
   [data-set] field, so each page only says what a value changes. */
(function () {
  const GW = window.GW, esc = GW.esc, icon = GW.icon;
  const P = GW.iconPaths;
  Object.assign(P, {
    screen: 'M3 5h18v11H3zM8 20h8M12 16v4',
    brain: 'M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 4 3 3 0 0 0 3 3h1V4zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 4 3 3 0 0 1-3 3h-1V4z',
    shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
    pause: 'M8 5v14M16 5v14',
    play: 'M7 4l13 8-13 8z',
    rewind: 'M11 6l-7 6 7 6zM20 6l-7 6 7 6z',
    hook: 'M6 15a4 4 0 1 0 4 4V9a3 3 0 1 1 6 0',
    key: 'M15 7a4 4 0 1 1-3.9 4.9L4 19v2h3v-2h2v-2h2l1.1-1.1A4 4 0 0 1 15 7z',
    download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
    globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
    alert: 'M12 4l9 16H3zM12 10v4M12 17v.01',
    puzzle: 'M10 4h4v3a2 2 0 1 0 0 0h3v4h-1a2 2 0 1 0 0 4h1v4h-4v-1a2 2 0 1 0-4 0v1H5v-4h1a2 2 0 1 0 0-4H5V7h5z',
    users: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 20a6 6 0 0 0-3-5',
    building: 'M5 21V4h10v17M15 9h4v12M8 8h4M8 12h4M8 16h4',
    cpu: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
    terminal: 'M4 5h16v14H4zM7 10l3 2-3 2M12 15h5'
  });

  const U = GW.u = {};
  U.sec = (title, body, o = {}) => `<section class="ag-sec"${o.id ? ` id="${o.id}"` : ''}${o.find ? ` data-find="${esc(o.find)}"` : ''}><header class="ag-sec-h">${o.icon ? icon(o.icon, 16) : ''}<h3>${esc(title)}</h3>${o.count != null ? `<span class="count">${o.count}</span>` : ''}<span class="grow"></span>${o.right || ''}</header>${o.sub ? `<p class="ink2 ag-sub">${o.sub}</p>` : ''}${body}</section>`;
  U.sw = (on, act, arg, label, sub, dis) => `<button class="mi m-press ag-sw" role="switch" aria-checked="${!!on}" data-act="${act}" data-arg="${esc(arg)}"${dis ? ' disabled' : ''}><span class="mi-label mi-two"><span>${esc(label)}</span>${sub ? `<span class="sub">${sub}</span>` : ''}</span><span class="switch" aria-hidden="true"></span></button>`;
  U.seg = (label, opts, val, set, dis) => `<div class="seg" role="group" aria-label="${esc(label)}">${opts.map(([v, n]) => `<button aria-pressed="${v === val}" data-act="uSeg" data-set="${esc(set)}" data-val="${esc(v)}"${dis ? ' disabled' : ''}>${esc(n)}</button>`).join('')}</div>`;
  U.sel = (id, label, opts, val, set, dis, hideLabel) => `<label class="${hideLabel ? 'sr-only' : 'field-label'}" for="${id}">${esc(label)}</label><select class="input input-sm" id="${id}" data-set="${esc(set)}"${dis ? ' disabled' : ''}>${opts.map(o => { const [v, n] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${String(v) === String(val) ? ' selected' : ''}>${esc(n)}</option>`; }).join('')}</select>`;
  U.field = (id, label, val, set, o = {}) => `<div class="od-field"><label class="field-label" for="${id}">${esc(label)}</label>${o.area ? `<textarea class="textarea" id="${id}" rows="${o.rows || 3}" data-set="${esc(set)}"${o.max ? ` maxlength="${o.max}"` : ''}${o.dis ? ' disabled' : ''} placeholder="${esc(o.ph || '')}">${esc(val)}</textarea>` : `<input class="input" id="${id}" type="${o.type || 'text'}" value="${esc(val)}" data-set="${esc(set)}"${o.max ? ` maxlength="${o.max}"` : ''}${o.dis ? ' disabled' : ''} placeholder="${esc(o.ph || '')}"${o.min != null ? ` min="${o.min}"` : ''}${o.step ? ` step="${o.step}"` : ''}>`}${o.hint ? `<span class="muted t-12">${o.hint}</span>` : ''}</div>`;
  U.ro = need => GW.atLeast(need) ? '' : `<p class="refused">${icon('lock', 14)}<span>${GW.roleNote(need)} You can read it.</span></p>`;
  U.held = (n, why) => `<div class="ag-held"><span class="ag-held-n">${icon('lock', 14)}${esc(n)}</span><span class="muted t-12">${esc(why)}</span></div>`;
  U.meter = (used, max, label) => { const p = Math.min(100, Math.round(used / max * 100)); return `<div class="ag-meter" role="meter" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${used}" aria-label="${esc(label)}"><span style="--p:${p}%"${p >= 85 ? ' class="is-high"' : ''}></span></div>`; };
  U.confirm = (text, act, arg, go, danger = true, cancelAct = 'uCancel') => `<div class="ag-confirm" role="alertdialog" aria-label="${esc(text)}"><p>${text}</p><div class="od-row"><button class="btn ${danger ? 'btn-danger-fill' : 'btn-solid'} m-press" data-act="${act}" data-arg="${esc(arg)}">${esc(go)}</button><button class="btn m-press" data-act="${cancelAct}">Cancel</button></div></div>`;
  U.listBar = (key, ph, sorts, sort, shown, total) => `<div class="ag-listbar"><label class="sr-only" for="lb-${key}">${esc(ph)}</label><input class="input input-sm" type="search" id="lb-${key}" placeholder="${esc(ph)}" value="${esc(GW.r4q(key))}" data-q="${key}">${sorts ? U.sel(`lbs-${key}`, 'Sort', sorts, sort, `sort.${key}`, false, true) : ''}<span class="muted t-12 od-nowrap">${shown} of ${total} shown</span>${GW.r4q(key) ? `<button class="btn btn-sm m-press" data-act="uClearQ" data-arg="${key}">Clear</button>` : ''}</div>`;
  U.empty = (t, btn = '') => `<div class="ag-empty"><p>${t}</p>${btn}</div>`;
  U.kv = rows => `<dl class="ag-kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
  U.state = s => { const c = /^(Connected|Working|Awake|In use|Answering|On)/.test(s) ? 'ok' : /attention|failed|Couldn|Missing|Stopped|limit/i.test(s) ? 'bad' : /^Waiting on you/.test(s) ? 'wait' : /Waits|Waiting|Checking|Waking/.test(s) ? 'mid' : ''; return `<span class="ag-state ${c}">${esc(s)}</span>`; };

  /* search terms and simple sorts live in app.mem.r4 */
  GW.r4 = { q: {}, sort: {}, set: {} };
  GW.r4q = k => GW.r4.q[k] || '';
  GW.r4on = (prefix, fn) => { GW.r4.set[prefix] = fn; };
  const redraw = app => { if (GW.r4.redraw) GW.r4.redraw(app); };
  const setVal = (app, key, val, el) => {
    if (key.startsWith('sort.')) { GW.r4.sort[key.slice(5)] = val; redraw(app); return; }
    const p = Object.keys(GW.r4.set).find(k => key === k || key.startsWith(k + '.'));
    if (p) GW.r4.set[p](app, key.slice(p.length + 1), val, el);
  };
  Object.assign(GW.acts, {
    uSeg(app, el) { setVal(app, el.dataset.set, el.dataset.val, el); },
    uClearQ(app, el) { GW.r4.q[el.dataset.arg] = ''; redraw(app); },
    uCancel(app) { app.mem.r4c = null; redraw(app); }
  });
  document.addEventListener('change', e => { const t = e.target; if (!t.dataset || !t.dataset.set || !GW.app) return; const app = (t.closest('.app') && t.closest('.app')._app) || GW.app, v = t.type === 'checkbox' ? t.checked : t.value; setTimeout(() => setVal(app, t.dataset.set, v, t), 0); }); /* round 9: after the event, never mid-blur */
  let qT;
  document.addEventListener('input', e => {
    const t = e.target; if (!t.dataset || !t.dataset.q || !GW.r4.redraw) return;
    if (!/^[a-z0-9-]+$/i.test(t.dataset.q) || !t.closest('.ag-page, .st-modal, .is-page, .r5-page')) return;
    GW.r4.q[t.dataset.q] = t.value; clearTimeout(qT);
    const app = GW.app, key = t.dataset.q, pos = t.selectionStart;
    qT = setTimeout(() => { redraw(app); const n = document.querySelector(`[data-q="${key}"]`); if (n) { n.focus({ preventScroll: true }); try { n.setSelectionRange(pos, pos); } catch (er) { /* search inputs */ } } }, 160);
  });
})();
