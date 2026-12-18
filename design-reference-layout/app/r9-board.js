/* gtmworks · round 9 · C10. Board join is observable.
   "Partner webinars" is a Company board that Mona runs. Karim (Contributor) isn't on it: he sees "Join board" and joins
   as a board Member. Nour (Viewer) isn't on it either: she gets no button, and reads it as an Observer. */
(function () {
  const GW = window.GW;
  if (!GW.boardStore || GW.boardStore.pw) return;
  const C = (id, t, extra) => { GW.cards[id] = Object.assign({ t }, extra || {}); return id; };
  GW.boardStore.pw = {
    name: 'Partner webinars',
    members: [{ id: 'mona', role: 'Admin' }, { id: 'omar', role: 'Admin' }],
    labels: ['green', 'yellow', 'orange', 'red', 'purple', 'blue'].map(h => ({ id: `pw-${h}`, n: '', c: `${h}-2` })),
    lists: [
      { id: 'pw-l1', n: 'Speakers', cards: [C('pw1', 'Ask Hany for two partner speakers'), C('pw2', 'Speaker briefing pack')] },
      { id: 'pw-l2', n: 'Promotion', cards: [C('pw3', 'Invite email to partners’ clients')] },
      { id: 'pw-l3', n: 'Live', cards: [] }
    ]
  };
  if (!GW.boards.plan.some(b => b.id === 'pw' || b.n === 'Partner webinars')) GW.boards.plan.push({ id: 'pw', n: 'Partner webinars', bg: 'g-ocean', vis: 'Company', act: 1 });
})();
