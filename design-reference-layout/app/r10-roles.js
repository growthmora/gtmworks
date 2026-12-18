/* gtmworks · round 10 · A. One answer for a Viewer, and refusals that name the next step.
   The rule (GLOSSARY.md): a Viewer never starts or writes in a private conversation; she reads the Team chat. The dock,
   the conversation page, #/chat/<agent>, ⌘K and the seed agree (c10 is Karim's). A1: one refusal function picks the
   sentence that names the real next step. */
(function () {
  const GW = window.GW, P = GW.App.prototype, BI = GW.boardInfo, esc = GW.esc;
  GW.BUILD = 'round-10 final';

  /* who may join the board in view: a Contributor or above who isn't on it, while Company editing is on */
  GW.mayJoin = () => GW.atLeast('writer') && !(BI.members || []).some(m => m.id === GW.me) && !!(BI.settings || {}).companyEditing && !BI.closed;

  /* A1. one refusal function: closed board, Company Viewer, someone who can join, a board Observer */
  const baseRefusal = GW.refusal;
  GW.editRefusal = () => {
    if (BI.closed) return 'This board is closed. Nobody can change it until an Admin reopens it.';
    if (!GW.atLeast('writer')) return 'Viewers read here. A Contributor or above changes cards.';
    if (GW.mayJoin()) return 'Join the board to change it.';
    return 'An Admin can make you a member from Share.';
  };
  GW.refusal = k => k === 'editCards' ? GW.editRefusal() : baseRefusal(k);

  /* the sentence sits next to Join board, in the board head */
  const baseHead = GW.screens && GW.screens.plan && GW.screens.plan.head;
  if (baseHead) GW.screens.plan.head = function (...a) { const h = baseHead.apply(this, a);
    return typeof h === 'string' ? h.replace(/(<button class="btn btn-fill m-press" data-act="joinBoard")/, '<span class="r10-join-why t-12 muted">Join the board to change it.</span>$1') : h; };

  /* Lead's dock for a Viewer: the greeting ends at what Lead sees; the top-bar button says it opens Lead to read */
  const baseDock = P.dock;
  P.dock = function (...a) { const h = baseDock.apply(this, a); if (GW.atLeast('writer')) return h;
    return h.replace(/ Ask me to plan, sort or write anything here\./g, '').replace('A Viewer doesn’t start a conversation with an Agent; ask a Contributor or above.', 'A Viewer doesn’t start or write in a private conversation; a Contributor or above does.'); };
  const baseTop = P.topbar;
  if (baseTop) P.topbar = function (...a) { const h = baseTop.apply(this, a); if (GW.atLeast('writer') || typeof h !== 'string') return h;
    return h.replace('aria-label="Ask Lead about this page, Command J"', 'aria-label="Open Lead’s dock to read, Command J"').replace('<span>Ask Lead</span>', '<span>Lead</span>'); };
  /* the new-chat page (#/chat/<agent>) for a Viewer: no promise of a private conversation, one line saying the rule */
  const S = GW.screens, baseNc = S.newchat && S.newchat.body;
  if (baseNc) S.newchat.body = function (...a) { const h = baseNc.apply(this, a); if (GW.atLeast('writer')) return h;
    return h.replace(/A private conversation: only you and [^<.]+ write in it\.[^<]*/, 'Viewers read the Team chat.')
      .replace('Viewers read conversations; starting one needs a Contributor.', 'A Viewer doesn’t start or write in a private conversation. A Contributor or above does.'); };
})();
