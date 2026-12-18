/* gtmworks · round 3 · "View as": Administrator (Omar), Manager (Mona), Member (Karim), Observer (Nour).
   One permission table decides what each role sees; GW.guard stops any action a role may not take and says why. */
(function () {
  const GW = window.GW, BI = GW.boardInfo;
  if (!BI.members.some(m => m.id === 'nour')) BI.members.push({ id: 'nour', role: 'Observer' });

  GW.roles = {
    admin: { person: 'omar', n: 'Administrator', board: 'Admin' },
    manager: { person: 'mona', n: 'Manager', board: 'Member' },
    member: { person: 'karim', n: 'Member', board: 'Member' },
    observer: { person: 'nour', n: 'Observer', board: 'Observer' }
  };
  GW.role = 'admin';
  try { const r = localStorage.getItem('gw-role'); if (GW.roles[r]) GW.role = r; } catch (e) { /* storage blocked */ }
  GW.me = GW.roles[GW.role].person;

  /* what each role may do on the Content Calendar board */
  GW.can = k => {
    const r = GW.role, onBoard = (BI.members || []).find(m => m.id === GW.me), member = r !== 'observer' && (r === 'admin' || (!!onBoard && onBoard.role !== 'Observer')), s = BI.settings; /* round 9: membership of the board in view */
    switch (k) {
      case 'boardAdmin': return r === 'admin' || (r !== 'observer' && !!onBoard && onBoard.role === 'Admin');
      case 'aiAdmin': return r === 'admin';
      case 'editCards': return member && !BI.closed;
      case 'comment': return !BI.closed && (s.comment === 'nobody' ? false : s.comment === 'members' ? member : true);
      case 'invite': return r === 'admin' || (member && s.addMembers === 'all');
      case 'vote': return GW.powerups.voting && (member || (BI.voteWho === 'company'));
      case 'automation': return r === 'admin';
      case 'runButtons': return member;
      case 'powerups': return r === 'admin';
      default: return true;
    }
  };
  GW.refusal = k => ({ boardAdmin: 'Only a board Admin can change these settings.', automation: 'Only a board Admin can change Automation. You can see what runs and run buttons.', powerups: 'Only a board Admin can add, remove or set up Power-Ups.', editCards: BI.closed ? 'This board is closed. Nobody can change it until an Admin reopens it.' : 'You can only look at this board. An Admin can make you a member from Share.', comment: 'Only board members can comment on this board.', invite: 'Only a board Admin can add or remove members.' }[k] || 'You can’t do that on this board.');

  /* actions that need more than looking */
  const NEED = {};
  const put = (perm, list) => list.split(' ').forEach(a => { NEED[a] = perm; });
  put('boardAdmin', 'bmVis bmSet bmSwitch bmBg bmUpload bmPhotos cfNew cfSuggest cfMove cfEdit cfSave cfDelete cfFront opAdd opDel opMove bmTemplate tpCreate tpBuiltIn colToggle colMake bmClose bmReopen bmAskDelete bmDelete emReset removeMember renameBoard bmDescSave bmToggleWatchAdmin');
  put('editCards', 'toggleDone toggleDoneBig dueDone addCard addCardSave addList addListSave quickEdit qeSave qeAct renameList expandList lbToggle lbToggleRow lbSave lbDelete memToggle dpSave dpRemove clAdd clAiRun clAiAdd clDelete itemAddOpen itemAddSave itemEdit itemSave checkItem itemDueSave itemDueRemove itemAssignGo itemConvert itemMove itemDelete attFiles attLink attRecent attCover attEditGo attSave attDelete coverSet coverImg coverUpload coverSize coverAi stAdd stAddOwn stNudge stRotate stOff stUpload mvGo mgGo tplToggle ftGo archiveCard deleteCardGo restoreCard editDesc saveDesc joinCard joinCardPop askRun askAdd askImage lmAct lmLevel lmCopy lmMove lmMoveAll lmColour lmArchiveCards sortList setLimit tplUse tplNew fieldPick fieldCheck locPick locMap removeLocation bulkDo bmArm arRestore arRestoreSel arDelGo bmLabelNew bmLabelEdit createCard createList');
  put('runButtons', 'runButton runButtonPop');
  put('comment', 'postComment cmReply cmSave');
  put('invite', 'inviteGo');
  const POPS = { editCards: 'cardAdd checklistAdd members labels dates cover attach stickers moveCard cardTemplates create listMenu checklistDelete itemDue itemAssign itemMore attachMore fieldOptions location composerMore'.split(' ') };
  GW.NEED = NEED; GW.POPS_NEED = POPS;
  GW.guard = (app, el) => {
    const act = el.dataset.act;
    let need = NEED[act];
    if (act === 'pop' && POPS.editCards.includes(el.dataset.arg)) need = 'editCards';
    if (act === 'vote') need = 'vote';
    if (!need || GW.can(need)) return false;
    app.closePop(false);
    app.toast(need === 'vote' ? 'Only the people this board lets vote may vote.' : GW.refusal(need));
    return true;
  };

  /* the screen strip's "View as" switch */
  GW.viewAsStrip = () => `<span class="viewas-wrap"><span class="lbl-s">View as</span><span class="viewas" role="group" aria-label="View as">${Object.entries(GW.roles).map(([k, r]) => `<button data-role="${k}" aria-pressed="${GW.role === k}" title="${GW.people[r.person].n} · ${r.board} on this board">${r.n}<span class="va-who"> · ${GW.people[r.person].n}</span></button>`).join('')}</span></span>`;
  GW.setRole = r => {
    GW.role = r; GW.me = GW.roles[r].person;
    try { localStorage.setItem('gw-role', r); } catch (e) { /* memory only */ }
    const app = GW.app; app.closeAll();
    document.documentElement.dataset.role = r;
    app.render(); if (GW.phoneApp && GW.phoneApp.root.isConnected) GW.phoneApp.render();
    app.toast(`Viewing as ${GW.people[GW.me].n}, ${GW.roles[r].board} on this board.`);
  };
  document.documentElement.dataset.role = GW.role;
})();
