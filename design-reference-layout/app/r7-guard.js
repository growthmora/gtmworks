/* gtmworks · round 7 · A2. Guard the action, not the button.
   One table says which permission each action needs. Every action in it is wrapped inside GW.acts, so a click, a key,
   ⌘K, a drag, the right-click menu and a direct call all meet the same check and the same refusal. Controls the role
   can't use are drawn disabled with the reason. Loaded last, after every file has added its actions. */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, P = GW.App.prototype;
  const at = r => () => GW.atLeast(r);
  const C = k => () => GW.can(k);
  const RULE = {
    editCards: [C('editCards'), () => GW.refusal('editCards')],
    boardAdmin: [C('boardAdmin'), () => GW.refusal('boardAdmin')],
    automation: [C('automation'), () => GW.refusal('automation')],
    powerups: [C('powerups'), () => GW.refusal('powerups')],
    runButtons: [C('runButtons'), () => 'Only board members can run buttons.'],
    comment: [C('comment'), () => GW.refusal('comment')],
    invite: [C('invite'), () => GW.refusal('invite')],
    writer: [at('writer'), () => 'Viewers read here. This needs a Contributor or above.'],
    manager: [at('manager'), () => 'This needs a Manager or an Administrator.'],
    admin: [at('admin'), () => 'Only an Administrator can do this.'],
    own: [null, () => 'Only the person who started this conversation can do this.'],
    vote: [C('vote'), () => 'Only the people this board lets vote may vote.'],
    cmOwn: [null, () => 'Only the person who wrote this comment can change it. An Administrator may delete it.'],
    answer: [null, () => 'Only an Administrator or a Manager answers this. It waits on the person asked.'],
    join: [at('writer'), () => 'A Company Viewer stays an Observer on every board.']
  };
  const T = (GW.GUARDS = {});
  const put = (perm, list) => list.trim().split(/\s+/).forEach(a => { T[a] = perm; });
  Object.entries(GW.NEED || {}).forEach(([a, p]) => { T[a] = p; });
  put('editCards', 'leadSheet vwAddCard vwAddList vwDayAdd vwTlNew vwTlAdd vwMapAdd vwMapGo vwTileNew vwTileEdit vwTileSave vwTileDel vwPop calAdd calAddGo lvPreview lvApply bulkDo r7Paste r7Cut r7Repeat r7Redo r7KeyLabel r7KeyMember r7KeyDate r7KeyCover r7KeyVote r7KeyWatch r7KeyArchive r7KeyJoin bkMove bkCopy bkLabels bkArchive msgCard');
  put('automation', 'auToggle auEdit auNew auExample auLead auCopy auDelete auDeleteGo auNewButton auEditButton auBtnToggle auDelBtn auDelBtnGo auReady auSuggest auReportNew auReportRun auReportDel aeSave aeAdd aeRemove aeMove');
  put('runButtons', 'auRunNow auRunBoardBtn auRunFromPop auSortDaily');
  put('powerups', 'puToggleBoard puSet puHideVotes');
  put('invite', 'shInvite shLink shGuest shUninvite');
  put('writer', 'agChat agWake kAct kCompleteGo kUnarch kEndRun kEndRunGo kDelete kDeleteGo kAssignTo kReclaim kWaitPick kWaitRm kFileAdd kDescEdit kDescSave kComment kStart kPass kSendBack kArchiveDone kNudge kBoardForm kBoardSave kBoardImport kBoardDelete kBoardDeleteGo newTask ntSave setStatus kBulk kBulkSet kSel nbYes nbNo nbUndo newChat ncSend ncImport ncImportGo folderPick fpOpen projNewChat projRename projMove projColour projHide projDelete projDeleteGo ideaSave ideaGen hmCreate hmCreateGo hmAi hmAiGen hmAiCreate hmUseTpl cvImport cvImportGo msgBranch');
  put('manager', 'invSend invCancel agTake agTakeGo agFlag agFileAdd agFolderGo agStop agRollbackGo agCode memAdd memAddGo memEdit memSave memFlag memProv memProvTest skToggle skPin lrnRefine lrnLearn lrnUndo curRun curPause rtToggle rtRun rtSave rtDel rtDelGo rtNew rtSay rtBlue rtFlag tlConnect tlDisconnect tlSignIn tlRevoke tlModeGo tlDenyAdd tlDenyDel whAddGo whDel vaultAdd vaultDel safeFlag asSave asArchive qcAdd qcDel advFlip advAll pfImportGo pfClone gCompress gFlag');
  put('admin', 'coDelete coDeleteGo agPause tlStopAll agDel agDelGo agLookSet agLookReset memForget memReset memResetGo asDel asDelGo importBoard ibFile ibGo ibOpen hmExport hmGuestRm hmHandled hmCollDel hmReopen hmDelClosed');
  put('own', 'cpSend cpQueue cpUnqueue cpSteer cpRerun cpRetry cpUndo cpAllow cpRename cpRenameGo cpArchive cpDelete cpDeleteGo cpEdit cpEditSave cpQSteer cpQNext cpQEdit cpStop cpLive cpLiveSend cqPick cqSend cqSkip ctSignIn ctRate ctAgain ctSend csGoal csGoalClear csTodo csTodoAdd csStop cvArch cvPick cvDel cvDelGo cvArchPop');
  /* round 8 · A1. Guard by default: every action that is not on this short, named allowlist needs a permission.
     Unlisted actions need a Contributor or above ("writer"); the ones above that are named below. */
  const ALLOW = new Set(`
    abuseAgain abuseR acCancel acOpen actMore actTab adCancel addCardCancel addListCancel aeAdding aeCancel aeIcon aeStep aeTrigType agAll agCancel agDl agFolder agHop agLook agOpen agRollback agTab agWatch
    apClose apOpen arAll arDelCancel arDelOne arDelSel arOpen arSel arTab asCancel asListen attCancel attComment attDownload attDownloadPop auCancel auLog auMore auPage auVideo auWarn bmExport bmQr bmShare
    boardOpenArg btClose btIcon bulkClear callAgent cancelDesc cardFull clearFilter clearFmt closeCard closeModal closePopBtn closeTask cmCancel cmLink cmdk cmdkClear cmdkClose cmdkGo cmdkScope coCancel
    copyText cpBack cpBottom cpDetails cpEditCancel cpEar cpFloat cpJump cpKeep cpLiveMute cpRef cpShelfOpen ctArt ctSub cvAll cvCancel cvClear cvExport cvMore cvNewTab cvOpen cvSelect descFold dictate dock
    dockAgent dockFull dockMode dpDay dpMonth dpToggle drawer emojiGo emojiSuggestGo epCancel epLocal epOpen exportCard fAct fActOpen fAllLabels fCollapse fDone fDue fLabel fMatch fMe fMember fieldGo flGo
    flKind flPreview fmt fmtHelp fmtHelpPop fmtLine fmtLink fmtPop fpGo ftKeep gExport gMore helpContact helpGuide hermGo hideChecked histBack histFwd hmAiDiscard hmBg hmCard hmCat hmPage hubRead ibBack
    ibxFilter ideaKeep ideaWrite insertCmd itemAddCancel kArch kAss kBoardExport kBoardGo kBulkClear kClear kDescCancel kLanes kLineSet kLog kMob kOrchRead kRefresh kRefreshPop kScroll kSearch kTab knCancel
    knEdit knTheirs labelNames layoutToggle lbNames linkAdd lmRule lnCancel lnDel lnEdit loadEarlier locSearch logAll logOpen logPage lvCancel mbActive mbBoards mbCancel mbLeave mbOpen mcCancel mcOpen memCancel
    mentionGo mgPick mgPickClear mic msgCopy msgCopyT msgRead msgReadStop msgTap mvKeep myCards nav navArg nbInbox ncChip ncDetails ncDoc ncImpSrc ncNoProj ncPick ncReadyPick newTip noop ntFilter
    ntMore ntOpen olderComments openAutomation openBoardPanel openCard openCardFrom openOriginal openPowerUps openRun openTask openTaskId outLink pageBack pageList pbPref pfCancel pfExport pfExportTeam
    pfImport pfImportCancel phoneScreen photoMore photoRetry pop popBack popLevel popSwap popSwapBack popSwapMode printCard projAll projFold projIdea puBack puGoCalendar puGoFields puOpen puPage pvCancel
    pvCheck pvKey pvWait pwCancel pwOpen qeClose qrDownload qrToggle r5Chrome r5Clear r5CmdHome r5Try r5VaultCancel r7Copy r7Reconnect r7Retry rtCancel rtResult rtTry runBack runOpen scrollBoard setDensity
    settings settingsArg settingsGo shTab shVis shortcuts showDetails sideClearF sideNewTab sideOpen skWrite skWriteCancel slashGo srBoard srClear srOpen srPage srRun srWord stBackNav stBoard stClose stGo
    stGuard stNav stOpen styleGo taskFull tlManage toastArg toastBundle toggleComments togglePanel tpKeep uCancel uClearQ uSeg updHide updOpen updReload viewer vwFull vwMapCancel vwMore vwSet vwStep
    vwTileCancel vwTlStep vwTlToday vwToday vwZoom whCancel yvListen
    acctAdd acctAddGo acctBack acctOut acctOutGo acctPwGo acctSwitch acBoard acBoards acClear acDel acDelGo acFlag acOut acAsstDel abuseSend meCookie meCookies meData meFlag meLab mePrivacy meTokNew
    meTokRevoke pfPhoto pfPhotoDel pfPhotoSave pfSave helpSend srSave srDel srUse ntRead ntUnread ntAllRead ntGroupRead ntCardRead ntPrefs ntPush ntJoin watchCard watchCardPop starBoard hmStar hmHideTpl
    hmShowHome custMove custReset custShow sideCustomize sideReset sideSet sideAgent sideProjAgent sideRead sideReadAll ibxReadAll askDismiss attnHide clAiDismiss r6Ok bmToggle bellUnread lbColourBlind
    toggleAi toggleItem mbLeaveGo shLeave coSwitch r7AskAccess hmAsk acctOutAll r8CopyText ksProviders myHookNew myHookCancel myHookAdd myHookDel subNew subCancel emMailMe r10Why r10Load r10ShowAll r10PuPortal r10LinkPick`.trim().split(/\s+/));
  GW.ALLOW = ALLOW;
  Object.keys(A).forEach(a => { if (!T[a] && !ALLOW.has(a) && typeof A[a] === 'function') T[a] = 'writer'; });
  put('editCards', 'r9ListDrop btSave descImage descKeepMine descTakeTheirs photoUse lbColour lbAskDelete lbEdit');
  put('boardAdmin', 'calLink pbSet r7JoinYes r7JoinNo');
  put('admin', 'coFlag coLogo coLogoDel coSave adData adDataGo adInstall adRemove adUpd mbExt mbRemove mbRemoveGo mbRoleGo mbAgent mbAsstDel enPair enRun snapNew r5Update pbExport pbExpAtt lnAdd lnDelGo lnDone kyGive kyRm');
  put('manager', 'asPers apConn apDisc agDone agChrome mbInv mbInvGo mbInvDel mbInvCancel mbJoin hubInst hubRm hubUpd skSave skSteps rtEdit rtSuggest rtSuggestNo mcAdd mcTest epAdd epDel whAdd whTest pvAdd pvAddGo pvKeyGo pvMove pvOff pvRm pvRmGo pvStt pvCont r5AppKeys r5AppRm r5AppSign r5Hook r5HookAdd r5Name r5RmMissing r5Safe r5SafeAdd r5SttRm r5Traj r5VaultGo r5Wake voFlag knSave tlMode subAdd subRm');
  put('vote', 'vote');
  put('comment', 'react reactQuick');
  put('cmOwn', 'cmEdit cmDeleteGo');
  put('answer', 'approve decline nbYes nbNo nbUndo ksWait');
  put('join', 'joinBoard');
  put('own', 'sideRename sideRenameGo sideArchive sidePin cpPlanOk cpPlanOff');
  /* who owns the conversation an action points at */
  const convoOf = (app, el, act) => { if (/^side/.test(act || '')) { const sc = (GW.convos || []).find(c => c.id === (app.mem && app.mem.sideCv)); return sc && GW.convoOf(sc); }
    const id = (el && el.dataset && el.dataset.arg) || ''; return (GW.allConvos || []).find(c => c.id === id) || (GW.allConvos || []).find(c => c.id === app.s.convo); };
  /* the comment an action points at, and the Inbox item or Numbers step an answer points at */
  const commentOf = (app, el) => { const id = el && el.dataset && (el.dataset.arg || el.dataset.cm); const d = app.s.card && GW.card && GW.card.d(app.s.card); return d && (d.comments || []).find(c => c.id === id); };
  const askOf = (act, el) => { const k = el && el.dataset && el.dataset.arg; return /^nb/.test(act) ? GW.NB_ASK && GW.NB_ASK[k] : (GW.inbox || []).find(i => i.id === k); };
  GW.allowed = (act, app, el) => { const p = T[act]; if (!p) return true; app = app || GW.app;
    if (p === 'own') { const c = convoOf(app, el, act); return GW.atLeast('writer') && (!c || GW.ownConvo(c)); } /* round 10: a Viewer never writes in a private conversation */
    if (p === 'cmOwn') { const cm = commentOf(app, el); if (!cm) return act === 'cmEdit' ? false : true; return !cm.agent && (cm.who === GW.me || (act === 'cmDeleteGo' && GW.atLeast('admin'))); }
    if (p === 'answer') { const it = askOf(act, el); return !!it && GW.mayAnswer(it); }
    return RULE[p][0](); };
  GW.whyNot = act => RULE[T[act]] ? RULE[T[act]][1]() : '';
  GW.refused = GW.refused || [];
  const refuse = (app, act) => { GW.refused.push(act); try { app.closePop(false); } catch (e) { /* no pop */ } app.toast(GW.whyNot(act)); return false; };
  Object.keys(T).forEach(act => { const base = A[act]; if (typeof base !== 'function' || base._guarded) return;
    const g = function (app, el, ...r) { if (!GW.allowed(act, app, el)) return refuse(app || GW.app, act); return base.call(this, app, el, ...r); }; g._guarded = true; A[act] = g; });
  /* a popover that edits cards refuses too, however it was opened */
  const baseOpen = P.openPop;
  P.openPop = function (kind, anchor, arg) { if ((GW.POPS_NEED.editCards || []).includes(kind) && !GW.can('editCards')) { this.toast(GW.refusal('editCards')); GW.refused.push('pop:' + kind); return; } if (kind === 'share' && false) return; return baseOpen.call(this, kind, anchor, arg); };
  /* dragging a card, a Kanban task by keys, the Plan keys that change cards */
  if (GW.board && GW.board.start) { const bs = GW.board.start; GW.board.start = function (app, ...r) { if (!GW.can('editCards')) { GW.refused.push('drag'); if (!this._told) { app.toast(GW.refusal('editCards')); this._told = true; setTimeout(() => { this._told = false; }, 1500); } return; } return bs.call(this, app, ...r); }; }
  /* Plan keys that change a card go through the same check (moving with , . < > does not pass through GW.acts) */
  const pk = S.plan.key; S.plan.key = (app, e) => { if (!GW.can('editCards') && !e.ctrlKey && !e.metaKey && [',', '.', '<', '>'].includes(e.key)) { GW.refused.push('planKey'); app.toast(GW.refusal('editCards')); return true; } return pk(app, e); };
  const kk = S.kanban.key; S.kanban.key = (app, e) => { if (!GW.atLeast('writer') && e.shiftKey && /Arrow/.test(e.key)) { GW.refused.push('kanbanKey'); app.toast(RULE.writer[1]()); return true; } return kk(app, e); };

  /* controls the role can't use are drawn disabled, with the reason */
  const mark = root => { if (!root) return; root.querySelectorAll('[data-act]').forEach(el => { const act = el.dataset.act, popNeed = act === 'pop' && (GW.POPS_NEED.editCards || []).includes(el.dataset.arg); const ok = popNeed ? GW.can('editCards') : GW.allowed(act, GW.app, el);
    if (!ok && !el.classList.contains('r7-off')) { el.classList.add('r7-off'); el.setAttribute('aria-disabled', 'true'); el.title = popNeed ? GW.refusal('editCards') : GW.whyNot(act); if ('disabled' in el && el.tagName !== 'DIV' && el.tagName !== 'ARTICLE') el.disabled = true; } }); };
  GW.markOff = mark;
  const baseAfter = P.afterRender;
  P.afterRender = function (partial) { baseAfter.call(this, partial); mark(this.root.querySelector('.shell') || this.root); };
  const basePop = P.openPop;
  P.openPop = function (...a) { const r = basePop.apply(this, a); if (this.pop && this.pop.el) mark(this.pop.el); return r; };
  const baseModal = P.openModal;
  P.openModal = function (...a) { const r = baseModal.apply(this, a); if (this.modal && this.modal.wrap) mark(this.modal.wrap); return r; };
})();
