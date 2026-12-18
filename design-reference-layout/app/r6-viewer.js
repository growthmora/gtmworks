/* gtmworks · round 6 · B. The Viewer rule in one place.
   GW.mayWork(agent) decides; GW.viewerScope(fn) runs a page with every store of Agent work narrowed to the Agents the
   person works with: the Agents, the conversations (sidebar and All conversations), the Library, the Activity log,
   and ⌘K. Numbers filters its own rows with the same GW.mayWork. Members and above see everything, as before. */
(function () {
  const GW = window.GW, S = GW.screens, A = GW.acts;

  /* which Agent a line of the Activity log is about (none for people's own changes) */
  const logAgent = l => {
    if (/^agent:/.test(l[2])) return l[2].slice(6);
    if (/^agent:/.test(l[5])) return l[5].slice(6);
    if (/^routine:/.test(l[5])) { const r = (GW.routines || []).find(x => x.id === l[5].slice(8)); return r ? r.agent : null; }
    const a = GW.agents.find(x => l[4].includes(x.n));
    return a ? a.id : null;
  };
  GW.logAgent = logAgent;
  const ok = id => !id || GW.mayWork(id);
  GW.viewerOnly = () => GW.role === 'observer';

  GW.viewerScope = fn => function (...args) {
    if (!GW.viewerOnly()) return fn.apply(this, args);
    const saved = { agents: GW.agents, allConvos: GW.allConvos, library: GW.library, logLines: GW.logLines, convos: GW.convos, inbox: GW.inbox, tasks: GW.tasks };
    const mine = saved.agents.filter(a => GW.mayWork(a.id));
    GW.agents = mine;
    if (saved.allConvos) GW.allConvos = saved.allConvos.filter(c => ok(c.a));
    if (saved.library) GW.library = saved.library.filter(f => ok(f[2]));
    if (saved.logLines) { GW.agents = saved.agents; const lines = saved.logLines.filter(l => ok(logAgent(l))); GW.agents = mine; GW.logLines = lines; }
    GW.convos = saved.convos.filter(c => ok(c.a));
    GW.inbox = saved.inbox.filter(i => !GW.agent(i.who) || ok(i.who));
    GW.tasks = saved.tasks.filter(t => ok(t.a));
    try { return fn.apply(this, args); } finally { Object.assign(GW, saved); }
  };

  ['log', 'conversations', 'files', 'numbers', 'chats', 'search', 'inbox', 'kanban'].forEach(k => {
    const s = S[k]; if (!s) return;
    ['head', 'body', 'panel'].forEach(p => { if (typeof s[p] === 'function') s[p] = GW.viewerScope(s[p]); });
  });
  const P = GW.App.prototype; ['astrip', 'drawer'].forEach(k => { if (P[k]) P[k] = GW.viewerScope(P[k]); });
  if (GW.cmdkData) GW.cmdkData = GW.viewerScope(GW.cmdkData);
  if (GW.pops.cvRow) GW.pops.cvRow = GW.viewerScope(GW.pops.cvRow);

  /* B5: a Viewer archives or selects only the conversations they started */
  GW.ownConvo = c => (c.by || 'omar') === GW.me;
  ['cvArch', 'cvPick', 'cvDel', 'cvDelGo'].forEach(k => {
    const base = A[k]; if (!base) return;
    A[k] = (app, el, ...r) => { const c = (GW.allConvos || []).find(x => x.id === el.dataset.arg); if (c && !GW.ownConvo(c)) { app.toast('Only the person who started this conversation can change it.'); return; } return base(app, el, ...r); };
  });
})();
