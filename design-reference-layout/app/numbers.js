/* gtmworks · round 5 · Numbers: a real dashboard for a marketing team.
   Leads and what they cost, where they come from, what the content pipeline holds, what waits on you, and what the
   Agents did. One series per chart, one hue, numbers on hover and in a table view (dataviz rules). */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon, U = GW.u;
  const N = app => (app.mem.nb = app.mem.nb || { p: 7, line: 'all' });
  const L7 = [['Dec 11', 14, 9], ['Dec 12', 19, 12], ['Dec 13', 8, 5], ['Dec 14', 6, 4], ['Dec 15', 22, 15], ['Dec 16', 27, 18], ['Dec 17', 18, 11]];
  const L30 = [['Nov 18–24', 71, 44], ['Nov 25–Dec 1', 88, 57], ['Dec 2–8', 96, 63], ['Dec 9–15', 102, 66], ['Dec 16–17', 45, 29]];
  const CH = [['Meta ads', 58, 'Meta Ads'], ['Website form', 31, 'Webhook: website form'], ['Instagram DMs', 15, 'Meta Ads'], ['Google search', 9, 'Google Sheets'], ['Referral', 1, 'Google Sheets']];
  const fmt = n => n.toLocaleString('en-US');
  const bars = (rows, label, unit) => { const max = Math.max(...rows.map(r => r[1])); return `<figure class="st-chart" aria-label="${esc(label)}"><div class="nb-cols">${rows.map(r => `<div class="nb-col" tabindex="0" title="${esc(r[0])}: ${r[1]} ${unit}"><span class="nb-v">${r[1]}</span><span class="nb-b" style="--p:${Math.max(3, Math.round(r[1] / max * 100))}%"></span><span class="nb-x">${esc(r[0])}</span></div>`).join('')}</div></figure>`; };
  const hbars = (rows, unit) => { const max = Math.max(...rows.map(r => r[1])); return rows.map(r => `<div class="st-bar" tabindex="0" title="${esc(r[0])}: ${r[1]} ${unit}"><span class="st-bar-n">${esc(r[0])}</span><span class="st-bar-t"><span style="--p:${Math.round(r[1] / max * 100)}%"></span></span><span class="st-bar-v">${r[1]}</span></div>`).join(''); };
  const table = (head, rows) => `<details class="st-tableview"><summary class="t-12">See as a table</summary><table class="wtable st-table"><thead><tr>${head.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></details>`;

  S.numbers = {
    title: 'Numbers', noPanel: true, mtitle: () => 'Numbers',
    head: app => { const s = N(app); return `<div class="ph-left"><h1 class="ph-title">Numbers</h1><span class="muted t-12 ph-hide-m">Updated 10:45 AM from your apps</span></div><div class="ph-right">${U.seg('Period', [['7', 'Last 7 days'], ['30', 'Last 30 days']], String(s.p), 'nb.p')}</div>`; },
    body(app) {
      const s = N(app), rows = s.p === 7 ? L7 : L30, f = s.p === 7 ? 1 : 4.3, line = s.line;
      const lineF = line === 'all' ? 1 : line === 'courses' ? 0.62 : line === 'social' ? 0.28 : 0.1;
      const leads = Math.round(rows.reduce((n, r) => n + r[1], 0) * lineF), qual = Math.round(rows.reduce((n, r) => n + r[2], 0) * lineF), spend = Math.round(7460 * f * lineF), sales = Math.round(23 * f * lineF);
      const wait = [['Approve EGP 18,000 for Meta ads in January', 'ads', 'Waiting for your approval'], ['Final price line in the launch email', 'copy', 'Waiting for the team’s OK'], ['Sign in to Google Ads', 'ads', 'Waiting for your approval']].filter(r => GW.mayWork(r[1]));
      const funnel = GW.lists.map(l => [l.n, l.cards.length]);
      const agents = [['lead', 12, 1, 48], ['copy', 9, 0, 31], ['ads', 4, 1, 19], ['seo', 3, 0, 9]].filter(r => GW.mayWork(r[0])).map(r => [r[0], Math.round(r[1] * f), Math.round(r[2] * f), Math.round(r[3] * f)]);
      return `<div class="ag-page r5-page"><div class="ag-in r5-in nb">
        <div class="r5-bar"><div class="od-field">${U.sel('nb-line', 'Business line', [['all', 'Every line'], ['courses', 'Courses'], ['social', 'Social'], ['ads', 'Ads']], line, 'nb.line')}</div><span class="muted t-12 r5-bar-end">${icon('plug', 12)} From Meta Ads, Google Sheets and the website form. Google Ads waits for a sign-in. <button class="linkbtn" data-act="stOpen" data-arg="apps">See your apps</button></span></div>
        <div class="nb-tiles">${[['Leads', fmt(leads), `${qual} qualified`, '+18% on the period before'], ['Cost per lead', `EGP ${fmt(Math.round(spend / Math.max(1, leads)))}`, `EGP ${fmt(spend)} ad spend`, '−7% on the period before'], ['Course sales', fmt(sales), `EGP ${fmt(sales * 2100)}`, '+4 on the period before'], ['Published', fmt(Math.round(9 * f * lineF + 1)), 'posts, reels and emails', 'on plan: 1 late']].map(([n, v, sub, d]) => `<div class="nb-tile"><span class="muted t-12">${n}</span><span class="nb-big">${v}</span><span class="t-12 ink2">${sub}</span><span class="t-12 muted">${d}</span></div>`).join('')}</div>
        <div class="nb-grid">
          ${U.sec('Leads per day', bars(rows.map(r => [r[0], Math.round(r[1] * lineF)]), 'Leads per day', 'leads') + table(['Day', 'Leads', 'Qualified'], rows.map(r => [r[0], Math.round(r[1] * lineF), Math.round(r[2] * lineF)])) + `<p class="muted t-12">Source: Meta Ads and the website form · ${s.p === 7 ? 'Dec 11–17' : 'Nov 18–Dec 17'}</p>`, { icon: 'numbers' })}
          ${U.sec('By channel', hbars(CH.map(c => [c[0], Math.round(c[1] * f * lineF)]), 'leads') + table(['Channel', 'Leads', 'Read from'], CH.map(c => [c[0], Math.round(c[1] * f * lineF), c[2]])), { icon: 'share' })}
        </div>
        <div class="nb-grid">
          ${U.sec('Waiting on you', wait.map(([t, a, k]) => `<div class="ag-row">${GW.orb(a, 20)}<span class="grow">${esc(t)}<br><span class="muted t-12">${k}</span></span><button class="btn btn-sm m-press" data-act="nav" data-arg="inbox">Open</button></div>`).join(''), { icon: 'inbox', count: wait.length })}
          ${U.sec('Content pipeline', hbars(funnel, 'cards') + `<p class="muted t-12">Cards in each list of Content Calendar now. <button class="linkbtn" data-act="nav" data-arg="plan">Open the board</button></p>`, { icon: 'work' })}
        </div>
        ${U.sec('The Agents’ work', `<div class="nb-tiles is-small">${[['Tasks finished', agents.reduce((n, r) => n + r[1], 0)], ['Stopped or gave up', agents.reduce((n, r) => n + r[2], 0)], ['Runs and chats', agents.reduce((n, r) => n + r[3], 0)], ['Tokens · est. cost', `${s.p === 7 ? '2.7M' : '11.2M'} · $${s.p === 7 ? '10.51' : '43.10'}`]].map(([n, v]) => `<div class="nb-tile"><span class="muted t-12">${n}</span><span class="nb-mid">${v}</span></div>`).join('')}</div>${GW.atLeast('manager') ? `<button class="btn btn-sm m-press ag-start" data-act="stOpen" data-arg="usage">See usage</button>` : ''}`, { icon: 'bot' })}
        ${U.sec('What the agents did this week', `<ul class="ag-lines nb-week">${[['lead', 'Lead finished 12 tasks and ran “Morning plan” at least 7 times.'], ['copy', 'Copywriter finished 9 tasks. Its last run of “Newsletter draft” failed: folder not found.'], ['ads', 'Ads Analyst is blocked on “Connect the Google Ads account”.'], ['seo', 'SEO Writer gave up on one keyword brief: the search tool hit its limit.']].filter(r => GW.mayWork(r[0])).map(([a, t]) => `<li>${GW.orb(a, 16)} ${esc(t)} <button class="linkbtn" data-act="agOpen" data-arg="${a}">Open</button></li>`).join('')}</ul>`, { icon: 'history' })}
      </div></div>`;
    }
  };
  GW.r4on('nb', (app, key, val) => { N(app)[key] = key === 'p' ? +val : val; app.update('body', 'head'); });
})();
