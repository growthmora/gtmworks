/* gtmworks Plan board · Part D: Automation (rules, scheduled, due date, card buttons, board buttons, app automations,
   suggestions, reports, activity) as a panel over the board, and Power-Ups (board popover + directory).
   Part D ADDS this file. Sentences follow Trello's automation wording; Arabic as the team says it. */
(function () {
  const GW = window.GW, t = GW.t, esc = GW.esc, icon = GW.icon, Pop = GW.Pop, H = GW.HREF, D = GW.D;
  const S = window.GWStrings.S;
  const add = o => { for (const k in o) if (!(k in S)) S[k] = o[k]; };
  const ar = () => GW.isAr();
  const L = p => (Array.isArray(p) ? (ar() ? p[1] : p[0]) : p);

  add({
    auTitle: ['Automation', 'الأتمتة'], auAutomations: ['Automations', 'الأتمتة'], auRules: ['Rules', 'القواعد'], auScheduled: ['Scheduled', 'المجدولة'], auDue: ['Due date', 'بالميعاد'],
    auCustomBtns: ['Custom buttons', 'زراير مخصوصة'], auCardBtns: ['Card buttons', 'زراير الكارت'], auBoardBtns: ['Board buttons', 'زراير البورد'], auAppAuto: ['App automations', 'أتمتة التطبيقات'],
    auViewApps: ['View apps', 'شوف التطبيقات'], auMore: ['More', 'أكتر'], auSuggestions: ['Suggestions', 'اقتراحات'], auReports: ['Reports', 'التقارير'], auActivity: ['Activity', 'النشاط'],
    auFeedback: ['Send feedback', 'ابعت رأيك'], auCreate: ['Create automation', 'اعمل أتمتة'], auCreateBtn: ['Create button', 'اعمل زرار'], auClose: ['Close automation', 'اقفل الأتمتة'],
    auRulesH: ['Rules are simple: when one thing happens, another thing happens automatically', 'القواعد بسيطة: لما حاجة تحصل، حاجة تانية تحصل لوحدها'], auExamples: ['Examples', 'أمثلة'],
    auEx1: ['When a <b>card is created in list</b> "To Do" by me, <b>add the</b> "Steps" <b>checklist</b>.', 'لما <b>كارت يتعمل في لستة</b> «To Do» بواسطتي، <b>ضيف الـ checklist</b> «Steps».'],
    auEx2: ['When a <b>card is moved to list</b> "Done" by anyone, <b>mark the due date as complete</b> and <b>remove all members</b> from the card.', 'لما <b>كارت يتنقل للستة</b> «Done» بواسطة أي حد، <b>علّم الميعاد إنه خلص</b> و<b>شيل كل الأعضاء</b> من الكارت.'],
    auEx3: ['When a <b>checklist is completed</b> in a card, <b>move the card</b> to the top of list "Ready for review".', 'لما <b>checklist يخلص</b> في كارت، <b>انقل الكارت</b> لأول لستة «Ready for review».'],
    auVideoCap: ['How to create board automations', 'إزاي تعمل أتمتة للبورد'], auVideoNote: ['Watch a 65-second overview of rules', 'اتفرج على شرح القواعد في 65 ثانية'], auVideoFlag: ['The overview video plays in a new tab.', 'الفيديو هيشتغل في تاب جديد.'],
    auSchedH: ['Scheduled commands run on a calendar, at the time you choose', 'الأوامر المجدولة بتشتغل على حسب الكالندر، في الوقت اللي تختاره'],
    auSchEx1: ['<b>Every Monday</b> at 9:00 am, <b>sort list</b> "Ideas" <b>by due date</b>.', '<b>كل اتنين</b> الساعة 9 الصبح، <b>رتّب لستة</b> «Ideas» <b>بالميعاد</b>.'], auSchEx2: ['<b>On the 1st of every month</b>, <b>create a card</b> "Monthly report" in list "Ideas".', '<b>أول كل شهر</b>، <b>اعمل كارت</b> «Monthly report» في لستة «Ideas».'],
    auDueH: ['Due date commands run before or after a card is due', 'أوامر الميعاد بتشتغل قبل ميعاد الكارت أو بعده'],
    auDueEx1: ['<b>1 day before</b> a card is due, <b>post comment</b> "@card due tomorrow".', '<b>قبل الميعاد بيوم</b>، <b>اكتب كومنت</b> «@card ميعاده بكرة».'], auDueEx2: ['<b>On the day</b> a card is due, <b>move the card</b> to the top of list "Review".', '<b>يوم الميعاد</b>، <b>انقل الكارت</b> لأول لستة «Review».'],
    auCardBtnH: ['Card buttons appear on the back of every card on this board', 'زراير الكارت بتظهر جوه كل كارت في البورد ده'], auCardBtnP: ['Each button runs its list of actions on the card when someone clicks it.', 'كل زرار بيعمل الخطوات بتاعته على الكارت لما حد يدوس عليه.'],
    auBoardBtnH: ['Board buttons appear at the top of the board', 'زراير البورد بتظهر فوق البورد'], auBoardBtnP: ['Each button runs its actions on the board, its lists or its cards.', 'كل زرار بيعمل الخطوات بتاعته على البورد أو اللستات أو الكروت.'],
    auAppsH: ['App automations', 'أتمتة التطبيقات'], auAppsP: ['Power-Ups can add their own triggers and actions to Automation.', 'الـ Power-Ups ممكن تضيف أسباب وخطوات خاصة بيها للأتمتة.'], auNoApps: ['No Power-Ups with automations are enabled on this board.', 'مفيش Power-Ups فيها أتمتة شغالة على البورد ده.'],
    auBrowsePU: ['Browse Power-Ups', 'شوف الـ Power-Ups'], auSuggH: ['Suggested automations', 'أتمتة مقترحة'], auSuggP: ['Based on how this board is used.', 'على حسب استخدام البورد ده.'], auAdd: ['Add', 'ضيف'], auAdded: ['Added', 'اتضافت'],
    auReportsH: ['Email reports', 'تقارير بالإيميل'], auReportsP: ['Send a regular summary of this board to yourself or your team.', 'ابعت ملخص للبورد ده كل فترة ليك أو لفريقك.'],
    auRepSnap: ['Board snapshot', 'لقطة للبورد'], auRepSnapP: ['Every list with its cards.', 'كل لستة بكروتها.'], auRepDue: ['Due soon', 'ميعادها قرّب'], auRepDueP: ['Cards due in the next week.', 'الكروت اللي ميعادها الأسبوع الجاي.'],
    auRepMine: ['My cards', 'كروتي'], auRepMineP: ['Cards you are a member of.', 'الكروت اللي إنت عضو فيها.'], auRepOver: ['Overdue', 'متأخرة'], auRepOverP: ['Cards past their due date.', 'الكروت اللي ميعادها عدّى.'],
    auCreateReport: ['Create report', 'اعمل تقرير'], auSend: ['Send', 'ابعت'], auEvery: ['every', 'كل'], auTo: ['to', 'لـ'], auReportSaved: ['Report scheduled: {x}', 'التقرير اتجدول: {x}'],
    auDaily: ['day', 'يوم'], auWeekly: ['week', 'أسبوع'], auMonthly: ['month', 'شهر'], auMe: ['me', 'أنا'], auBoardMembers: ['all board members', 'كل أعضاء البورد'],
    auActH: ['Automation activity', 'نشاط الأتمتة'], auQuota: ['{n} command runs this month', 'اتشغّل {n} أمر الشهر ده'],
    auNoRuns: ['No automations have run yet.', 'لسه مفيش أتمتة اشتغلت.'], auRan: ['ran {x}', 'شغّل {x}'], auSavedRule: ['saved {x}', 'حفظ {x}'],
    auCreateRule: ['Create a Rule', 'اعمل قاعدة'], auCreateSched: ['Create a Scheduled Command', 'اعمل أمر مجدول'], auCreateDue: ['Create a Due Date Command', 'اعمل أمر بالميعاد'],
    auCreateCardBtn: ['Create a Card Button', 'اعمل زرار للكارت'], auCreateBoardBtn: ['Create a Board Button', 'اعمل زرار للبورد'], auEditRule: ['Edit Rule', 'عدّل القاعدة'],
    auWatch: ['Watch video overview', 'اتفرج على الشرح'], auSelTrigger: ['Select Trigger', 'اختار السبب'], auAddTrigger: ['Add Trigger', 'ضيف سبب'], auSelAction: ['Select Action', 'اختار الخطوة'], auAddAction: ['Add Action', 'ضيف خطوة'],
    auReview: ['Review and save', 'راجع واحفظ'], auTriggerInfo: ['A rule has one trigger and one or more actions.', 'القاعدة ليها سبب واحد وخطوة أو أكتر.'], auAddToRule: ['Add this to the rule', 'ضيف ده للقاعدة'],
    auRemoveStep: ['Remove', 'شيل'], auRuleSaved: ['Rule saved', 'القاعدة اتحفظت'], auBtnSaved: ['Button saved: {x}', 'الزرار اتحفظ: {x}'], auBtnName: ['Button name', 'اسم الزرار'], auBtnIcon: ['Icon', 'الأيقونة'],
    auCloseCard: ['Close the card after running', 'اقفل الكارت بعد ما يخلص'], auNameReq: ['Give the button a name', 'اكتب اسم للزرار'], auEnable: ['Enabled', 'شغالة'], auEditL: ['Edit', 'عدّل'], auCopyL: ['Copy', 'انسخ'],
    auDeleteL: ['Delete', 'امسح'], auLogL: ['Log', 'السجل'], auRunL: ['Run', 'شغّل'], auBy: ['Created by {x}', 'عملها {x}'], auDeleted: ['Deleted', 'اتمسحت'], auCopied: ['Copied', 'اتنسخت'],
    auEmptyCard: ['There are no card buttons on this board yet.', 'لسه مفيش زراير كارت في البورد ده.'], auEmptyBoard: ['There are no board buttons on this board yet.', 'لسه مفيش زراير بورد في البورد ده.'],
    auNoLog: ['This automation hasn’t run yet.', 'الأتمتة دي لسه مشتغلتش.'], auRanBtn: ['Ran “{x}”', 'اشتغل «{x}»'], auFeedbackH: ['Send feedback', 'ابعت رأيك'], auFeedbackL: ['What should Automation do better?', 'الأتمتة تتحسن في إيه؟'],
    auFeedbackSent: ['Thanks, your feedback was sent.', 'شكرًا، رأيك وصل.'],
    /* categories */
    cMove: ['Card move', 'نقل الكارت'], cChanges: ['Card changes', 'تغيير الكارت'], cDates: ['Dates', 'المواعيد'], cChecklists: ['Checklists', 'الـ checklists'], cContent: ['Card content', 'محتوى الكارت'], cFields: ['Fields', 'الحقول'],
    cDaily: ['Daily', 'كل يوم'], cWeekly: ['Weekly', 'كل أسبوع'], cMonthly: ['Monthly', 'كل شهر'], cYearly: ['Yearly', 'كل سنة'], cDue: ['Due date', 'الميعاد'],
    aMove: ['Move', 'نقل'], aAddRemove: ['Add / Remove', 'ضيف / شيل'], aDates: ['Dates', 'المواعيد'], aChecklist: ['Checklist', 'Checklist'], aMembers: ['Members', 'الأعضاء'], aContent: ['Content', 'المحتوى'], aSort: ['Sort', 'ترتيب'], aFields: ['Fields', 'الحقول'], aCards: ['Cards', 'الكروت'],
    /* Power-Ups */
    puPopP: ['Bring additional features to your boards and integrate apps like Google Drive, Slack, and more.', 'ضيف مميزات زيادة للبوردات واربطها بتطبيقات زي Google Drive وSlack وغيرهم.'], puAdd: ['Add Power-Ups', 'ضيف Power-Ups'],
    puEnabledH: ['Enabled Power-Ups', 'الـ Power-Ups الشغالة'], puDirTitle: ['Power-Ups', 'Power-Ups'], puSearch: ['Search Power-Ups', 'دوّر على Power-Up'], puFeatured: ['Featured Power-Ups', 'Power-Ups مميزة'],
    puFeaturedP: ['Power-Ups turn your board into a living application.', 'الـ Power-Ups بتخلي البورد تطبيق شغال.'], puCats: ['Categories', 'التصنيفات'], puMadeBy: ['Made by gtmworks', 'من gtmworks'], puEnabledNav: ['Enabled', 'الشغالة'],
    puCustom: ['Custom Power-Ups', 'Power-Ups مخصوصة'], puBy: ['by {x}', 'من {x}'], puAddBtn: ['Add', 'ضيف'], puRemoveBtn: ['Remove', 'شيل'], puSettings: ['Settings', 'الإعدادات'], puDisable: ['Disable Power-Up', 'اقفل الـ Power-Up'],
    puEnabledFlag: ['{x} is now enabled on this board', '{x} اشتغل على البورد ده'], puDisabledFlag: ['{x} was disabled', '{x} اتقفل'], puNoneEnabled: ['No Power-Ups are enabled on this board yet.', 'لسه مفيش Power-Ups شغالة على البورد ده.'],
    puNoMatch: ['No Power-Ups match “{x}”', 'مفيش Power-Ups فيها «{x}»'], puOverview: ['Overview', 'نظرة عامة'], puBackDir: ['Back to the directory', 'ارجع للقايمة'], puBoardsUsing: ['Used by many boards', 'بورد كتير بتستخدمه'],
    puAgingMode: ['Aging mode', 'شكل القِدم'], puAgingReg: ['Regular mode: cards become more transparent as they age.', 'عادي: الكروت بتبهت كل ما تقدم.'], puAgingPirate: ['Pirate mode: cards crack and tear as they age.', 'قراصنة: الكروت بتتشقق وتتقطع كل ما تقدم.'],
    puVotesFrom: ['Allow votes from', 'مين يقدر يصوّت'], puVotesMembers: ['Board members', 'أعضاء البورد'], puVotesWs: ['Workspace members', 'أعضاء مساحة العمل'], puHideVotes: ['Hide vote counts until you vote', 'اخفي عدد الأصوات لحد ما تصوّت'],
    puCfManage: ['Manage fields from the board menu’s Custom Fields.', 'ظبّط الحقول من Custom Fields في قايمة البورد.'], puListLimit: ['Set a limit on each list from its menu.', 'حط حد لكل لستة من القايمة بتاعتها.'],
    puCalSync: ['Calendar sync link', 'لينك مزامنة الكالندر'], puConnected: ['Connect your account in the window that opens.', 'اربط حسابك في النافذة اللي هتفتح.'], puSaved: ['Power-Up settings saved', 'إعدادات الـ Power-Up اتحفظت'],
    puCatAnalytics: ['Analytics & reporting', 'تحليلات وتقارير'], puCatAutomation: ['Automation', 'أتمتة'], puCatBoard: ['Board utilities', 'أدوات البورد'], puCatComm: ['Communication & collaboration', 'تواصل وتعاون'],
    puCatDev: ['Developer tools', 'أدوات المطورين'], puCatFiles: ['File management', 'إدارة الملفات'], puCatHr: ['HR & operations', 'موارد بشرية وتشغيل'], puCatIt: ['IT & project management', 'تقنية وإدارة مشاريع'],
    puCatMkt: ['Marketing & social media', 'تسويق وسوشيال ميديا'], puCatProduct: ['Product & design', 'منتج وتصميم'], puCatSales: ['Sales & support', 'مبيعات ودعم']
  });

  /* ───────── sentence building blocks ───────── */
  const W = (en, ar_) => ({ w: [en, ar_] });
  const F = (id, opts) => ({ f: id, opts });
  const T = (id, def, num) => ({ t: id, def, num });
  const LISTS = () => GW.data.lists.map(l => [l.name, l.name, l.name]);
  const LABELS = () => GW.data.labels.map(l => [l.name, l.name, l.name]);
  const BY = [['me', 'me', 'أنا'], ['anyone', 'anyone', 'أي حد'], ['anyone except me', 'anyone except me', 'أي حد غيري']];
  const WHO = () => [['me', 'me', 'أنا']].concat(GW.data.members.filter(m => !m.me).map(m => ['@' + m.user, m.name, m.name]));
  const TIMES = [['9:00 am', '9:00 am', '9:00 ص'], ['12:00 pm', '12:00 pm', '12:00 م'], ['5:00 pm', '5:00 pm', '5:00 م']];
  const DOWS = [['Monday', 'Monday', 'اتنين'], ['Tuesday', 'Tuesday', 'تلات'], ['Wednesday', 'Wednesday', 'أربع'], ['Thursday', 'Thursday', 'خميس'], ['Friday', 'Friday', 'جمعة'], ['Saturday', 'Saturday', 'سبت'], ['Sunday', 'Sunday', 'حد']];
  const UNIT = [['days', 'days', 'يوم'], ['hours', 'hours', 'ساعة'], ['weeks', 'weeks', 'أسبوع']];
  const ADDREM = [['added to', 'added to', 'يتضاف على'], ['removed from', 'removed from', 'يتشال من']];
  const POS = [['top', 'top', 'لأول'], ['bottom', 'bottom', 'لآخر']];
  const CF = [['Platform', 'Platform', 'Platform'], ['Publish date', 'Publish date', 'Publish date']];
  const SORTK = [['due date', 'due date', 'الميعاد'], ['card name', 'card name', 'اسم الكارت'], ['date created', 'date created', 'تاريخ العمل']];

  const TRIG = {
    rule: [
      ['move', 'arrowRight', 'cMove', [
        [W('when a card is', 'لما كارت'), F('act', [['added to', 'added to', 'يتضاف لـ'], ['created in', 'created in', 'يتعمل في'], ['moved into', 'moved into', 'يتنقل لـ'], ['moved out of', 'moved out of', 'يتنقل من'], ['archived from', 'archived from', 'يتأرشف من']]), W('list', 'لستة'), F('list', LISTS), W('by', 'بواسطة'), F('by', BY)],
        [W('when a list is', 'لما لستة'), F('lact', [['created', 'created', 'تتعمل'], ['renamed', 'renamed', 'يتغير اسمها'], ['archived', 'archived', 'تتأرشف']]), W('by', 'بواسطة'), F('by', BY)],
        [W('when a card is moved to the', 'لما كارت يتنقل'), F('pos', POS), W('of list', 'لستة'), F('list', LISTS)]]],
      ['changes', 'tag', 'cChanges', [
        [W('when a card is', 'لما كارت'), F('st', [['marked as complete', 'marked as complete', 'يتعلّم إنه خلص'], ['marked as incomplete', 'marked as incomplete', 'يتعلّم إنه مخلصش']]), W('by', 'بواسطة'), F('by', BY)],
        [W('when the', 'لما الـ label'), F('label', LABELS), W('label is', ''), F('la', ADDREM), W('a card by', 'كارت بواسطة'), F('by', BY)],
        [W('when', 'لما'), F('who', WHO), W('is', ''), F('ma', ADDREM), W('a card by', 'كارت بواسطة'), F('by', BY)],
        [W('when an attachment is added to a card by', 'لما مرفق يتضاف على كارت بواسطة'), F('by', BY)]]],
      ['dates', 'clock', 'cDates', [
        [W('when a card is due', 'لما ميعاد كارت يبقى'), F('when', [['in', 'in', 'بعد'], ['more than', 'more than', 'بعد أكتر من'], ['less than', 'less than', 'بعد أقل من']]), T('n', '1', true), F('unit', UNIT)],
        [W('when a due date is', 'لما ميعاد'), F('dd', [['set', 'set', 'يتحط'], ['removed', 'removed', 'يتشال'], ['marked complete', 'marked complete', 'يتعلّم إنه خلص']]), W('on a card by', 'على كارت بواسطة'), F('by', BY)],
        [W('when a start date is set on a card by', 'لما ميعاد بداية يتحط على كارت بواسطة'), F('by', BY)]]],
      ['checklists', 'checkSq', 'cChecklists', [
        [W('when', 'لما'), F('cl', [['a checklist', 'a checklist', 'checklist'], ['the checklist "Production steps"', 'the checklist "Production steps"', 'الـ checklist «Production steps»']]), W('is', ''), F('ca', [['added to', 'added to', 'يتضاف على'], ['removed from', 'removed from', 'يتشال من'], ['completed in', 'completed in', 'يخلص في']]), W('a card by', 'كارت بواسطة'), F('by', BY)],
        [W('when an item is', 'لما بند'), F('ia', [['checked', 'checked', 'يتعلّم عليه'], ['unchecked', 'unchecked', 'تتشال العلامة منه'], ['added to', 'added to', 'يتضاف لـ']]), W('a checklist by', 'checklist بواسطة'), F('by', BY)]]],
      ['content', 'comment', 'cContent', [
        [W('when a comment containing', 'لما كومنت فيه'), T('txt', 'approved'), W('is posted to a card by', 'يتكتب على كارت بواسطة'), F('by', BY)],
        [W('when a card with the name', 'لما كارت اسمه فيه'), T('txt', 'ريل'), W('is', ''), F('ca2', [['added to', 'added to', 'يتضاف لـ'], ['created in', 'created in', 'يتعمل في']]), W('the board by', 'البورد بواسطة'), F('by', BY)]]],
      ['fields', 'textField', 'cFields', [
        [W('when custom field', 'لما الحقل'), F('cf', CF), W('is', ''), F('cs', [['set', 'set', 'يتحط'], ['cleared', 'cleared', 'يتمسح']]), W('on a card by', 'على كارت بواسطة'), F('by', BY)]]]
    ],
    scheduled: [
      ['daily', 'calendar', 'cDaily', [[W('every day at', 'كل يوم الساعة'), F('time', TIMES)]]],
      ['weekly', 'calendar', 'cWeekly', [[W('every', 'كل'), F('dow', DOWS), W('at', 'الساعة'), F('time', TIMES)]]],
      ['monthly', 'calendar', 'cMonthly', [[W('on the', 'يوم'), F('dom', [['1st', '1st', '1'], ['15th', '15th', '15'], ['last day', 'last day', 'آخر يوم']]), W('of every month at', 'من كل شهر الساعة'), F('time', TIMES)]]],
      ['yearly', 'calendar', 'cYearly', [[W('every year on', 'كل سنة يوم'), F('doy', [['January 1', 'January 1', '1 يناير'], ['July 1', 'July 1', '1 يوليو']]), W('at', 'الساعة'), F('time', TIMES)]]]
    ],
    due: [
      ['due', 'dueClock', 'cDue', [
        [F('n2', [['1', '1', '1'], ['2', '2', '2'], ['3', '3', '3'], ['7', '7', '7']]), F('unit', UNIT), F('ba', [['before', 'before', 'قبل'], ['after', 'after', 'بعد']]), W('a card is due', 'ميعاد الكارت')],
        [W('on the day a card is due, at', 'يوم ميعاد الكارت، الساعة'), F('time', TIMES)],
        [W('when a card is marked complete before it is due', 'لما الكارت يتعلّم إنه خلص قبل ميعاده')]]]
    ]
  };
  const ACT = [
    ['move', 'arrowRight', 'aMove', [
      [F('mv', [['move', 'move', 'انقل'], ['copy', 'copy', 'انسخ']]), W('the card to the', 'الكارت'), F('pos', POS), W('of list', 'لستة'), F('list', LISTS)],
      [W('move the card to the', 'انقل الكارت'), F('pos', POS), W('of the list', 'اللستة')],
      [F('arch', [['archive', 'archive', 'ودّي للأرشيف'], ['unarchive', 'unarchive', 'رجّع من الأرشيف']]), W('the card', 'الكارت')]]],
    ['addremove', 'plus', 'aAddRemove', [
      [F('ar', [['add', 'add', 'ضيف'], ['remove', 'remove', 'شيل']]), W('the', 'الـ label'), F('label', LABELS), W('label on the card', 'على الكارت')],
      [W('remove all the labels from the card', 'شيل كل الـ labels من الكارت')],
      [W('add the checklist', 'ضيف الـ checklist'), T('txt', 'Production steps'), W('to the card', 'على الكارت')]]],
    ['dates', 'clock', 'aDates', [
      [W('set due', 'حط الميعاد'), F('when', [['in', 'in', 'بعد'], ['now', 'now', 'دلوقتي']]), T('n', '1', true), F('unit', [['days', 'days', 'يوم'], ['working days', 'working days', 'يوم شغل'], ['weeks', 'weeks', 'أسبوع']])],
      [W('mark the due date as', 'علّم الميعاد إنه'), F('dc', [['complete', 'complete', 'خلص'], ['incomplete', 'incomplete', 'مخلصش']])],
      [W('remove the due date from the card', 'شيل الميعاد من الكارت')]]],
    ['checklist', 'checkSq', 'aChecklist', [
      [F('ck', [['check', 'check', 'علّم على'], ['uncheck', 'uncheck', 'شيل العلامة من']]), W('item', 'البند'), T('txt', 'Write caption'), W('in checklist', 'في الـ checklist'), T('txt2', 'Production steps')],
      [W('check all the items in all the checklists on the card', 'علّم على كل البنود في كل الـ checklists اللي في الكارت')]]],
    ['members', 'people', 'aMembers', [
      [F('ar', [['add', 'add', 'ضيف'], ['remove', 'remove', 'شيل']]), F('who', WHO), W('to the card', 'على الكارت')],
      [F('jl', [['join', 'join', 'انضم لـ'], ['leave', 'leave', 'اخرج من']]), W('the card', 'الكارت')],
      [W('remove all members from the card', 'شيل كل الأعضاء من الكارت')]]],
    ['content', 'comment', 'aContent', [
      [W('post comment', 'اكتب كومنت'), T('txt', 'Ready for review')],
      [W('rename the card to', 'غيّر اسم الكارت لـ'), T('txt', '{name} – v2')],
      [W('set the description to', 'خلّي الوصف'), T('txt', 'Brief attached')]]],
    ['sort', 'sort', 'aSort', [
      [W('sort list', 'رتّب لستة'), F('list', LISTS), W('by', 'حسب'), F('sk', SORTK), F('dir', [['ascending', 'ascending', 'تصاعدي'], ['descending', 'descending', 'تنازلي']])],
      [W('sort the list by', 'رتّب اللستة حسب'), F('sk', SORTK)]]],
    ['fields', 'textField', 'aFields', [
      [W('set custom field', 'حط الحقل'), F('cf', CF), W('to', 'على'), T('txt', 'Instagram')],
      [W('clear custom field', 'امسح الحقل'), F('cf', CF)]]],
    ['cards', 'card', 'aCards', [
      [W('create a new card with title', 'اعمل كارت جديد اسمه'), T('txt', 'Weekly report'), W('in list', 'في لستة'), F('list', LISTS)],
      [W('mark the card as', 'علّم الكارت إنه'), F('cc', [['complete', 'complete', 'خلص'], ['incomplete', 'incomplete', 'مخلصش']])]]]
  ];
  const opts = p => (typeof p.opts === 'function' ? p.opts() : p.opts);
  const defVals = sent => { const v = {}; sent.forEach(p => { if (p.f) v[p.f] = opts(p)[0][0]; if (p.t) v[p.t] = p.def; }); return v; };
  function findTpl(kind, step) {
    const src = step.act ? ACT : TRIG[kind];
    const cat = src.find(c => c[0] === step.cat); return cat ? cat[3][step.i] : null;
  }
  /* readable text for one step (fields in bold) */
  function stepHTML(kind, step) {
    const tpl = findTpl(kind, step); if (!tpl) return '';
    return tpl.map(p => {
      if (p.w) return L(p.w) ? esc(L(p.w)) : '';
      if (p.f) { const o = opts(p).find(x => x[0] === step.v[p.f]) || opts(p)[0]; return `<b>${esc(ar() ? o[2] : o[1])}</b>`; }
      return `<b>“${esc(step.v[p.t])}”</b>`;
    }).filter(Boolean).join(' ');
  }
  function itemHTML(it) {
    const acts = it.actions.map(a => stepHTML(it.kind, Object.assign({ act: true }, a))).join(ar() ? '، و' : ', and ');
    if (it.kind === 'card' || it.kind === 'board') return acts;
    return `${stepHTML(it.kind, it.trigger)}${ar() ? '، ' : ', '}${acts}`;
  }
  /* inline sentence editor */
  function sentenceHTML(tpl, vals, idx) {
    return `<div class="au-sent"><span class="words">${tpl.map((p, j) => {
      if (p.w) return L(p.w) ? `<span>${esc(L(p.w))}</span>` : '';
      if (p.f) return `<select class="select" data-f="${p.f}" aria-label="${esc(p.f)}">${opts(p).map(o => `<option value="${esc(o[0])}" ${vals[p.f] === o[0] ? 'selected' : ''}>${esc(ar() ? o[2] : o[1])}</option>`).join('')}</select>`;
      return `<input class="input${p.num ? ' num' : ''}" data-t="${p.t}" value="${esc(vals[p.t])}" aria-label="${esc(p.t)}" ${p.num ? 'inputmode="numeric"' : ''} dir="auto">`;
    }).join('')}</span><button type="button" class="go" data-pick="${idx}" aria-label="${t('auAddToRule')}">${icon('plus')}</button></div>`;
  }

  /* ───────── state ───────── */
  const AU = (D.auto = { open: true, view: 'rules', items: [], log: [], runs: 0, ed: null, reports: [], sugg: {} });
  let uid = 1;
  const KIND_OF_VIEW = { rules: 'rule', scheduled: 'scheduled', due: 'due', cardBtns: 'card', boardBtns: 'board' };
  const BTN_ICONS = ['btnIcon', 'arrowRight', 'checkSq', 'clock', 'tag', 'people', 'comment', 'sort', 'star', 'flag', 'bolt', 'archive'];
  AU.seedOnce = function () { if (AU.seeded) return; AU.seeded = true; AU.seed(); GW.renderBoardbar(); };
  AU.seed = function () {
    AU.items.push(
      { id: uid++, kind: 'rule', on: true, trigger: { cat: 'move', i: 0, v: { act: 'moved into', list: 'Published', by: 'anyone' } }, actions: [{ cat: 'dates', i: 1, v: { dc: 'complete' } }, { cat: 'move', i: 1, v: { pos: 'top' } }] },
      { id: uid++, kind: 'rule', on: true, trigger: { cat: 'move', i: 0, v: { act: 'added to', list: 'Review', by: 'anyone' } }, actions: [{ cat: 'members', i: 0, v: { ar: 'add', who: 'me' } }, { cat: 'content', i: 0, v: { txt: 'Ready for review' } }] },
      { id: uid++, kind: 'scheduled', on: true, trigger: { cat: 'weekly', i: 0, v: { dow: 'Monday', time: '9:00 am' } }, actions: [{ cat: 'sort', i: 0, v: { list: 'Ideas', sk: 'due date', dir: 'ascending' } }] },
      { id: uid++, kind: 'due', on: true, trigger: { cat: 'due', i: 0, v: { n2: '1', unit: 'days', ba: 'before' } }, actions: [{ cat: 'content', i: 0, v: { txt: '@card due tomorrow' } }] },
      { id: uid++, kind: 'card', on: true, name: 'Send to Review', icon: 'arrowRight', actions: [{ cat: 'move', i: 0, v: { mv: 'move', pos: 'top', list: 'Review' } }, { cat: 'content', i: 0, v: { txt: 'Ready for review' } }] },
      { id: uid++, kind: 'board', on: true, name: 'Sort Ideas', icon: 'sort', actions: [{ cat: 'sort', i: 0, v: { list: 'Ideas', sk: 'due date', dir: 'ascending' } }] }
    );
  };

  const SIDE = [
    ['auAutomations', [['rules', 'rule', 'auRules'], ['scheduled', 'calendar', 'auScheduled'], ['due', 'dueClock', 'auDue']]],
    ['auCustomBtns', [['cardBtns', 'card', 'auCardBtns'], ['boardBtns', 'board', 'auBoardBtns']]],
    ['auAppAuto', [['apps', 'plug', 'auViewApps']]],
    ['auMore', [['suggestions', 'bulb', 'auSuggestions'], ['reports', 'report', 'auReports'], ['activity', 'activity', 'auActivity'], ['feedback', 'feedback', 'auFeedback']]]
  ];
  function sideHTML() {
    return `<h2>${icon('bolt')}${t('auTitle')}</h2>${SIDE.map(([h, items]) => `<h3>${t(h)}</h3>${items.map(([v, ic, k]) => `<button type="button" data-auv="${v}" ${AU.view === v && !AU.ed ? 'aria-current="page"' : ''}>${icon(ic)}<span class="od-fill">${t(k)}</span>${v === 'feedback' ? icon('external') : ''}</button>`).join('')}`).join('')}`;
  }
  function listView(kind, title, explainH, exs, emptyKey) {
    const items = AU.items.filter(i => i.kind === kind);
    const btn = kind === 'card' || kind === 'board';
    const head = `<div class="au-head"><h1 tabindex="-1">${title}</h1><div class="acts"><button type="button" class="btn btn-primary" data-x="create">${btn ? t('auCreateBtn') : t('auCreate')}</button></div></div>`;
    if (!items.length && !btn) {
      return head + `<div class="au-explain"><div><h2>${explainH}</h2><h3>${t('auExamples')}</h3><ol>${exs.map(k => `<li>${t(k)}</li>`).join('')}</ol></div>
        <div class="au-video"><button type="button" data-x="video" aria-label="${t('auWatch')}"><span class="cap">${t('auVideoCap')}</span><span class="play">${icon('play')}</span></button><span>${t('auVideoNote')}</span></div></div>`;
    }
    return head + (btn ? `<p class="st-lede" style="margin-top:-16px">${explainH} ${t(kind === 'card' ? 'auCardBtnP' : 'auBoardBtnP')}</p>` : '') +
      (items.length ? `<div class="au-rules">${items.map(it => `<article class="au-rule${it.on ? '' : ' is-off'}" data-item="${it.id}">
        ${btn ? `<div><span class="btn-face">${icon(it.icon)}${esc(it.name)}</span></div>` : ''}
        <p class="txt" dir="auto">${itemHTML(it)}</p>
        <div class="meta"><span class="by">${t('auBy', { x: esc(GW.member('g').name) })}</span>
          <label><input type="checkbox" class="toggle" data-a="toggle" ${it.on ? 'checked' : ''}>${t('auEnable')}</label>
          ${btn && kind === 'board' ? `<button type="button" class="ibtn" data-a="run" aria-label="${t('auRunL')}" title="${t('auRunL')}">${icon('play')}</button>` : ''}
          <button type="button" class="ibtn" data-a="edit" aria-label="${t('auEditL')}" title="${t('auEditL')}">${icon('pencil')}</button>
          <button type="button" class="ibtn" data-a="copy" aria-label="${t('auCopyL')}" title="${t('auCopyL')}">${icon('copy')}</button>
          <button type="button" class="ibtn" data-a="log" aria-label="${t('auLogL')}" title="${t('auLogL')}" aria-haspopup="dialog">${icon('history')}</button>
          <button type="button" class="ibtn" data-a="del" aria-label="${t('auDeleteL')}" title="${t('auDeleteL')}">${icon('trash')}</button></div></article>`).join('')}</div>`
        : `<div class="d-empty" style="justify-content:flex-start;padding-inline:0">${D.emptyArt()}<div><strong>${t(emptyKey)}</strong></div></div>`);
  }
  /* editor */
  function newEditor(kind, from) {
    const btn = kind === 'card' || kind === 'board';
    AU.ed = from ? JSON.parse(JSON.stringify(from)) : { kind, id: null, trigger: null, actions: [], name: '', icon: 'btnIcon', closeCard: false, on: true };
    AU.ed.kind = kind; AU.ed.picking = null; void btn;
    AU.ed.cat = null; AU.ed.nameErr = false; AU.ed.vals = {};
  }
  function editorView() {
    const e = AU.ed, btn = e.kind === 'card' || e.kind === 'board';
    const title = btn ? (e.kind === 'card' ? t('auCreateCardBtn') : t('auCreateBoardBtn')) : e.id ? t('auEditRule') : { rule: t('auCreateRule'), scheduled: t('auCreateSched'), due: t('auCreateDue') }[e.kind];
    const step = btn ? (e.actions.length ? 3 : 2) : !e.trigger ? 1 : !e.actions.length ? 2 : 3;
    const canSave = (btn ? e.name.trim() : e.trigger) && e.actions.length;
    const stepper = btn ? '' : `<div class="au-steps" aria-label="${t('auReview')}">${[1, 2, 3].map(n => `<span class="n${n === step ? ' is-on' : n < step ? ' is-done' : ''}" aria-current="${n === step ? 'step' : 'false'}">${n < step ? icon('check', 12) : n}</span>${n < 3 ? `<span class="chev">${icon('chevRight')}</span>` : ''}`).join('')}</div>`;
    const picker = (src, kindForPick) => {
      const cat = src.find(c => c[0] === e.cat) || src[0];
      if (!e.cat) e.cat = cat[0];
      return `<div class="au-cats" role="group">${src.map(c => `<button type="button" data-cat="${c[0]}" aria-pressed="${c[0] === cat[0]}">${icon(c[1])}<span>${t(c[2])}</span></button>`).join('')}</div>
        ${cat[3].map((tpl, i) => { const key = kindForPick + cat[0] + i; e.vals[key] = e.vals[key] || defVals(tpl); return sentenceHTML(tpl, e.vals[key], i); }).join('')}`;
    };
    let body = '';
    if (btn) {
      body += `<div class="au-form"><div class="field"><label for="ab-name">${t('auBtnName')} <span style="color:var(--ds-text-danger)" aria-hidden="true">*</span></label><input id="ab-name" class="input${e.nameErr ? ' is-invalid' : ''}" value="${esc(e.name)}" dir="auto" ${e.nameErr ? 'aria-describedby="ab-err"' : ''}>${e.nameErr ? `<span class="field-error" id="ab-err">${icon('warn', 12)}${t('auNameReq')}</span>` : ''}</div>
        <div class="field"><span class="field-label">${t('auBtnIcon')}</span><div class="au-icons" role="group" aria-label="${t('auBtnIcon')}">${BTN_ICONS.map(ic => `<button type="button" data-icon="${ic}" aria-pressed="${e.icon === ic}" aria-label="${ic}">${icon(ic)}</button>`).join('')}</div></div>
        ${e.kind === 'card' ? `<label class="check" style="margin-inline-start:-12px;width:max-content"><input type="checkbox" data-x="closecard" ${e.closeCard ? 'checked' : ''}><span>${t('auCloseCard')}</span></label>` : ''}</div>`;
    }
    if (!btn) {
      body += `<h2 class="au-step-h">${t('auSelTrigger')}</h2>`;
      if (e.trigger) body += `<div class="au-chosen"><span class="txt" dir="auto">${stepHTML(e.kind, e.trigger)}</span><button type="button" class="ibtn" data-x="rm-trigger" aria-label="${t('auRemoveStep')}">${icon('close')}</button></div>`;
      else if (e.picking === 'trigger') body += picker(TRIG[e.kind], 't');
      else body += `<button type="button" class="au-add" data-x="add-trigger">${icon('plus')}${t('auAddTrigger')}</button>`;
    }
    if (btn || e.trigger) {
      body += `<h2 class="au-step-h" style="margin-top:24px">${t('auSelAction')}</h2>`;
      body += e.actions.map((a, i) => `<div class="au-chosen"><span class="txt" dir="auto">${stepHTML(e.kind, Object.assign({ act: true }, a))}</span><button type="button" class="ibtn" data-rm-act="${i}" aria-label="${t('auRemoveStep')}">${icon('close')}</button></div>`).join('');
      body += e.picking === 'action' ? picker(ACT, 'a') : `<button type="button" class="au-add" data-x="add-action">${icon('plus')}${t('auAddAction')}</button>`;
    }
    if (canSave) body += `<h2 class="au-step-h" style="margin-top:24px">${t('auReview')}</h2><div class="au-rule"><p class="txt" dir="auto">${btn ? `<span class="btn-face" style="margin-inline-end:8px">${icon(e.icon)}${esc(e.name)}</span>` : ''}${itemHTML(e)}</p></div>`;
    return `<div class="au-head"><h1 tabindex="-1">${title}<span title="${t('auTriggerInfo')}" style="display:inline-flex">${icon('info')}</span></h1>
      <div class="acts"><button type="button" class="link-btn od-row" data-x="video" style="--od-gap:4px">${icon('video')}${t('auWatch')}</button><button type="button" class="btn btn-primary" data-x="save" ${canSave ? '' : 'disabled'}>${t('save')}</button><button type="button" class="btn" data-x="cancel">${t('cancel')}</button></div></div>${stepper}${body}`;
  }
  function appsView() { return `<div class="au-head"><h1 tabindex="-1">${t('auAppsH')}</h1></div><p class="st-lede">${t('auAppsP')}</p><div class="d-empty" style="justify-content:flex-start;padding-inline:0">${D.emptyArt()}<div><strong>${t('auNoApps')}</strong><a class="d-link" href="${H.powerUps}#directory">${t('auBrowsePU')}</a></div></div>`; }
  const SUGG = [
    { k: 's1', kind: 'rule', trigger: { cat: 'move', i: 0, v: { act: 'moved into', list: 'Scheduled', by: 'anyone' } }, actions: [{ cat: 'dates', i: 0, v: { when: 'in', n: '2', unit: 'days' } }] },
    { k: 's2', kind: 'rule', trigger: { cat: 'checklists', i: 0, v: { cl: 'a checklist', ca: 'completed in', by: 'anyone' } }, actions: [{ cat: 'move', i: 0, v: { mv: 'move', pos: 'top', list: 'Review' } }] },
    { k: 's3', kind: 'scheduled', trigger: { cat: 'daily', i: 0, v: { time: '9:00 am' } }, actions: [{ cat: 'sort', i: 0, v: { list: 'Brief & Copy', sk: 'due date', dir: 'ascending' } }] }
  ];
  function suggView() {
    return `<div class="au-head"><h1 tabindex="-1">${t('auSuggH')}</h1></div><p class="st-lede">${t('auSuggP')}</p><div class="au-rules">${SUGG.map(s => `<article class="au-rule"><p class="txt" dir="auto">${itemHTML(s)}</p><div class="meta"><span class="by"></span>${AU.sugg[s.k] ? `<span class="btn-face">${icon('check')}${t('auAdded')}</span>` : `<button type="button" class="btn btn-primary" data-sugg="${s.k}">${t('auAdd')}</button>`}</div></article>`).join('')}</div>`;
  }
  const REPORTS = [['snap', 'board', 'auRepSnap', 'auRepSnapP'], ['due', 'clock', 'auRepDue', 'auRepDueP'], ['mine', 'user', 'auRepMine', 'auRepMineP'], ['over', 'warn', 'auRepOver', 'auRepOverP']];
  function reportsView() {
    return `<div class="au-head"><h1 tabindex="-1">${t('auReportsH')}</h1></div><p class="st-lede">${t('auReportsP')}</p>
      ${REPORTS.map(([k, ic, n, p]) => { const r = AU.reports.find(x => x.k === k); return `<div class="au-report"><span class="ico">${icon(ic)}</span><span class="od-field"><span>${t(n)}</span><span class="d-muted">${r ? `${t('auSend')} ${t('auEvery')} ${t({ day: 'auDaily', week: 'auWeekly', month: 'auMonthly' }[r.f])} ${t('auTo')} ${t(r.to === 'me' ? 'auMe' : 'auBoardMembers')}` : t(p)}</span></span>
        <button type="button" class="btn${r ? '' : ' btn-primary'}" data-rep="${k}" aria-haspopup="dialog">${r ? t('auEditL') : t('auCreateReport')}</button></div>`; }).join('')}`;
  }
  function activityView() {
    const n = AU.runs;
    return `<div class="au-head"><h1 tabindex="-1">${t('auActH')}</h1></div>
      <div class="au-quota"><strong>${t('auQuota', { n })}</strong></div>
      <div class="au-log">${AU.log.length ? AU.log.map(x => `<div class="act">${GW.avatar(GW.member('g'), 32)}<div class="body"><span class="who">${esc(GW.member('g').name)}</span> ${t(x.k, { x: `<b dir="auto">${esc(x.x)}</b>` })}<span class="when d-muted">${t('dJustNow')}</span></div></div>`).join('') : `<div class="d-empty" style="justify-content:flex-start;padding-inline:0">${D.emptyArt()}<div><strong>${t('auNoRuns')}</strong></div></div>`}</div>`;
  }
  function mainHTML() {
    if (AU.ed) return editorView();
    switch (AU.view) {
      case 'scheduled': return listView('scheduled', t('auScheduled'), t('auSchedH'), ['auSchEx1', 'auSchEx2']);
      case 'due': return listView('due', t('auDue'), t('auDueH'), ['auDueEx1', 'auDueEx2']);
      case 'cardBtns': return listView('card', t('auCardBtns'), t('auCardBtnH'), [], 'auEmptyCard');
      case 'boardBtns': return listView('board', t('auBoardBtns'), t('auBoardBtnH'), [], 'auEmptyBoard');
      case 'apps': return appsView();
      case 'suggestions': return suggView();
      case 'reports': return reportsView();
      case 'activity': return activityView();
      default: return listView('rule', t('auRules'), t('auRulesH'), ['auEx1', 'auEx2', 'auEx3']);
    }
  }
  AU.render = function (focusSel) {
    let ov = document.getElementById('au-overlay');
    if (!AU.open) { if (ov) ov.remove(); markBar(); return; }
    const bv = document.getElementById('board-view'); if (!bv) return;
    if (!ov) { ov = document.createElement('div'); ov.id = 'au-overlay'; ov.className = 'au-overlay'; bv.appendChild(ov); }
    const keep = ov.querySelector('.au-main') ? ov.querySelector('.au-main').scrollTop : 0;
    ov.innerHTML = `<section class="au-panel" role="dialog" aria-label="${t('auTitle')}"><nav class="au-side" aria-label="${t('auTitle')}">${sideHTML()}</nav><div class="au-main" id="au-main">${mainHTML()}</div>
      <button type="button" class="ibtn au-x" data-x="au-close" aria-label="${t('auClose')}">${icon('close')}</button></section>`;
    if (focusSel === 'keep') ov.querySelector('.au-main').scrollTop = keep;
    bindAU(ov);
    markBar();
    if (focusSel && focusSel !== 'keep') { const f = ov.querySelector(focusSel); if (f) f.focus(); }
  };
  function go(view, focus) { AU.view = view; AU.ed = null; AU.open = true; D.safeHash(view === 'rules' ? 'rules' : view); AU.render(focus ? `[data-auv="${view}"]` : 'h1'); }
  AU.go = go;
  function logRun(k, x) { AU.log.unshift({ k, x }); }
  function bindAU(ov) {
    const on = (k, fn) => ov.querySelectorAll(`[data-x="${k}"]`).forEach(b => b.onclick = () => fn(b));
    ov.querySelectorAll('[data-auv]').forEach(b => b.onclick = () => {
      if (b.dataset.auv === 'feedback') { openFeedback(b); return; }
      go(b.dataset.auv, true);
    });
    on('au-close', () => { AU.open = false; D.safeHash(''); AU.render(); const a = document.querySelector('#boardbar a[href$="automation.html"]'); a && a.focus(); });
    on('video', () => GW.flag(t('auVideoFlag')));
    on('create', () => { const kind = KIND_OF_VIEW[AU.view] || 'rule'; newEditor(kind); if (kind === 'card' || kind === 'board') AU.ed.picking = null; AU.render('h1'); });
    const e = AU.ed;
    if (e) {
      on('cancel', () => { AU.ed = null; AU.render('[data-x="create"]'); });
      on('add-trigger', () => { e.picking = 'trigger'; e.cat = null; AU.render('.au-cats button'); });
      on('add-action', () => { e.picking = 'action'; e.cat = null; AU.render('.au-cats button'); });
      on('rm-trigger', () => { e.trigger = null; e.actions = []; e.picking = 'trigger'; e.cat = null; AU.render('.au-cats button'); });
      ov.querySelectorAll('[data-rm-act]').forEach(b => b.onclick = () => { e.actions.splice(+b.dataset.rmAct, 1); AU.render('keep'); const n = ov.querySelector('[data-x="add-action"]'); n && n.focus(); });
      ov.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { e.cat = b.dataset.cat; AU.render('keep'); const n = document.querySelector(`[data-cat="${e.cat}"]`); n && n.focus(); });
      const prefix = e.picking === 'trigger' ? 't' : 'a';
      ov.querySelectorAll('.au-sent').forEach(row => {
        const i = +row.querySelector('[data-pick]').dataset.pick, key = prefix + e.cat + i;
        row.querySelectorAll('[data-f]').forEach(s => s.onchange = () => { e.vals[key][s.dataset.f] = s.value; });
        row.querySelectorAll('[data-t]').forEach(s => s.oninput = () => { e.vals[key][s.dataset.t] = s.value; });
        row.querySelector('[data-pick]').onclick = () => {
          const step = { cat: e.cat, i, v: Object.assign({}, e.vals[key]) };
          if (e.picking === 'trigger') { e.trigger = step; e.picking = 'action'; e.cat = null; AU.render('.au-cats button'); }
          else { e.actions.push(step); e.picking = null; AU.render('[data-x="save"]'); }
        };
      });
      const nm = ov.querySelector('#ab-name'); if (nm) { nm.oninput = () => { e.name = nm.value; const s = ov.querySelector('[data-x="save"]'); s.disabled = !(e.name.trim() && e.actions.length); if (e.nameErr && e.name.trim()) { e.nameErr = false; AU.render('#ab-name'); const n = document.getElementById('ab-name'); n.setSelectionRange(n.value.length, n.value.length); } }; nm.onblur = () => { if (!e.name.trim() && !e.nameErr) { e.nameErr = true; AU.render('keep'); } }; }
      ov.querySelectorAll('[data-icon]').forEach(b => b.onclick = () => { e.icon = b.dataset.icon; AU.render('keep'); document.querySelector(`[data-icon="${e.icon}"]`).focus(); });
      const cc = ov.querySelector('[data-x="closecard"]'); if (cc) cc.onchange = () => { e.closeCard = cc.checked; };
      on('save', () => {
        const btn = e.kind === 'card' || e.kind === 'board';
        const item = { id: e.id || uid++, kind: e.kind, on: e.on !== false, trigger: e.trigger, actions: e.actions, name: e.name.trim(), icon: e.icon, closeCard: e.closeCard };
        const ix = AU.items.findIndex(x => x.id === item.id); if (ix >= 0) AU.items[ix] = item; else AU.items.push(item);
        const view = { rule: 'rules', scheduled: 'scheduled', due: 'due', card: 'cardBtns', board: 'boardBtns' }[e.kind];
        AU.ed = null; AU.view = view; logRun('auSavedRule', btn ? item.name : t('auRules'));
        GW.flag(btn ? t('auBtnSaved', { x: item.name }) : t('auRuleSaved'));
        if (e.kind === 'board') GW.renderBoardbar();
        AU.render(`[data-item="${item.id}"] [data-a="edit"]`);
      });
    }
    ov.querySelectorAll('[data-item]').forEach(card => {
      const it = AU.items.find(x => x.id === +card.dataset.item);
      const a = k => card.querySelector(`[data-a="${k}"]`);
      a('toggle').onchange = ev => { it.on = ev.target.checked; card.classList.toggle('is-off', !it.on); if (it.kind === 'board') GW.renderBoardbar(); };
      a('edit').onclick = () => { newEditor(it.kind, it); AU.ed.id = it.id; AU.render('h1'); };
      a('copy').onclick = () => { const c = JSON.parse(JSON.stringify(it)); c.id = uid++; if (c.name) c.name += ' (2)'; AU.items.splice(AU.items.indexOf(it) + 1, 0, c); GW.flag(t('auCopied')); if (it.kind === 'board') GW.renderBoardbar(); AU.render(`[data-item="${c.id}"] [data-a="edit"]`); };
      a('del').onclick = () => {
        const i = AU.items.indexOf(it); AU.items.splice(i, 1); if (it.kind === 'board') GW.renderBoardbar(); AU.render('h1');
        GW.flag(t('auDeleted'), () => { AU.items.splice(i, 0, it); if (it.kind === 'board') GW.renderBoardbar(); AU.render('keep'); });
      };
      a('log').onclick = () => Pop.open(a('log'), { title: t('auLogL'), render: () => { const runs = AU.log.filter(x => x.x === (it.name || '')); return runs.length ? runs.map(r => `<p class="pop-note">${t(r.k, { x: esc(r.x) })} · ${t('dJustNow')}</p>`).join('') : `<p class="pop-note">${t('auNoLog')}</p>`; } });
      const r = a('run'); if (r) r.onclick = () => runBoardButton(it);
    });
    ov.querySelectorAll('[data-sugg]').forEach(b => b.onclick = () => {
      const s = SUGG.find(x => x.k === b.dataset.sugg); AU.sugg[s.k] = true;
      AU.items.push({ id: uid++, kind: s.kind, on: true, trigger: JSON.parse(JSON.stringify(s.trigger)), actions: JSON.parse(JSON.stringify(s.actions)) });
      GW.flag(t('auRuleSaved')); AU.render('h1');
    });
    ov.querySelectorAll('[data-rep]').forEach(b => b.onclick = () => openReport(b));
  }
  function openReport(b) {
    const k = b.dataset.rep, cur = AU.reports.find(x => x.k === k) || { k, f: 'week', to: 'me' };
    const name = t(REPORTS.find(r => r[0] === k)[2]);
    Pop.open(b, { title: name, width: 320,
      render: () => `<div class="field"><label for="rp-f">${t('auSend')} ${t('auEvery')}</label><select id="rp-f" class="select">${[['day', 'auDaily'], ['week', 'auWeekly'], ['month', 'auMonthly']].map(([v, l]) => `<option value="${v}" ${cur.f === v ? 'selected' : ''}>${t(l)}</option>`).join('')}</select></div>
        <div class="field"><label for="rp-to">${t('auTo')}</label><select id="rp-to" class="select"><option value="me" ${cur.to === 'me' ? 'selected' : ''}>${t('auMe')}</option><option value="all" ${cur.to === 'all' ? 'selected' : ''}>${t('auBoardMembers')}</option></select></div>
        <div class="pop-pad"><button type="button" class="btn btn-primary" data-x="go">${t('save')}</button></div>`,
      bind: (bb, ctx) => { bb.querySelector('[data-x="go"]').onclick = () => { cur.f = bb.querySelector('#rp-f').value; cur.to = bb.querySelector('#rp-to').value; if (!AU.reports.includes(cur)) AU.reports.push(cur); ctx.close(); GW.flag(t('auReportSaved', { x: name })); AU.render(`[data-rep="${k}"]`); }; } });
  }
  function openFeedback(b) {
    GW.dialog.open(`<div class="dialog-h"><h2>${t('auFeedbackH')}</h2><button class="ibtn" type="button" data-x="close" aria-label="${t('close')}">${icon('close')}</button></div>
      <div class="field"><label for="fb-t">${t('auFeedbackL')}</label><textarea id="fb-t" class="textarea" data-autofocus dir="auto"></textarea></div><div class="od-row" style="justify-content:flex-end"><button type="button" class="btn btn-primary" data-x="send" disabled>${t('send')}</button></div>`,
      d => { d.querySelector('[data-x="close"]').onclick = () => GW.dialog.close(); const ta = d.querySelector('textarea'), s = d.querySelector('[data-x="send"]'); ta.oninput = () => { s.disabled = !ta.value.trim(); }; s.onclick = () => { GW.dialog.close(); GW.flag(t('auFeedbackSent')); }; }, t('auFeedbackH'), b);
  }
  /* board buttons really run: sort actions reorder the list on the board */
  function runBoardButton(it) {
    if (!it.on) return;
    it.actions.forEach(a => {
      if (a.cat === 'sort') {
        const l = GW.data.lists.find(x => x.name === a.v.list) || GW.data.lists[0];
        const dir = a.v.dir === 'descending' ? -1 : 1;
        l.cards.sort((x, y) => {
          if (a.v.sk === 'card name') return dir * x.name.localeCompare(y.name);
          if (a.v.sk === 'date created') return dir * ((x.created || 0) - (y.created || 0));
          return dir * ((x.due ? new Date(x.due.at) : Infinity) - (y.due ? new Date(y.due.at) : Infinity));
        });
      }
    });
    GW.Board.render(); AU.runs += 1; logRun('auRan', it.name); GW.flag(t('auRanBtn', { x: it.name }));
    if (AU.open && AU.view === 'activity') AU.render('keep');
  }
  function markBar() {
    const a = document.querySelector('#boardbar a[href$="automation.html"]');
    if (a) { a.setAttribute('aria-current', AU.open ? 'true' : 'false'); a.setAttribute('aria-expanded', AU.open ? 'true' : 'false'); }
  }
  function injectBoardButtons() {
    const bar = document.getElementById('boardbar'); if (!bar) return;
    const old = bar.querySelector('.bb-buttons'); if (old) old.remove();
    const btns = AU.items.filter(i => i.kind === 'board' && i.on);
    if (btns.length) {
      const g = bar.querySelector('.bb-group'); if (!g) return;
      const wrap = document.createElement('span'); wrap.className = 'bb-buttons hide-narrow';
      wrap.innerHTML = btns.map(b => `<button type="button" data-bbtn="${b.id}">${icon(b.icon)}<span>${esc(b.name)}</span></button>`).join('');
      g.parentNode.insertBefore(wrap, g);
      wrap.querySelectorAll('[data-bbtn]').forEach(x => x.onclick = () => runBoardButton(AU.items.find(i => i.id === +x.dataset.bbtn)));
    }
    markBar();
  }

  /* boot for d/automation.html */
  D.bootAutomation = function (routes) {
    GW.boot({
      setup: function (GWx) {
        const origBar = GW.renderBoardbar; GW.renderBoardbar = function () { origBar(); injectBoardButtons(); };
        const origAll = GW.rerenderAll; GW.rerenderAll = function () { origAll(); AU.render('keep'); };
        GW.renderBoardbar();
        const prevEsc = GW.onEscape; GW.onEscape = function () { if (AU.open) { AU.open = false; D.safeHash(''); AU.render(); const a = document.querySelector('#boardbar a[href$="automation.html"]'); a && a.focus(); return true; } return prevEsc ? prevEsc() : false; };
        document.addEventListener('click', e => {
          const a = e.target.closest && e.target.closest('a[href$="automation.html"], a[href*="automation.html#"]'); if (!a) return;
          e.preventDefault(); Pop.close(true);
          const h = (a.getAttribute('href').split('#')[1] || '');
          if (a.closest('#boardbar') && AU.open) { AU.open = false; D.safeHash(''); AU.render(); return; }
          AU.open = true; if (h === 'create') { AU.view = 'rules'; newEditor('rule'); AU.render('h1'); } else go(h && AU_VIEWS.includes(h) ? h : 'rules');
        }, true);
        if (routes && routes.setup) routes.setup(GWx);
      },
      open: 'rules',
      routes: Object.assign({
        rules: () => AU.render('h1'), '': () => AU.render('h1'),
        create: () => { newEditor('rule'); AU.render('h1'); }
      }, routes && routes.map)
    });
  };
  const AU_VIEWS = ['rules', 'scheduled', 'due', 'cardBtns', 'boardBtns', 'apps', 'suggestions', 'reports', 'activity'];
  AU.newEditor = newEditor; AU.ACT = ACT; AU.TRIG = TRIG;

  /* ═════════════════════════ POWER-UPS ═════════════════════════ */
  const PU_CATS = ['puCatAnalytics', 'puCatAutomation', 'puCatBoard', 'puCatComm', 'puCatDev', 'puCatFiles', 'puCatHr', 'puCatIt', 'puCatMkt', 'puCatProduct', 'puCatSales'];
  /* third-party names are real products; their logos are not drawn: a monogram tile stands in */
  const PU = [
    { id: 'cal', name: ['Calendar', 'الكالندر'], by: 'gtmworks', own: true, ic: 'calendar', bg: 'var(--acc-blue-3)', cat: 'puCatBoard', d: ['See cards with due dates on a calendar, and sync them to your personal calendar.', 'شوف الكروت اللي ليها ميعاد على كالندر، وزامنها مع الكالندر بتاعك.'] },
    { id: 'aging', name: ['Card Aging', 'قِدم الكروت'], by: 'gtmworks', own: true, ic: 'aging', bg: 'var(--acc-orange-3)', cat: 'puCatBoard', d: ['Cards with no activity slowly fade, so you can see what needs attention.', 'الكروت اللي مفيش عليها نشاط بتبهت بالراحة، عشان تعرف إيه محتاج اهتمام.'] },
    { id: 'cf', name: ['Custom Fields', 'Custom Fields'], by: 'gtmworks', own: true, ic: 'textField', bg: 'var(--acc-purple-3)', cat: 'puCatBoard', d: ['Add dropdowns, text, numbers, dates and checkboxes to every card.', 'ضيف قوائم ونصوص وأرقام ومواعيد وخانات اختيار لكل كارت.'] },
    { id: 'vote', name: ['Voting', 'التصويت'], by: 'gtmworks', own: true, ic: 'vote', bg: 'var(--acc-green-3)', cat: 'puCatComm', d: ['Let the team vote on cards, and see which ideas have the most support.', 'خلّي الفريق يصوّت على الكروت وشوف أنهي فكرة عليها أصوات أكتر.'] },
    { id: 'limits', name: ['List Limits', 'حدود اللستات'], by: 'gtmworks', own: true, ic: 'limit', bg: 'var(--acc-red-3)', cat: 'puCatBoard', d: ['Set a limit on the number of cards in a list and see when it is exceeded.', 'حط حد لعدد الكروت في اللستة واعرف لما يعدّيه.'] },
    { id: 'map', name: ['Map', 'الخريطة'], by: 'gtmworks', own: true, ic: 'mapPin', bg: 'var(--acc-sky-3)', cat: 'puCatBoard', d: ['Add a location to cards and see them on a map.', 'ضيف مكان للكروت وشوفها على خريطة.'] },
    { id: 'gdrive', name: ['Google Drive', 'Google Drive'], by: 'Google', mono: 'GD', bg: 'var(--acc-yellow-3)', cat: 'puCatFiles', d: ['Attach Drive files and folders to cards and see their previews.', 'ضيف ملفات وفولدرات Drive على الكروت وشوف معاينتها.'] },
    { id: 'slack', name: ['Slack', 'Slack'], by: 'Slack', mono: 'S', bg: 'var(--acc-purple-3)', cat: 'puCatComm', d: ['Send cards to Slack channels and get board updates where the team talks.', 'ابعت الكروت لقنوات Slack وخلي تحديثات البورد توصل مكان كلام الفريق.'] },
    { id: 'dropbox', name: ['Dropbox', 'Dropbox'], by: 'Dropbox', mono: 'DB', bg: 'var(--acc-blue-3)', cat: 'puCatFiles', d: ['Attach Dropbox files to cards and keep them up to date.', 'ضيف ملفات Dropbox على الكروت وخليها محدّثة.'] },
    { id: 'miro', name: ['Miro', 'Miro'], by: 'Miro', mono: 'M', bg: 'var(--acc-yellow-3)', cat: 'puCatProduct', d: ['Embed Miro boards in cards to plan visually with the team.', 'حط بوردات Miro جوه الكروت عشان تخططوا بالرسم.'] },
    { id: 'figma', name: ['Figma', 'Figma'], by: 'Figma', mono: 'F', bg: 'var(--acc-pink-3)', cat: 'puCatProduct', d: ['Attach Figma files to cards with live previews of the design.', 'ضيف ملفات Figma على الكروت بمعاينة حية للتصميم.'] },
    { id: 'github', name: ['GitHub', 'GitHub'], by: 'GitHub', mono: 'GH', bg: 'var(--acc-black-3)', cat: 'puCatDev', d: ['Attach branches, commits, issues and pull requests to cards.', 'ضيف branches وcommits وissues وpull requests على الكروت.'] },
    { id: 'zapier', name: ['Zapier', 'Zapier'], by: 'Zapier', mono: 'Z', bg: 'var(--acc-orange-3)', cat: 'puCatAutomation', d: ['Connect the board to thousands of apps with automated workflows.', 'اربط البورد بآلاف التطبيقات بخطوات أوتوماتيك.'] },
    { id: 'hubspot', name: ['HubSpot', 'HubSpot'], by: 'HubSpot', mono: 'H', bg: 'var(--acc-orange-3)', cat: 'puCatSales', d: ['See HubSpot contacts and deals on your cards.', 'شوف عملاء وصفقات HubSpot على الكروت.'] },
    { id: 'gcal', name: ['Google Calendar', 'Google Calendar'], by: 'Google', mono: 'GC', bg: 'var(--acc-blue-3)', cat: 'puCatIt', d: ['Show your Google Calendar events next to your cards.', 'اعرض مواعيد Google Calendar جنب الكروت.'] },
    { id: 'canva', name: ['Canva', 'Canva'], by: 'Canva', mono: 'C', bg: 'var(--acc-sky-3)', cat: 'puCatMkt', d: ['Attach Canva designs to cards and open them in one click.', 'ضيف تصميمات Canva على الكروت وافتحها بدوسة.'] },
    { id: 'buffer', name: ['Buffer', 'Buffer'], by: 'Buffer', mono: 'B', bg: 'var(--acc-black-3)', cat: 'puCatMkt', d: ['Schedule social posts from cards and track when they go out.', 'جدول بوستات السوشيال من الكروت وتابع إمتى نزلت.'] },
    { id: 'bamboo', name: ['BambooHR', 'BambooHR'], by: 'BambooHR', mono: 'BH', bg: 'var(--acc-lime-3)', cat: 'puCatHr', d: ['Link people records to onboarding cards.', 'اربط بيانات الموظفين بكروت التعيين.'] },
    { id: 'gsheets', name: ['Google Sheets', 'Google Sheets'], by: 'Google', mono: 'GS', bg: 'var(--acc-green-3)', cat: 'puCatAnalytics', d: ['Embed sheets in cards and keep numbers next to the work.', 'حط الشيتات جوه الكروت وخلي الأرقام جنب الشغل.'] }
  ];
  const PUS = (D.pu = { enabled: [], view: 'featured', q: '', detail: null, settings: { aging: 'regular', voteFrom: 'members', hideVotes: false } });
  const puName = p => L(p.name);
  const puIco = (p, size) => `<span class="pu-ico${size ? ' s' + size : ''}" style="--pu-bg:${p.bg}" aria-hidden="true">${p.own ? icon(p.ic, size === 64 ? 32 : size === 24 ? 14 : 20) : esc(p.mono)}</span>`;
  const puArt = () => `<svg class="art" viewBox="0 0 160 152" aria-hidden="true"><circle cx="80" cy="76" r="64" fill="none" stroke="var(--pu-ring)" stroke-width="10"/><circle cx="80" cy="76" r="40" fill="var(--ds-surface-sunken)" stroke="var(--pu-ring)" stroke-width="4"/>
    <rect x="66" y="62" width="28" height="28" rx="7" fill="var(--acc-purple-3)"/><path d="M73 80h5v-5h5v-5h5" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="16" y="56" width="26" height="26" rx="13" fill="var(--ds-surface-overlay)" stroke="var(--ds-border)"/><rect x="23" y="63" width="12" height="12" rx="3" fill="var(--acc-green-3)"/>
    <rect x="118" y="38" width="26" height="26" rx="13" fill="var(--ds-surface-overlay)" stroke="var(--ds-border)"/><rect x="125" y="45" width="12" height="12" rx="3" fill="var(--acc-blue-3)"/>
    <rect x="66" y="2" width="26" height="26" rx="13" fill="var(--ds-surface-overlay)" stroke="var(--ds-border)"/><rect x="73" y="9" width="12" height="12" rx="3" fill="var(--acc-orange-3)"/>
    <rect x="96" y="118" width="26" height="26" rx="13" fill="var(--ds-surface-overlay)" stroke="var(--ds-border)"/><rect x="103" y="125" width="12" height="12" rx="3" fill="var(--acc-pink-3)"/>
    <rect x="34" y="110" width="22" height="22" rx="11" fill="var(--ds-surface-overlay)" stroke="var(--ds-border)"/><rect x="40" y="116" width="10" height="10" rx="2" fill="var(--acc-sky-3)"/></svg>`;

  /* the board popover (board-powerups.png: 304 wide) */
  GW.panels.puBoard = () => ({
    title: t('powerUps'), width: 304,
    render: () => PUS.enabled.length
      ? `<div class="sec-h">${t('puEnabledH')}</div>${PUS.enabled.map(id => { const p = PU.find(x => x.id === id); return `<div class="pu-en">${puIco(p, 24)}<span class="od-fill od-truncate">${esc(puName(p))}</span><button type="button" class="ibtn" data-pset="${p.id}" aria-label="${t('puSettings')}: ${esc(puName(p))}" aria-haspopup="dialog">${icon('gear')}</button></div>`; }).join('')}
        <div class="pu-pop-foot"><button type="button" class="btn btn-primary btn-block" data-x="dir">${t('puAdd')}</button></div>`
      : `<div class="pu-pop">${puArt()}<p>${t('puPopP')}</p></div><div class="pu-pop-foot"><button type="button" class="btn btn-primary btn-block" data-x="dir">${t('puAdd')}</button></div>`,
    bind: (b, ctx) => {
      b.querySelector('[data-x="dir"]').onclick = () => { const a = ctx.anchor; ctx.close(); D.openPUDir(a); };
      b.querySelectorAll('[data-pset]').forEach(x => x.onclick = () => ctx.push(puSettingsPanel(x.dataset.pset, () => ctx.back())));
    }
  });
  function puSettingsPanel(id, back) {
    const p = PU.find(x => x.id === id);
    return {
      title: puName(p),
      render: () => {
        let s = '';
        if (id === 'aging') s = `<div class="sec-h">${t('puAgingMode')}</div>${[['regular', 'puAgingReg'], ['pirate', 'puAgingPirate']].map(([v, k]) => `<label class="check"><input type="radio" name="pu-ag" value="${v}" ${PUS.settings.aging === v ? 'checked' : ''}><span>${t(k)}</span></label>`).join('')}`;
        else if (id === 'vote') s = `<div class="sec-h">${t('puVotesFrom')}</div>${[['members', 'puVotesMembers'], ['ws', 'puVotesWs']].map(([v, k]) => `<label class="check"><input type="radio" name="pu-vf" value="${v}" ${PUS.settings.voteFrom === v ? 'checked' : ''}><span>${t(k)}</span></label>`).join('')}<label class="check"><input type="checkbox" data-x="hide" ${PUS.settings.hideVotes ? 'checked' : ''}><span>${t('puHideVotes')}</span></label>`;
        else if (id === 'cf') s = `<p class="pop-note">${t('puCfManage')}</p>`;
        else if (id === 'limits') s = `<p class="pop-note">${t('puListLimit')}</p>`;
        else if (id === 'cal') s = `<p class="pop-note">${t('puCalSync')}</p><div class="field"><input class="input" readonly dir="ltr" value="https://gtmworks.app/calendar/rs-marketing-pipeline.ics" aria-label="${t('puCalSync')}"></div>`;
        else s = `<p class="pop-note">${t('puConnected')}</p>`;
        return s + `<div class="sep"></div>${GW.mi('close', t('puDisable'), 'data-x="off"')}`;
      },
      bind: (b, ctx) => {
        b.querySelectorAll('[name="pu-ag"]').forEach(x => x.onchange = () => { PUS.settings.aging = x.value; GW.flag(t('puSaved')); });
        b.querySelectorAll('[name="pu-vf"]').forEach(x => x.onchange = () => { PUS.settings.voteFrom = x.value; GW.flag(t('puSaved')); });
        const h = b.querySelector('[data-x="hide"]'); if (h) h.onchange = () => { PUS.settings.hideVotes = h.checked; GW.flag(t('puSaved')); };
        b.querySelector('[data-x="off"]').onclick = () => { PUS.enabled = PUS.enabled.filter(x => x !== id); GW.flag(t('puDisabledFlag', { x: puName(p) })); if (back) back(); else ctx.close(); if (GW.Pop.cur) GW.Pop.render(true); };
      }
    };
  }
  function puCard(p) {
    const on = PUS.enabled.includes(p.id);
    return `<article class="pu-card"><div class="hd">${puIco(p)}<button type="button" class="pu-name-btn od-field" data-pdetail="${p.id}"><strong>${esc(puName(p))}</strong><span>${t('puBy', { x: esc(p.by) })}</span></button></div>
      <p class="od-clamp-3">${esc(L(p.d))}</p><div class="ft"><span class="stat">${icon('tag')}${t(p.cat)}</span><span class="grow"></span>
      <button type="button" class="btn${on ? '' : ' btn-primary'}" data-ptoggle="${p.id}" aria-pressed="${on}">${on ? t('puRemoveBtn') : t('puAddBtn')}</button></div></article>`;
  }
  function dirBody() {
    if (PUS.detail) {
      const p = PU.find(x => x.id === PUS.detail), on = PUS.enabled.includes(p.id);
      return `<button type="button" class="pu-back" data-x="back">${icon(GW.isRTL() ? 'chevRight' : 'chevLeft')}${t('puBackDir')}</button>
        <div class="pu-detail-h">${puIco(p, 64)}<span class="od-field"><strong>${esc(puName(p))}</strong><span>${t('puBy', { x: esc(p.by) })}</span></span><button type="button" class="btn${on ? '' : ' btn-primary'}" data-ptoggle="${p.id}">${on ? t('puRemoveBtn') : t('puAddBtn')}</button></div>
        <div class="pu-detail"><h2>${t('puOverview')}</h2><p>${esc(L(p.d))}</p><ul><li>${t(p.cat)}</li><li>${t('puBy', { x: esc(p.by) })}</li></ul></div>`;
    }
    const q = PUS.q.trim().toLowerCase();
    let list = PU, title = t('puFeatured'), lede = t('puFeaturedP');
    if (PUS.view === 'made') { list = PU.filter(p => p.own); title = t('puMadeBy'); lede = ''; }
    else if (PUS.view === 'enabled') { list = PU.filter(p => PUS.enabled.includes(p.id)); title = t('puEnabledNav'); lede = list.length ? '' : t('puNoneEnabled'); }
    else if (PUS.view === 'custom') { list = []; title = t('puCustom'); lede = t('puNoneEnabled'); }
    else if (PUS.view !== 'featured') { list = PU.filter(p => p.cat === PUS.view); title = t(PUS.view); lede = ''; }
    if (q) { list = PU.filter(p => puName(p).toLowerCase().includes(q) || L(p.d).toLowerCase().includes(q)); title = t('puSearch'); lede = list.length ? '' : t('puNoMatch', { x: esc(PUS.q) }); }
    return `<h2>${title}</h2>${lede ? `<p class="lede">${lede}</p>` : '<div style="height:16px"></div>'}<div class="pu-grid">${list.map(puCard).join('')}</div>`;
  }
  function dirHTML() {
    const nav = [['featured', 'puFeatured'], ['made', 'puMadeBy'], ['enabled', 'puEnabledNav'], ['custom', 'puCustom']];
    return `<nav class="pu-nav" aria-label="${t('puCats')}"><h2>${icon('plug', 20)}${t('puDirTitle')}</h2>
        ${nav.map(([v, k]) => `<button type="button" data-pv="${v}" aria-current="${PUS.view === v && !PUS.q}">${t(k)}${v === 'enabled' ? `<span class="count-pill">${PUS.enabled.length}</span>` : ''}</button>`).join('')}
        <h3>${t('puCats')}</h3>${PU_CATS.map(c => `<button type="button" data-pv="${c}" aria-current="${PUS.view === c && !PUS.q}">${t(c)}</button>`).join('')}</nav>
      <div class="pu-body" id="pu-body"><div class="pu-top"><div class="wb-search">${icon('search')}<input class="input" type="search" data-x="pq" placeholder="${t('puSearch')}" aria-label="${t('puSearch')}" value="${esc(PUS.q)}"></div><span class="grow"></span><button type="button" class="ibtn" data-x="close" aria-label="${t('close')}">${icon('close')}</button></div>${dirBody()}</div>`;
  }
  D.openPUDir = function (ret) {
    function draw(d, focusSel) {
      const keep = d.querySelector('#pu-body') ? d.querySelector('#pu-body').scrollTop : 0;
      d.innerHTML = dirHTML();
      if (focusSel === 'keep') d.querySelector('#pu-body').scrollTop = keep;
      d.querySelector('[data-x="close"]').onclick = () => GW.dialog.close();
      d.querySelectorAll('[data-pv]').forEach(b => b.onclick = () => { PUS.view = b.dataset.pv; PUS.q = ''; PUS.detail = null; draw(d); d.querySelector(`[data-pv="${PUS.view}"]`).focus(); });
      const q = d.querySelector('[data-x="pq"]'); q.oninput = () => { PUS.q = q.value; PUS.detail = null; draw(d); const n = d.querySelector('[data-x="pq"]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
      d.querySelectorAll('[data-pdetail]').forEach(b => b.onclick = () => { PUS.detail = b.dataset.pdetail; draw(d); d.querySelector('[data-x="back"]').focus(); });
      const bk = d.querySelector('[data-x="back"]'); if (bk) bk.onclick = () => { const id = PUS.detail; PUS.detail = null; draw(d); const n = d.querySelector(`[data-pdetail="${id}"]`); n && n.focus(); };
      d.querySelectorAll('[data-ptoggle]').forEach(b => b.onclick = () => {
        const id = b.dataset.ptoggle, p = PU.find(x => x.id === id), on = PUS.enabled.includes(id);
        PUS.enabled = on ? PUS.enabled.filter(x => x !== id) : PUS.enabled.concat(id);
        GW.flag(t(on ? 'puDisabledFlag' : 'puEnabledFlag', { x: puName(p) }));
        draw(d, 'keep'); const n = d.querySelector(`[data-ptoggle="${id}"]`); (n || d.querySelector('[data-pv="enabled"]')).focus();
      });
    }
    GW.dialog.open('', d => { d.classList.add('pu-dir'); d.parentNode.classList.add('pu-blanket'); draw(d); }, t('puDirTitle'), ret);
    D.redrawPU = () => { const d = document.querySelector('.dialog.pu-dir'); if (d) draw(d, 'keep'); };
  };
  D.bootPowerUps = function (map) {
    GW.boot({
      setup: function () {
        const origAll = GW.rerenderAll; GW.rerenderAll = function () { origAll(); if (D.redrawPU) D.redrawPU(); };
        document.addEventListener('click', e => {
          const a = e.target.closest && e.target.closest('a[href$="power-ups.html"], a[href*="power-ups.html#"]'); if (!a) return;
          e.preventDefault();
          const plug = document.querySelector('#boardbar a[href$="power-ups.html"]');
          if (a === plug) { Pop.open(plug, GW.panels.puBoard(), { stick: true }); return; }
          Pop.close(true); D.openPUDir(plug);
        }, true);
      },
      open: 'popover',
      routes: Object.assign({
        popover: () => { const a = document.querySelector('#boardbar a[href$="power-ups.html"]'); Pop.open(a, GW.panels.puBoard(), { stick: true }); }
      }, map || {})
    });
  };
  D.PU = PU;
})();
