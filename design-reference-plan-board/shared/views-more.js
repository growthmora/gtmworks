/* gtmworks Plan board · Part C, second half: the Dashboard and Map views, the split screen with the
   Inbox and Planner panels (each alone, both together, beside the board) and the Switch boards popover.
   Needs views.js. Part C ADDS this file. */
(function () {
  const GW = window.GW, t = GW.t, esc = GW.esc, icon = GW.icon, P = GW.panels, Pop = GW.Pop;
  const V = GW.Views, H = V.h, D = GW.data, HREF = GW.HREF;
  const { MONTHS_LONG } = window.GWStrings;

  /* ═════════════════════ Dashboard view ═════════════════════ */
  const DB = (V.DB = { tiles: [{ id: 't1', data: 'list', type: 'bar' }, { id: 't2', data: 'due', type: 'bar' }, { id: 't3', data: 'member', type: 'bar' }, { id: 't4', data: 'label', type: 'bar' }] });
  const DATA_LABEL = { list: 'vwPerList', due: 'vwPerDue', member: 'vwPerMember', label: 'vwPerLabel' };
  const DATA_ICON = { list: 'board', due: 'clock', member: 'people', label: 'tag' };
  const TYPES = [['bar', 'chart', 'vwBar'], ['pie', 'pie', 'vwPie'], ['line', 'lineChart', 'vwLine']];
  const labelColor = c => { if (!c) return 'var(--ds-background-neutral-hovered)'; const base = c.replace(/-(light|dark)$/, ''); return `var(--acc-${base}-${/-light$/.test(c) ? 1 : /-dark$/.test(c) ? 3 : 2})`; };
  const dueCat = c => { if (!c.due) return 'none'; if (c.due.done || c.done) return 'complete'; const diff = new Date(c.due.at) - GW.NOW; if (diff < 0) return 'over'; if (diff <= 864e5) return 'soon'; return 'later'; };
  function series(kind) {
    const vis = H.visible();
    if (kind === 'list') return D.lists.map(l => ({ label: l.name, value: vis.filter(x => x.l === l).length, color: 'var(--vw-bar-ink)' }));
    if (kind === 'due') return [['complete', 'vwComplete'], ['soon', 'vwDueSoon'], ['later', 'vwDueLater'], ['over', 'vwOverdue'], ['none', 'vwNoDue']]
      .map(([k, s]) => ({ label: t(s), value: vis.filter(x => dueCat(x.c) === k).length, color: `var(--vw-ch-${k})` }));
    if (kind === 'member') return [...D.boardMembers.map(id => ({ label: GW.member(id).name, value: vis.filter(x => x.c.members.includes(id)).length, color: 'var(--vw-bar-ink)' })),
      { label: t('vwUnassigned'), value: vis.filter(x => !x.c.members.length).length, color: 'var(--vw-ch-none)' }];
    return D.labels.map(lb => ({ label: lb.name || GW.colorName(lb.color), value: vis.filter(x => x.c.labels.includes(lb.id)).length, color: labelColor(lb.color) }));
  }
  const niceStep = max => { if (max <= 4) return 1; const raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; };
  function axisChart(data, type, width) {
    const W = Math.max(240, Math.round(width || 600)), Hh = 340, pl = 36, pr = 8, pt = 12, pb = 84, rtl = H.isRTL();
    const pw = W - pl - pr, ph = Hh - pt - pb;
    const max = Math.max(1, ...data.map(d => d.value)); const step = niceStep(max); const top = Math.max(step * 4, Math.ceil(max / step) * step);
    const mx = (x, w) => rtl ? W - x - (w || 0) : x;
    let s = '';
    for (let v = 0; v <= top + 1e-9; v += step) {
      const y = pt + ph * (1 - v / top);
      s += `<line class="gl" x1="${mx(pl)}" x2="${mx(W - pr)}" y1="${y}" y2="${y}"/><text x="${rtl ? W - pl + 14 : pl - 14}" y="${y + 4}" font-size="12" text-anchor="${rtl ? 'start' : 'end'}">${+v.toFixed(1)}</text>`;
    }
    s += `<line class="ax" x1="${mx(pl)}" x2="${mx(W - pr)}" y1="${pt + ph}" y2="${pt + ph}"/>`;
    const n = data.length, slot = pw / n, bw = Math.min(34, slot * 0.7);
    const pts = [];
    data.forEach((d, i) => {
      const x = pl + i * slot + (slot - bw) / 2, h = ph * d.value / top, y = pt + ph - h, cx = mx(x + bw / 2);
      if (type === 'bar') s += `<rect class="bar" x="${mx(x, bw)}" y="${y}" width="${bw}" height="${Math.max(h, 0)}" rx="2" fill="${d.color}" tabindex="0" role="img" aria-label="${esc(d.label)}: ${d.value}" data-tip="${esc(d.label)}: ${d.value}"/>`;
      pts.push([cx, y, d]);
      const ty = pt + ph + 14;
      s += `<text x="${cx}" y="${ty}" font-size="12" text-anchor="${rtl ? 'start' : 'end'}" transform="rotate(${rtl ? 40 : -40} ${cx} ${ty})">${esc(d.label.length > 16 ? d.label.slice(0, 15) + '…' : d.label)}</text>`;
    });
    if (type === 'line') {
      s += `<polyline points="${pts.map(p => p[0] + ',' + p[1]).join(' ')}" fill="none" stroke="var(--ds-background-brand-bold)" stroke-width="2"/>`;
      pts.forEach(([x, y, d]) => { s += `<circle class="bar" cx="${x}" cy="${y}" r="5" fill="var(--vw-pane)" stroke="var(--ds-background-brand-bold)" stroke-width="2" tabindex="0" role="img" aria-label="${esc(d.label)}: ${d.value}" data-tip="${esc(d.label)}: ${d.value}"/>`; });
    }
    return `<svg class="vw-chart" viewBox="0 0 ${W} ${Hh}" width="${W}" height="${Hh}" style="direction:ltr" role="group">${s}</svg>`;
  }
  function pieChart(data) {
    const total = data.reduce((a, d) => a + d.value, 0); const cx = 150, cy = 150, r = 130;
    let a0 = -Math.PI / 2, s = '';
    if (!total) s = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="var(--ds-background-neutral)"/>`;
    data.filter(d => d.value).forEach(d => {
      const a1 = a0 + 2 * Math.PI * d.value / total; const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = d.value === total ? `M${cx} ${cy - r}a${r} ${r} 0 1 1 -0.01 0z` : `M${cx} ${cy}L${cx + r * Math.cos(a0)} ${cy + r * Math.sin(a0)}A${r} ${r} 0 ${large} 1 ${cx + r * Math.cos(a1)} ${cy + r * Math.sin(a1)}z`;
      s += `<path class="bar" d="${p}" fill="${d.color === 'var(--vw-bar-ink)' ? `hsl(${(data.indexOf(d) * 47) % 360} 45% 50%)` : d.color}" stroke="var(--vw-pane)" stroke-width="2" tabindex="0" role="img" aria-label="${esc(d.label)}: ${d.value}" data-tip="${esc(d.label)}: ${d.value}"/>`;
      a0 = a1;
    });
    return `<svg class="vw-chart" viewBox="0 0 300 300" style="max-width:300px;margin:0 auto" role="group">${s}</svg>
      <div class="vw-legend">${data.map((d, i) => `<span><i style="--c:${d.color === 'var(--vw-bar-ink)' ? `hsl(${(i * 47) % 360} 45% 50%)` : d.color}"></i>${esc(d.label)} (${d.value})</span>`).join('')}</div>`;
  }
  V.views.dashboard = function (host) {
    const sc = host.querySelector('.vw-dash'); const keep = sc ? sc.scrollTop : 0;
    host.innerHTML = `<a class="ibtn vw-x top" href="${HREF.board}" aria-label="${t('vwClose')}" title="${t('vwClose')}">${icon('close')}</a>
      <div class="vw-dash"><div class="vw-dash-grid">${DB.tiles.map(tl => {
        const data = series(tl.data);
        return `<article class="vw-tile" data-tile="${tl.id}" aria-label="${t(DATA_LABEL[tl.data])}"><div class="vw-tile-h"><h3>${t(DATA_LABEL[tl.data])}</h3><button class="vw-ob sq" type="button" data-tmenu="${tl.id}" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwTileActions')}">${icon('more')}</button></div>
          <div class="vw-chart-box" data-chart="${tl.id}">${tl.type === 'pie' ? pieChart(data) : ''}</div></article>`;
      }).join('')}
      <button class="vw-addtile" type="button" data-x="addtile">${icon('plus')}<span>${t('vwAddTile')}</span></button></div></div>`;
    host.querySelectorAll('[data-chart]').forEach(box => {
      const tl = DB.tiles.find(x => x.id === box.dataset.chart); if (tl.type === 'pie') return;
      box.innerHTML = axisChart(series(tl.data), tl.type, box.clientWidth);
    });
    host.querySelector('.vw-dash').scrollTop = keep;
    if (!V._dashResize) { V._dashResize = true; let tm; window.addEventListener('resize', () => { clearTimeout(tm); tm = setTimeout(() => { if (V.current === 'dashboard') V.render(); }, 120); }); }
    host.querySelectorAll('[data-tmenu]').forEach(b => b.onclick = () => {
      const tile = DB.tiles.find(x => x.id === b.dataset.tmenu);
      Pop.open(b, {
        title: t('vwTileActions'),
        render: () => GW.mi('pencil', t('vwEditTile'), 'data-x="edit"') + GW.mi('trash', t('vwDeleteTile'), 'data-x="del"'),
        bind: (bb, ctx) => {
          bb.querySelector('[data-x="edit"]').onclick = () => { ctx.close(); tileDialog(tile, b); };
          bb.querySelector('[data-x="del"]').onclick = () => { const i = DB.tiles.indexOf(tile); DB.tiles.splice(i, 1); ctx.close(); V.render(); GW.flag(t('vwTileDeleted'), () => { DB.tiles.splice(i, 0, tile); V.render(); }); };
        }
      }, { align: 'end' });
    });
    const add = host.querySelector('[data-x="addtile"]'); add.onclick = () => tileDialog(null, add);
    bindTips(host);
  };
  function bindTips(scope) {
    let tip = null;
    const show = (el, x, y) => { if (!tip) { tip = document.createElement('div'); tip.className = 'vw-tipbox'; document.body.appendChild(tip); } tip.textContent = el.dataset.tip; tip.style.left = (x + 12) + 'px'; tip.style.top = (y - 28) + 'px'; };
    const hide = () => { if (tip) { tip.remove(); tip = null; } };
    scope.querySelectorAll('[data-tip]').forEach(el => {
      el.addEventListener('mousemove', e => show(el, e.clientX, e.clientY));
      el.addEventListener('mouseleave', hide);
      el.addEventListener('focus', () => { const r = el.getBoundingClientRect(); show(el, r.left + r.width / 2, r.top); });
      el.addEventListener('blur', hide);
    });
  }
  function tileDialog(tile, returnFocus) {
    const st = { data: tile ? tile.data : 'list', type: tile ? tile.type : 'bar' };
    const html = () => `<div class="dialog-h"><h2>${tile ? t('vwEditTile') : t('vwAddTile')}</h2><button class="ibtn" type="button" data-x="close" aria-label="${t('close')}">${icon('close')}</button></div>
      <div class="vw-dlg-sec">${t('vwTileData')}</div>
      <div class="vw-tilepick">${Object.keys(DATA_LABEL).map(k => `<button type="button" data-data="${k}" aria-pressed="${st.data === k}">${icon(DATA_ICON[k])}<strong>${t(DATA_LABEL[k])}</strong></button>`).join('')}</div>
      <div class="vw-dlg-sec">${t('vwChartType')}</div>
      <div class="vw-tilepick" style="grid-template-columns:repeat(3,1fr)">${TYPES.map(([k, ic, s]) => `<button type="button" data-type="${k}" aria-pressed="${st.type === k}">${icon(ic)}<strong>${t(s)}</strong></button>`).join('')}</div>
      <div class="vw-dlg-foot"><button class="btn btn-subtle" type="button" data-x="cancel">${t('cancel')}</button><button class="btn btn-primary" type="button" data-x="save">${tile ? t('vwSaveTile') : t('vwAddTile')}</button></div>`;
    const bind = d => {
      d.querySelectorAll('[data-data]').forEach(x => x.onclick = () => { st.data = x.dataset.data; d.innerHTML = html(); bind(d); d.querySelector(`[data-data="${st.data}"]`).focus(); });
      d.querySelectorAll('[data-type]').forEach(x => x.onclick = () => { st.type = x.dataset.type; d.innerHTML = html(); bind(d); d.querySelector(`[data-type="${st.type}"]`).focus(); });
      d.querySelector('[data-x="close"]').onclick = () => GW.dialog.close();
      d.querySelector('[data-x="cancel"]').onclick = () => GW.dialog.close();
      d.querySelector('[data-x="save"]').onclick = () => {
        if (tile) { tile.data = st.data; tile.type = st.type; } else DB.tiles.push({ id: 't' + Date.now().toString(36), data: st.data, type: st.type });
        GW.dialog.close(); V.render(); if (!tile) { GW.flag(t('vwTileAdded')); const g = document.querySelector('.vw-dash'); g && g.scrollTo({ top: g.scrollHeight, behavior: 'smooth' }); }
      };
    };
    GW.dialog.open(html(), bind, tile ? t('vwEditTile') : t('vwAddTile'), returnFocus);
  }

  /* ═════════════════════ Map view (a neutral drawn map, no provider tiles) ═════════════════════ */
  const MAP = (V.MAP = { sat: false, vb: { x: 100, y: 60, w: 1400, h: 880 }, full: false });
  const PLACES = [
    { id: 'zamalek', en: 'Zamalek', ar: 'الزمالك', x: 772, y: 330 },
    { id: 'downtown', en: 'Downtown', ar: 'وسط البلد', x: 1040, y: 470 },
    { id: 'tahrir', en: 'Tahrir Square', ar: 'ميدان التحرير', x: 948, y: 545 },
    { id: 'garden', en: 'Garden City', ar: 'جاردن سيتي', x: 930, y: 660 },
    { id: 'dokki', en: 'Dokki', ar: 'الدقي', x: 560, y: 560 },
    { id: 'mohandessin', en: 'Mohandessin', ar: 'المهندسين', x: 430, y: 360 },
    { id: 'agouza', en: 'Agouza', ar: 'العجوزة', x: 610, y: 300 },
    { id: 'manial', en: 'Manial', ar: 'المنيل', x: 800, y: 790 },
    { id: 'bulaq', en: 'Bulaq', ar: 'بولاق', x: 990, y: 250 },
    { id: 'azhar', en: 'Al-Azhar Park', ar: 'حديقة الأزهر', x: 1340, y: 560 }
  ];
  const placeName = p => GW.isAr() ? p.ar : p.en;
  const riverX = y => 790 + 46 * Math.sin(y / 260) - 0.04 * (y - 500);
  function mapArt() {
    let blocks = '';
    for (let y = -40; y < 1060; y += 52) {
      for (let x = -40; x < 1660; x += 62) {
        const rx = riverX(y + 20); if (Math.abs(x + 25 - rx) < 120) continue;
        const park = (x > 1240 && x < 1420 && y > 470 && y < 640) || (x > 470 && x < 640 && y > 690 && y < 800) || (x > 200 && x < 300 && y > 120 && y < 200);
        const h = ((x * 7 + y * 13) % 17) / 17;
        blocks += `<rect class="${park ? 'park' : 'blk'}" x="${x + 6}" y="${y + 6}" width="${park ? 62 : 46 + Math.round(h * 6)}" height="${park ? 52 : 36 + Math.round(h * 4)}" rx="3"/>`;
      }
    }
    const rv = [];
    for (let y = -60; y <= 1080; y += 40) rv.push(`${riverX(y).toFixed(1)},${y}`);
    const river = `M${rv.join(' L')}`;
    const bank = off => { const p = []; for (let y = -60; y <= 1080; y += 40) p.push(`${(riverX(y) + off).toFixed(1)},${y}`); return 'M' + p.join(' L'); };
    const road = (d, cls, w) => `<path class="rd-e" d="${d}" stroke-width="${w + 3}"/><path class="${cls}" d="${d}" stroke-width="${w}"/>`;
    let minor = '';
    for (let y = 20; y < 1060; y += 104) minor += road(`M-40 ${y} H${riverX(y) - 110} M${riverX(y) + 110} ${y} H1660`, 'rd', 4);
    for (let x = 20; x < 1660; x += 124) { if (Math.abs(x - 790) < 160) continue; minor += road(`M${x} -40 V1060`, 'rd', 4); }
    const majors = road(bank(-96), 'rd-m', 10) + road(bank(96), 'rd-m', 10)
      + road('M-40 330 C 300 320, 520 300, 700 330 S 1000 360, 1660 300', 'rd-m', 12)
      + road(`M-40 600 C 300 610, 560 560, ${riverX(560) - 96} 560 L ${riverX(545) + 96} 545 C 1100 540, 1300 520, 1660 470`, 'rd-m', 10)
      + road('M1660 820 C 1400 760, 1250 700, 1120 600 S 1000 420, 1060 -40', 'rd-m', 10)
      + road(`M-40 900 C 300 880, 600 860, ${riverX(860) - 96} 860 L ${riverX(860) + 96} 860 C 1100 880, 1400 940, 1660 960`, 'rd-m', 10);
    const labels = PLACES.map(p => `<text x="${p.x}" y="${p.y}" font-size="${p.id === 'zamalek' || p.id === 'downtown' ? 18 : 14}" text-anchor="middle" class="${p.id === 'downtown' || p.id === 'zamalek' ? 'big' : ''}">${esc(placeName(p))}</text>`).join('')
      + `<text x="560" y="900" font-size="34" text-anchor="middle" class="big">${GW.isAr() ? 'الجيزة' : 'Giza'}</text><text x="1230" y="330" font-size="34" text-anchor="middle" class="big">${GW.isAr() ? 'القاهرة' : 'Cairo'}</text>`
      + `<text class="wt" font-size="16" text-anchor="middle" transform="translate(${riverX(980) + 6} 980) rotate(-82)">${GW.isAr() ? 'نهر النيل' : 'Nile River'}</text>`;
    return `<rect class="land" x="-400" y="-400" width="2400" height="1800"/>${blocks}
      <path class="river" d="${river}" stroke-width="150" stroke-linejoin="round"/>
      <ellipse class="land" cx="${riverX(330) - 6}" cy="330" rx="38" ry="150"/><ellipse class="park" cx="${riverX(360) - 6}" cy="370" rx="20" ry="58"/>
      <ellipse class="land" cx="${riverX(790) + 4}" cy="790" rx="34" ry="120"/>
      ${minor}${majors}${labels}`;
  }
  const PIN = '<svg viewBox="0 0 28 36" aria-hidden="true"><path d="M14 35s12-11.2 12-20.5A12 12 0 0 0 2 14.5C2 23.8 14 35 14 35z" fill="#C9372C" stroke="#FFFFFF" stroke-width="2"/><circle cx="14" cy="14" r="4.5" fill="#FFFFFF"/></svg>';
  V.views.map = function (host) {
    host.classList.toggle('is-full', MAP.full);
    host.innerHTML = `<div class="vw-map${MAP.sat ? ' is-sat' : ''}" data-map aria-label="${t('viewMap')}" role="application">
        <svg class="art" data-art viewBox="${MAP.vb.x} ${MAP.vb.y} ${MAP.vb.w} ${MAP.vb.h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${mapArt()}</svg>
        <div data-pins></div>
        <div class="vw-map-seg" role="group" aria-label="${t('vwMapMap')} / ${t('vwMapSat')}"><button type="button" data-sat="0" aria-pressed="${!MAP.sat}">${t('vwMapMap')}</button><button type="button" data-sat="1" aria-pressed="${MAP.sat}">${t('vwMapSat')}</button></div>
        <div class="vw-map-tr"><button class="vw-ob" type="button" data-x="add" aria-haspopup="dialog" aria-expanded="false">${icon('plus')}<span>${t('vwMapAdd')}</span></button><a class="vw-ob sq" href="${HREF.board}" aria-label="${t('vwClose')}" title="${t('vwClose')}" style="box-shadow:var(--ds-shadow-raised)">${icon('close')}</a></div>
        <div class="vw-map-ctl"><button type="button" data-x="full" aria-pressed="${MAP.full}" aria-label="${t('vwMapFull')}" title="${t('vwMapFull')}">${icon('fullscreen')}</button>
          <span class="zm"><button type="button" data-zoom="1" aria-label="${t('vwMapZoomIn')}">${icon('plus')}</button><i></i><button type="button" data-zoom="-1" aria-label="${t('vwMapZoomOut')}">${icon('minus')}</button></span></div>
        <p class="vw-map-note">${t('vwMapNote')}</p></div>`;
    bindMap(host);
  };
  function bindMap(host) {
    const map = host.querySelector('[data-map]'), art = host.querySelector('[data-art]'), pins = host.querySelector('[data-pins]');
    const k = () => { const r = map.getBoundingClientRect(); return { k: Math.max(r.width / MAP.vb.w, r.height / MAP.vb.h), r }; };
    const toScreen = (x, y) => { const { k: s, r } = k(); return [(x - MAP.vb.x) * s - (MAP.vb.w * s - r.width) / 2, (y - MAP.vb.y) * s - (MAP.vb.h * s - r.height) / 2]; };
    const drawPins = () => {
      const located = H.visible().filter(x => x.c.location);
      pins.innerHTML = located.map(({ c }) => { const [x, y] = toScreen(c.location.x, c.location.y); return `<button type="button" class="vw-pin" data-pin="${c.id}" style="left:${x}px;top:${y}px" aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(c.name)} · ${esc(c.location.name)}">${PIN}</button>`; }).join('');
      pins.querySelectorAll('[data-pin]').forEach(p => p.onclick = e => {
        e.stopPropagation(); const f = GW.Board.findCard(p.dataset.pin); const c = f.card;
        Pop.open(p, { title: c.location.name, render: () => `<div class="pop-pad" style="margin-bottom:8px"><div class="card" style="cursor:default"><div class="card-body"><div class="card-name" dir="auto">${esc(c.name)}</div><div class="helper" style="margin-bottom:4px">${esc(D.board.name)}: ${esc(f.list.name)}</div></div></div></div><div class="pop-pad"><a class="btn btn-primary" style="text-decoration:none" href="${H.cardHref(c.id)}">${t('vwOpenCard')}</a></div>` });
      });
    };
    const setVB = () => { art.setAttribute('viewBox', `${MAP.vb.x} ${MAP.vb.y} ${MAP.vb.w} ${MAP.vb.h}`); drawPins(); };
    const zoom = (f, cx, cy) => {
      const nw = Math.min(1800, Math.max(260, MAP.vb.w / f)); const real = MAP.vb.w / nw;
      const px = cx != null ? cx : MAP.vb.x + MAP.vb.w / 2, py = cy != null ? cy : MAP.vb.y + MAP.vb.h / 2;
      MAP.vb = { x: px - (px - MAP.vb.x) / real, y: py - (py - MAP.vb.y) / real, w: nw, h: MAP.vb.h / real }; setVB();
    };
    drawPins();
    host.querySelectorAll('[data-sat]').forEach(b => b.onclick = () => { MAP.sat = b.dataset.sat === '1'; map.classList.toggle('is-sat', MAP.sat); host.querySelectorAll('[data-sat]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
    host.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => zoom(b.dataset.zoom === '1' ? 1.4 : 1 / 1.4));
    host.querySelector('[data-x="full"]').onclick = () => { MAP.full = !MAP.full; V.render(); };
    map.addEventListener('wheel', e => { e.preventDefault(); const { k: s, r } = k(); const ux = MAP.vb.x + ((e.clientX - r.left) + (MAP.vb.w * s - r.width) / 2) / s; const uy = MAP.vb.y + ((e.clientY - r.top) + (MAP.vb.h * s - r.height) / 2) / s; zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, ux, uy); }, { passive: false });
    map.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button, a, .vw-map-note')) return;
      const sx = e.clientX, sy = e.clientY, vb0 = { ...MAP.vb }; const s = k().k; map.classList.add('is-panning'); map.setPointerCapture(e.pointerId);
      const mv = ev => { MAP.vb = { ...vb0, x: vb0.x - (ev.clientX - sx) / s, y: vb0.y - (ev.clientY - sy) / s }; setVB(); };
      const up = () => { map.classList.remove('is-panning'); map.removeEventListener('pointermove', mv); map.removeEventListener('pointerup', up); };
      map.addEventListener('pointermove', mv); map.addEventListener('pointerup', up);
    });
    map.addEventListener('keydown', e => {
      const d = MAP.vb.w * 0.1; const m = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key];
      if (m) { e.preventDefault(); MAP.vb.x += m[0]; MAP.vb.y += m[1]; setVB(); } else if (e.key === '+' || e.key === '=') zoom(1.4); else if (e.key === '-') zoom(1 / 1.4);
    });
    map.tabIndex = 0;
    const add = host.querySelector('[data-x="add"]');
    add.onclick = () => {
      let chosen = null;
      Pop.open(add, V.addCardPanel({
        extraHTML: `<div class="field"><label for="vw-loc">${t('vwLocation')}</label><input id="vw-loc" class="input" autocomplete="off" placeholder="${t('vwLocationPh')}" aria-controls="vw-loc-sug"></div><div class="vw-loc-sug" id="vw-loc-sug" role="listbox"></div>`,
        bind: (b) => {
          const inp = b.querySelector('#vw-loc'), sug = b.querySelector('#vw-loc-sug');
          const draw = () => { const q = inp.value.trim().toLowerCase(); const list = q ? PLACES.filter(p => p.en.toLowerCase().includes(q) || p.ar.includes(q)) : []; sug.innerHTML = list.map(p => `<button type="button" class="mi" role="option" data-pl="${p.id}">${icon('mapPin')}<span class="od-fill">${esc(placeName(p))}</span><span class="end helper">${GW.isAr() ? 'القاهرة' : 'Cairo'}</span></button>`).join(''); sug.querySelectorAll('[data-pl]').forEach(x => x.onclick = () => { chosen = PLACES.find(p => p.id === x.dataset.pl); inp.value = placeName(chosen); sug.innerHTML = ''; }); };
          inp.oninput = () => { chosen = null; draw(); };
        },
        extra: (c) => {
          if (!chosen) return true;
          c.location = { name: placeName(chosen), x: chosen.x, y: chosen.y };
          MAP.vb = { ...MAP.vb, x: chosen.x - MAP.vb.w / 2, y: chosen.y - MAP.vb.h / 2 };
          setTimeout(() => GW.flag(t('vwPinned', { x: placeName(chosen) })), 0);
          return true;
        }
      }), { align: 'end' });
    };
    window.addEventListener('resize', drawPins);
  }

  /* ═════════════════════ split screen: Inbox · Planner · Board ═════════════════════ */
  const S = (V.S = {
    inbox: true, planner: true, board: true, w: { inbox: 274, planner: 402 },
    inboxCards: [], composing: false, banner: true, plStart: H.sod(GW.NOW), plView: 'list', weekends: true,
    ibf: { kw: '', due: new Set() }, inboxEmail: 'gtmworks+inbox-7xk2@inbox.gtmworks.app'
  });
  V.seedInbox = function () {
    S.inboxCards = [
      Object.assign(H.newCard('فكرة ريل: إزاي تقفل السنة المالية في ٣ خطوات'), { desc: true }),
      Object.assign(H.newCard('رد على سؤال أ/ محمد علاء عن مواعيد المكثف'), { due: { at: '2026-12-10T11:00', done: false } }),
      Object.assign(H.newCard('لينك: مقال عن معايير المحاسبة المصرية'), { attach: 1 })
    ];
  };
  const timeOf = d => { let h = d.getHours(); const mi = String(d.getMinutes()).padStart(2, '0'); const pm = h >= 12; h = h % 12 || 12; return GW.isAr() ? `${h}:${mi} ${pm ? 'م' : 'ص'}` : `${h}:${mi} ${pm ? 'PM' : 'AM'}`; };
  const dateLong = (d, dow) => GW.isAr() ? `${dow ? H.dowLong(d.getDay()) + ' ' : ''}${d.getDate()} ${GW.monthLong(d.getMonth())}` : `${dow ? GW.dow()[d.getDay()] + ' ' : ''}${MONTHS_LONG.en[d.getMonth()]} ${d.getDate()}`;
  const inner = c => GW.Board.cardInner(c).replace(/<a class="card-name"[^>]*>/, '<span class="card-name" dir="auto">').replace('</a>', '</span>');

  function navHTML() {
    const b = (k, ic, label) => `<button type="button" data-nav="${k}" class="${S[k] ? 'is-active' : ''}" aria-pressed="${S[k]}">${icon(ic)}<span class="lbl">${label}</span></button>`;
    return `${b('inbox', 'inbox', t('inbox'))}${b('planner', 'planner', t('planner'))}${b('board', 'board', t('boardNav'))}<span class="vsep" aria-hidden="true"></span>
      <button type="button" data-nav="switch" aria-haspopup="dialog" aria-expanded="false">${icon('boards')}<span class="lbl">${t('switchBoards')}</span></button>`;
  }
  function layout() {
    const $ = id => document.getElementById(id);
    const bv = $('board-view'), ib = $('vw-inbox'), pl = $('vw-planner');
    ib.classList.toggle('is-hidden', !S.inbox); pl.classList.toggle('is-hidden', !S.planner); bv.classList.toggle('is-hidden', !S.board);
    document.querySelector('[data-resize="inbox"]').classList.toggle('is-hidden', !(S.inbox && (S.planner || S.board)));
    document.querySelector('[data-resize="planner"]').classList.toggle('is-hidden', !(S.planner && S.board));
    ib.style.width = S.w.inbox + 'px'; pl.style.width = S.w.planner + 'px';
    ib.classList.toggle('is-last', !S.board && !S.planner); pl.classList.toggle('is-last', !S.board);
    if (!S.board && !S.planner) ib.style.width = ''; if (!S.board) pl.style.width = '';
    /* only the board open: the normal full-width board (board-coloured top bar), as in Trello */
    const solo = S.board && !S.inbox && !S.planner;
    document.getElementById('app').classList.toggle('vw-split-on', !solo);
    document.getElementById('vw-split').classList.toggle('is-solo', solo);
  }
  function renderNav() { const nav = document.getElementById('panel-nav'); if (nav) nav.innerHTML = navHTML(); }
  function renderPanels() { renderNav(); renderInbox(); renderPlanner(); layout(); }
  V.renderPanels = renderPanels;

  /* Inbox */
  const ibMatch = c => { const kw = S.ibf.kw.trim().toLowerCase(); if (kw && !c.name.toLowerCase().includes(kw)) return false; if (S.ibf.due.size && !((S.ibf.due.has('has') && c.due) || (S.ibf.due.has('none') && !c.due))) return false; return true; };
  function inboxEmpty() {
    const ring = (c, l, tp, s, ic) => `<span style="--ring:var(--acc-${c}-3);left:${l}px;top:${tp}px;width:${s}px;height:${s}px">${icon(ic, 24)}</span>`;
    return `<div class="vw-inbox-empty"><h3>${t('vwInboxH')}</h3><p>${t('vwInboxP')}</p>
      <div class="vw-src" role="img" aria-label="${t('vwInboxSources')}">${ring('blue', 32, 0, 64, 'mail')}${ring('yellow', 150, 25, 64, 'globe')}${ring('orange', 86, 80, 48, 'phone')}${ring('red', 14, 116, 48, 'hash')}${ring('green', 146, 150, 48, 'chatBubble')}<b class="new" style="left:146px;top:122px">${t('vwInboxNew')}</b></div></div>`;
  }
  function renderInbox() {
    const el = document.getElementById('vw-inbox'); if (!el) return;
    el.setAttribute('aria-label', t('inbox'));
    const cards = S.inboxCards.filter(ibMatch);
    el.innerHTML = `<div class="vw-pane-h"><h2>${icon('inbox')}<span>${t('inbox')}</span></h2>
        <button class="ibtn" type="button" data-ib="filter" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwInboxFilter')}" title="${t('vwInboxFilter')}">${icon('filter')}</button>
        <button class="ibtn" type="button" data-ib="more" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwInboxMore')}" title="${t('vwInboxMore')}">${icon('more')}</button></div>
      <div class="vw-inbox-add">${S.composing
        ? `<div class="composer"><textarea data-ib="ta" dir="auto" placeholder="${t('enterTitle')}" aria-label="${t('enterTitle')}"></textarea><div class="composer-actions"><button class="btn btn-primary" type="button" data-ib="ok">${t('addCardBtn')}</button><button class="ibtn" type="button" data-ib="cancel" aria-label="${t('cancel')}">${icon('close')}</button></div></div>`
        : `<button type="button" data-ib="add">${t('vwInboxAdd')}</button>`}</div>
      <div class="vw-inbox-body">${cards.length
        ? `<ol class="vw-inbox-cards" aria-label="${t('inbox')}">${cards.map(c => `<li class="card-li"><div class="card${c.done ? ' is-done' : ''}" data-ibc="${c.id}" tabindex="0" title="${t('vwInboxDragTip')}">${inner(c)}</div></li>`).join('')}</ol>`
        : S.inboxCards.length ? `<p class="empty">${t('noResults', { x: esc(S.ibf.kw) })}</p>` : inboxEmpty()}
        <p class="vw-inbox-foot">${icon('lock')}<span>${t('vwInboxPrivate')}</span></p></div>`;
    const q = s => el.querySelector(s);
    if (q('[data-ib="add"]')) q('[data-ib="add"]').onclick = () => { S.composing = true; renderInbox(); q('[data-ib="ta"]') && el.querySelector('[data-ib="ta"]').focus(); };
    const ta = q('[data-ib="ta"]');
    if (ta) {
      const ok = () => { const v = ta.value.trim(); if (!v) { ta.focus(); return; } S.inboxCards.unshift(H.newCard(v)); renderInbox(); renderPlanner(); const n = el.querySelector('[data-ib="ta"]'); n && n.focus(); };
      q('[data-ib="ok"]').onclick = ok;
      q('[data-ib="cancel"]').onclick = () => { S.composing = false; renderInbox(); const a = el.querySelector('[data-ib="add"]'); a && a.focus(); };
      ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ok(); } if (e.key === 'Escape') { e.stopPropagation(); S.composing = false; renderInbox(); } });
    }
    const fb = q('[data-ib="filter"]');
    fb.onclick = () => Pop.open(fb, {
      title: t('vwInboxFilter'),
      render: () => `<div class="field"><label for="ib-kw">${t('keyword')}</label><input id="ib-kw" class="input" data-autofocus placeholder="${t('keywordPh')}" value="${esc(S.ibf.kw)}"></div>
        <div class="field" style="margin-bottom:0"><span class="field-label">${t('vwDueFilter')}</span></div>
        <label class="check" style="padding-inline-start:8px"><input type="checkbox" value="has" ${S.ibf.due.has('has') ? 'checked' : ''}><span>${t('vwHasDue')}</span></label>
        <label class="check" style="padding-inline-start:8px"><input type="checkbox" value="none" ${S.ibf.due.has('none') ? 'checked' : ''}><span>${t('vwNoDueF')}</span></label>`,
      bind: (b, ctx) => {
        const kw = b.querySelector('#ib-kw'); kw.oninput = () => { S.ibf.kw = kw.value; renderInbox(); H.reanchor('[data-ib="filter"]'); };
        b.querySelectorAll('input[type="checkbox"]').forEach(x => x.onchange = () => { x.checked ? S.ibf.due.add(x.value) : S.ibf.due.delete(x.value); renderInbox(); H.reanchor('[data-ib="filter"]'); });
      }
    });
    const mb = q('[data-ib="more"]');
    mb.onclick = () => Pop.open(mb, {
      title: t('inbox'),
      render: () => GW.mi('mail', t('vwInboxEmail'), 'data-x="email"') + GW.mi('archive', t('vwInboxArchived'), 'data-x="arch"'),
      bind: (b, ctx) => {
        b.querySelector('[data-x="email"]').onclick = () => ctx.push({ title: t('vwInboxEmail'), render: () => `<p class="pop-note">${t('vwInboxEmailP')}</p><div class="vw-ical"><input class="input" readonly data-autofocus value="${S.inboxEmail}" aria-label="${t('vwInboxEmail')}"><button class="btn" type="button" data-x="cp">${t('copy')}</button></div>`, bind: bb => bb.querySelector('[data-x="cp"]').onclick = () => { GW.copyText(S.inboxEmail); GW.flag(t('linkCopied')); } });
        b.querySelector('[data-x="arch"]').onclick = () => ctx.push({ title: t('vwInboxArchived'), render: () => `<div class="empty">${icon('archive')}<p>${t('vwInboxNoArchived')}</p></div>` });
      }
    }, { align: 'end' });
    el.querySelectorAll('[data-ibc] [data-done]').forEach(b => b.onclick = e => { e.stopPropagation(); const c = S.inboxCards.find(x => x.id === b.closest('[data-ibc]').dataset.ibc); c.done = !c.done; renderInbox(); });
    /* drag an Inbox card onto a board list (moves it to the board) or onto a Planner day (gives it that due date) */
    el.querySelectorAll('[data-ibc]').forEach(card => card.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('[data-done], .lb')) return; e.preventDefault();
      const c = S.inboxCards.find(x => x.id === card.dataset.ibc); let tgt = null;
      const mark = n => { if (tgt === n) return; tgt && tgt.classList.remove('vw-drop-target'); tgt = n; tgt && tgt.classList.add('vw-drop-target'); };
      H.drag({
        el: card, e,
        over: (x, y) => { const hit = document.elementFromPoint(x, y); mark(hit && (hit.closest('#lists .list[data-list-id]') || hit.closest('[data-plday]'))); },
        drop: (x, y) => {
          const n = tgt; mark(null); if (!n) return;
          if (n.dataset.listId) {
            const l = H.listOf(n.dataset.listId); const lis = [...n.querySelectorAll('.list-cards > .card-li')];
            let idx = lis.findIndex(li => { const r = li.getBoundingClientRect(); return y < r.top + r.height / 2; }); if (idx < 0) idx = l.cards.length;
            S.inboxCards = S.inboxCards.filter(z => z !== c); l.cards.splice(idx, 0, c);
            GW.Board.render(); renderInbox(); renderPlanner(); GW.flag(t('vwInboxMoved', { x: l.name }));
          } else {
            const [yy, mm, dd] = n.dataset.plday.split('-').map(Number); const d = new Date(yy, mm, dd, 12, 0);
            c.due = { at: H.local(d), done: false }; renderInbox(); renderPlanner(); GW.flag(t('vwMoved', { x: GW.fmtDate(d) }));
          }
        },
        cancel: () => mark(null)
      });
    }));
  }

  /* Planner */
  function dueOn(d) {
    const out = [];
    H.visible().forEach(({ c, l }) => { if (c.due && H.same(H.due(c), d)) out.push({ c, l }); });
    S.inboxCards.forEach(c => { if (c.due && H.same(H.due(c), d)) out.push({ c, inbox: true }); });
    return out.sort((a, b) => H.due(a.c) - H.due(b.c));
  }
  function plCard({ c, l, inbox }) {
    const d = H.due(c); const tag = inbox ? 'div' : 'a';
    return `<${tag} class="vw-pl-card${c.done || (c.due && c.due.done) ? ' is-done' : ''}"${inbox ? '' : ` href="${H.cardHref(c.id)}"`}><span class="nm" dir="auto">${esc(c.name)}</span><span class="sub">${inbox ? t('inbox') : `${esc(D.board.name)}: ${esc(l.name)}`}</span><span class="vw-due${H.dueClass(c)}">${icon('clock')}<span>${timeOf(d)}</span></span></${tag}>`;
  }
  function daysHTML() {
    let html = '', n = 0;
    for (let i = 0; n < 21 && i < 60; i++) {
      const d = H.addDays(S.plStart, i); const wk = d.getDay() === 0 || d.getDay() === 6;
      if (!S.weekends && wk) continue; n++;
      const today = H.same(d, GW.NOW), tom = H.same(d, H.addDays(GW.NOW, 1));
      const head = today ? `<strong>${t('vwToday')}</strong>${dateLong(d, true)}` : tom ? `<strong>${t('vwTomorrow')}</strong>${dateLong(d, true)}` : `<strong>${GW.isAr() ? H.dowLong(d.getDay()) : GW.dow()[d.getDay()]}</strong>${dateLong(d, false)}`;
      const list = dueOn(d);
      html += `<section class="vw-pl-day" data-plday="${d.getFullYear()}-${d.getMonth()}-${d.getDate()}" aria-label="${today ? t('vwToday') + ', ' : ''}${dateLong(d, true)}"><h3>${head}</h3>
        ${list.length ? `<p class="due-n">${list.length === 1 ? t('vwOneDue') : t('vwNDue', { n: list.length })}</p><div class="vw-pl-cards">${list.map(plCard).join('')}</div>` : `<p class="none">${today ? t('vwNothingToday') : t('vwNothing')}</p>`}</section>`;
    }
    return html;
  }
  function dayGridHTML() {
    const d = S.plStart; const list = dueOn(d); const today = H.same(d, GW.NOW);
    let rows = '';
    for (let h = 7; h <= 22; h++) {
      const at = list.filter(x => H.due(x.c).getHours() === h);
      const lab = GW.isAr() ? `${h % 12 || 12} ${h >= 12 ? 'م' : 'ص'}` : `${h % 12 || 12} ${h >= 12 ? 'PM' : 'AM'}`;
      rows += `<div class="vw-pl-hour"><span>${lab}</span><div class="slot">${at.map(plCard).join('')}</div></div>`;
    }
    const nowTop = (GW.NOW.getHours() - 7 + GW.NOW.getMinutes() / 60) * 48;
    return `<section class="vw-pl-day" data-plday="${d.getFullYear()}-${d.getMonth()}-${d.getDate()}"><h3><strong>${today ? t('vwToday') : (GW.isAr() ? H.dowLong(d.getDay()) : GW.dow()[d.getDay()])}</strong>${dateLong(d, today)}</h3>
      <div class="vw-pl-hours">${rows}${today ? `<span class="vw-pl-now" style="top:${nowTop}px" aria-hidden="true"></span>` : ''}</div></section>`;
  }
  function renderPlanner() {
    const el = document.getElementById('vw-planner'); if (!el) return;
    el.setAttribute('aria-label', t('planner'));
    const sc = el.querySelector('.vw-pl-days'); const keep = sc ? sc.scrollTop : 0;
    el.innerHTML = `<div class="vw-pane-h">
        <button class="vw-pl-month" type="button" data-pl="month" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwPickMonth')}: ${GW.monthLong(S.plStart.getMonth())}">${icon('calendar')}<span>${H.monShort(S.plStart.getMonth())}</span>${icon('chevDown')}</button>
        <span style="width:13px;flex:none"></span>${H.navBtns()}<span style="flex:1"></span>
        <button class="vw-ob" type="button" data-pl="view" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwPlannerView')}" title="${t('vwPlannerView')}" style="width:50px;padding:0 6px;gap:2px">${icon(S.plView === 'list' ? 'listCheck' : 'clock')}${icon('chevDown')}</button>
        <button class="vw-ob sq" type="button" data-pl="more" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwPlannerMore')}" title="${t('vwPlannerMore')}">${icon('more')}</button></div>
      ${S.banner ? `<div class="vw-banner"><svg class="arcs" viewBox="0 0 376 200" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="var(--vw-banner-arc)" stroke-width="5" opacity=".55"><path d="M262 -10 C 330 50, 392 130, 366 214"/><path d="M314 -14 C 372 50, 352 150, 300 214"/><path d="M-12 124 C 40 140, 84 176, 100 214"/></g></svg>
        <button class="ibtn" type="button" data-pl="dismiss" aria-label="${t('vwDismiss')}">${icon('close')}</button>
        <h3>${t('vwConnectH')}</h3><p>${t('vwConnectP')}</p><button class="btn btn-primary" type="button" data-pl="connect" aria-haspopup="dialog" aria-expanded="false">${icon('sync')}${t('vwConnect')}</button></div>` : ''}
      <div class="vw-pl-days" tabindex="0" aria-label="${t('planner')}">${S.plView === 'list' ? daysHTML() : dayGridHTML()}</div>`;
    el.querySelector('.vw-pl-days').scrollTop = keep;
    const q = s => el.querySelector(s);
    const stepDays = S.plView === 'list' ? 7 : 1;
    q('[data-x="prev"]').onclick = () => { S.plStart = H.addDays(S.plStart, -stepDays); renderPlanner(); };
    q('[data-x="next"]').onclick = () => { S.plStart = H.addDays(S.plStart, stepDays); renderPlanner(); };
    q('[data-x="today"]').onclick = () => { S.plStart = H.sod(GW.NOW); renderPlanner(); el.querySelector('.vw-pl-days').scrollTop = 0; };
    const mb = q('[data-pl="month"]');
    mb.onclick = () => Pop.open(mb, V.monthPicker(S.plStart.getFullYear(), S.plStart.getMonth(), (y, m) => { S.plStart = y === GW.NOW.getFullYear() && m === GW.NOW.getMonth() ? H.sod(GW.NOW) : new Date(y, m, 1); renderPlanner(); el.querySelector('.vw-pl-days').scrollTop = 0; }));
    const vb = q('[data-pl="view"]');
    vb.onclick = () => Pop.open(vb, V.menu(t('vwPlannerView'), [['list', t('vwPlannerList')], ['day', t('vwPlannerDay')]], S.plView, v => { S.plView = v; renderPlanner(); }), { width: 200, align: 'end' });
    const more = q('[data-pl="more"]');
    more.onclick = () => Pop.open(more, {
      title: t('planner'),
      render: () => GW.mi('sync', t('vwConnect'), 'data-x="connect"') + GW.mi('gear', t('vwPlannerSettings'), 'data-x="settings"'),
      bind: (b, ctx) => {
        b.querySelector('[data-x="connect"]').onclick = () => ctx.push(connectPanel());
        b.querySelector('[data-x="settings"]').onclick = () => ctx.push({ title: t('vwPlannerSettings'), render: () => `<label class="check" style="justify-content:space-between"><span>${t('vwShowWeekends')}</span><input type="checkbox" class="toggle" data-x="wk" ${S.weekends ? 'checked' : ''}></label>`, bind: bb => bb.querySelector('[data-x="wk"]').onchange = e => { S.weekends = e.target.checked; renderPlanner(); H.reanchor('[data-pl="more"]'); } });
      }
    }, { align: 'end' });
    if (q('[data-pl="dismiss"]')) q('[data-pl="dismiss"]').onclick = () => { S.banner = false; renderPlanner(); };
    if (q('[data-pl="connect"]')) { const cb = q('[data-pl="connect"]'); cb.onclick = () => Pop.open(cb, connectPanel()); }
  }
  function connectPanel() {
    return {
      title: t('vwConnectPick'),
      render: () => GW.mi('calendar', 'Google Calendar', 'data-p') + GW.mi('calendar', 'Microsoft Outlook', 'data-p') + `<p class="pop-note small" style="margin-top:8px">${t('vwConnectNote')}</p>`,
      bind: (b, ctx) => b.querySelectorAll('[data-p]').forEach(x => x.onclick = () => { ctx.close(); GW.flag(t('vwConnectNote')); })
    };
  }

  /* Switch boards (bottom bar) */
  V.switchPanel = () => {
    const st = { q: '' };
    return {
      title: t('vwSwitchH'), width: 400,
      render: () => {
        const b = D.board; const match = !st.q || b.name.toLowerCase().includes(st.q.toLowerCase()) || 'gtmworks'.includes(st.q.toLowerCase());
        const row = sub => `<div class="vw-sb-row"><a href="${HREF.board}" class="od-row od-fill" style="--od-gap:12px;color:inherit;text-decoration:none;min-height:40px"><span class="thumb" aria-hidden="true"></span><span class="stack"><span class="od-truncate">${esc(b.name)}</span><span class="sub">${sub}</span></span></a>
          <button class="star${b.starred ? ' on' : ''}" type="button" data-star aria-pressed="${!!b.starred}" aria-label="${b.starred ? t('vwUnstar', { x: esc(b.name) }) : t('vwStar', { x: esc(b.name) })}">${icon(b.starred ? 'starFill' : 'star')}</button></div>`;
        return `<div class="field"><input class="input" data-x="q" data-autofocus placeholder="${t('vwSearchBoards')}" aria-label="${t('vwSearchBoards')}" value="${esc(st.q)}"></div>
          ${match ? `${b.starred ? `<div class="sec-h">${t('vwStarredH')}</div>${row('gtmworks')}` : ''}
            <div class="sec-h">${t('vwRecentH')}</div>${row(`gtmworks · <span class="cur">${t('vwCurrentBoard')}</span>`)}
            <div class="sec-h">${t('vwYourWs')}</div><div class="vw-sb-ws"><span class="tile" style="background:var(--acc-purple-3)" aria-hidden="true">G</span>gtmworks</div>${row(GW.visName())}`
            : `<div class="empty">${t('vwNoBoards', { x: esc(st.q) })}</div>`}
          <div class="sep"></div>${GW.miLink('boards', t('vwViewAll'), HREF.boardsHome)}${GW.mi('plus', t('vwCreateBoard'), 'data-x="create"')}`;
      },
      bind: (b, ctx) => {
        const c = Pop.cur; if (c && c.anchor) { const r = c.anchor.getBoundingClientRect(); c.opts.top = Math.max(8, r.top - c.el.offsetHeight - 8); }
        const q = b.querySelector('[data-x="q"]');
        q.oninput = () => { st.q = q.value; ctx.rerender(); const n = ctx.el.querySelector('[data-x="q"]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
        b.querySelectorAll('[data-star]').forEach(x => x.onclick = () => { D.board.starred = !D.board.starred; GW.renderBoardbar(); ctx.rerender(); });
        b.querySelector('[data-x="create"]').onclick = () => ctx.push(P.createBoard());
      }
    };
  };

  function buildSplit() {
    const app = document.getElementById('app'), bv = document.getElementById('board-view'), nav = document.getElementById('panel-nav');
    const split = document.createElement('div'); split.className = 'vw-split'; split.id = 'vw-split';
    bv.replaceWith(split);
    split.innerHTML = `<section class="vw-pane vw-inbox" id="vw-inbox"></section><div class="vw-resizer" data-resize="inbox" role="separator" aria-orientation="vertical" tabindex="0"></div>
      <section class="vw-pane vw-planner" id="vw-planner"></section><div class="vw-resizer" data-resize="planner" role="separator" aria-orientation="vertical" tabindex="0"></div>`;
    split.append(bv, nav);
    const baseRR = GW.rerenderAll;
    GW.rerenderAll = function () { baseRR(); renderPanels(); split.querySelectorAll('[data-resize]').forEach(r => r.setAttribute('aria-label', t('vwResize'))); };
    split.querySelectorAll('[data-resize]').forEach(r => r.setAttribute('aria-label', t('vwResize')));
    nav.addEventListener('click', e => {
      const b = e.target.closest('[data-nav]'); if (!b) return;
      const k = b.dataset.nav;
      if (k === 'switch') { V.openSwitch(b); return; }
      const next = !S[k];
      if (!next && [S.inbox, S.planner, S.board].filter(Boolean).length === 1) { GW.flag(t('vwKeepOne')); return; }
      S[k] = next; renderNav(); layout(); const nb = nav.querySelector(`[data-nav="${k}"]`); nb && nb.focus();
    });
    /* resize a panel: drag its handle, or arrow keys on it */
    split.querySelectorAll('[data-resize]').forEach(r => {
      const k = r.dataset.resize;
      r.addEventListener('pointerdown', e => {
        e.preventDefault(); const sx = e.clientX, w0 = S.w[k]; r.setPointerCapture(e.pointerId); document.body.classList.add('vw-dragging');
        const mv = ev => { S.w[k] = Math.min(640, Math.max(240, w0 + (ev.clientX - sx) * (H.isRTL() ? -1 : 1))); layout(); };
        const up = () => { r.removeEventListener('pointermove', mv); r.removeEventListener('pointerup', up); document.body.classList.remove('vw-dragging'); };
        r.addEventListener('pointermove', mv); r.addEventListener('pointerup', up);
      });
      r.addEventListener('keydown', e => { const d = { ArrowLeft: -16, ArrowRight: 16 }[e.key]; if (!d) return; e.preventDefault(); S.w[k] = Math.min(640, Math.max(240, S.w[k] + d * (H.isRTL() ? -1 : 1))); layout(); });
    });
    renderPanels();
  }
  V.openSwitch = btn => Pop.open(btn, V.switchPanel());
  V.bootSplit = function (opts) {
    V.seedRealCard();
    const hash = location.hash.replace('#', '') || opts.open || '';
    const st = opts.states && opts.states[hash]; if (st) Object.assign(S, st);
    if (opts.before) opts.before(hash, V);
    GW.boot({ setup: () => buildSplit(), routes: opts.routes, open: opts.open });
  };
})();
