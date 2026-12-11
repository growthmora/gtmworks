/* gtmworks Plan board · Part C strings (views, Inbox, Planner, Switch boards).
   English = Trello's wording (product name left out); Arabic = Egyptian, as the team says it.
   ADDS keys to GWStrings.S; never overwrites a key an earlier part wrote. */
(function () {
  const S = window.GWStrings.S;
  const add = o => { for (const k in o) if (!(k in S)) S[k] = o[k]; };
  add({
    /* view switcher */
    vwClose: ['Close view', 'اقفل طريقة العرض'],
    vwCurrent: ['Current view', 'طريقة العرض الحالية'],

    /* shared view toolbar */
    vwToday: ['Today', 'النهارده'], vwPrev: ['Previous', 'اللي قبله'], vwNext: ['Next', 'اللي بعده'],
    vwAdd: ['Add', 'ضيف'], vwAddCard: ['Add card', 'ضيف كارت'], vwAddList: ['Add list', 'ضيف لستة'],
    vwCardItem: ['Card', 'كارت'], vwListItem: ['List', 'لستة'],
    vwTitlePh: ['Enter a title for this card…', 'اكتب عنوان للكارت…'],
    vwListPh: ['Enter list name…', 'اكتب اسم اللستة…'],
    vwAdded: ['Card added to {x}', 'الكارت اتضاف على {x}'],
    vwListAdded: ['List {x} added', 'لستة {x} اتضافت'],
    vwMoved: ['Due date moved to {x}', 'الميعاد اتنقل لـ {x}'],
    vwPickMonth: ['Choose a month', 'اختار الشهر'],
    vwOpenCard: ['Open card', 'افتح الكارت'],

    /* table */
    vwColCard: ['Card', 'الكارت'], vwColList: ['List', 'اللستة'], vwColLabels: ['Labels', 'الليبلز'], vwColMembers: ['Members', 'الأعضاء'], vwColDue: ['Due date', 'الميعاد'],
    vwSortBy: ['Sort by {x}', 'رتّب حسب {x}'], vwSortAsc: ['ascending', 'تصاعدي'], vwSortDesc: ['descending', 'تنازلي'],
    vwReorder: ['Drag to reposition', 'اسحب عشان تغيّر الترتيب'],
    vwMarkDone: ['Mark complete', 'علّم إنه خلص'], vwMarkUndone: ['Mark incomplete', 'علّم إنه لسه'],
    vwMoveToList: ['Move to list', 'انقل للستة'], vwEmptyCell: ['Empty', 'فاضي'],
    vwTableCount: ['{n} cards', '{n} كارت'],

    /* calendar */
    vwMonth: ['Month', 'شهر'], vwWeek: ['Week', 'أسبوع'], vwDay: ['Day', 'يوم'], vwQuarter: ['Quarter', 'ربع سنة'], vwYear: ['Year', 'سنة'],
    vwSync: ['Sync to personal calendar', 'زامن مع الكالندر بتاعك'],
    vwSyncH: ['Sync to personal calendar', 'زامن مع الكالندر بتاعك'],
    vwSyncP: ['Add this link to any calendar app that supports iCal to see this board\'s cards with dates in your own calendar.', 'حط اللينك ده في أي أبلكيشن كالندر بيدعم iCal عشان تشوف كروت البورد اللي ليها مواعيد في الكالندر بتاعك.'],
    vwSyncRegen: ['Regenerate link', 'اعمل لينك جديد'], vwSyncOff: ['Disable sync', 'وقّف المزامنة'], vwSyncOffDone: ['Calendar sync turned off', 'المزامنة وقفت'],
    vwSyncOffP: ['Sync is off. Turn it on to get a new iCal link.', 'المزامنة واقفة. شغّلها عشان تاخد لينك iCal جديد.'], vwSyncOn: ['Enable sync', 'شغّل المزامنة'],
    vwSyncNew: ['A new link was made. The old one stops working.', 'اتعمل لينك جديد، والقديم مش هيشتغل تاني.'],
    vwMoreN: ['{n} more', '{n} كمان'], vwDayCards: ['Cards on {x}', 'كروت يوم {x}'],
    vwChecklistItem: ['Checklist item', 'بند في الـ checklist'],
    vwAddOn: ['Add a card on {x}', 'ضيف كارت يوم {x}'],

    /* timeline */
    vwGroupBy: ['Group by', 'جمّع حسب'], vwGroupList: ['List', 'لستة'], vwGroupLabel: ['Label', 'ليبل'], vwGroupMember: ['Member', 'عضو'], vwGroupNone: ['None', 'من غير'],
    vwNotScheduled: ['({n}) Not scheduled', '({n}) من غير ميعاد'], vwNotScheduledH: ['Not scheduled', 'من غير ميعاد'],
    vwNotScheduledP: ['Open a card and give it a due date to put it on the timeline.', 'افتح الكارت وحطله ميعاد عشان يظهر على التايم لاين.'],
    vwNoLabel: ['No label', 'من غير ليبل'], vwNoMember: ['No members', 'من غير أعضاء'], vwAllCards: ['All cards', 'كل الكروت'],
    vwZoom: ['Zoom', 'التكبير'], vwAddTo: ['Add a card to {x}', 'ضيف كارت على {x}'],

    /* dashboard */
    vwPerList: ['Cards per list', 'الكروت في كل لستة'], vwPerDue: ['Cards per due date', 'الكروت حسب الميعاد'],
    vwPerMember: ['Cards per member', 'الكروت لكل عضو'], vwPerLabel: ['Cards per label', 'الكروت لكل ليبل'],
    vwComplete: ['Complete', 'خلصت'], vwDueSoon: ['Due soon', 'قرّب'], vwDueLater: ['Due later', 'لسه بدري'], vwOverdue: ['Overdue', 'فات ميعاده'], vwNoDue: ['No due date', 'من غير ميعاد'],
    vwUnassigned: ['Unassigned', 'مش متقسّم'],
    vwAddTile: ['Add tile', 'ضيف تايل'], vwEditTile: ['Edit tile', 'عدّل التايل'], vwDeleteTile: ['Delete tile', 'امسح التايل'],
    vwTileActions: ['Tile actions', 'أوامر التايل'], vwTileDeleted: ['Tile deleted', 'التايل اتمسح'],
    vwChartType: ['Chart type', 'نوع الرسم'], vwBar: ['Bar graph', 'أعمدة'], vwPie: ['Pie chart', 'دايرة'], vwLine: ['Line graph', 'خط'],
    vwTileData: ['Data', 'البيانات'], vwSaveTile: ['Save', 'احفظ'], vwCardsN: ['{n} cards', '{n} كارت'],
    vwTileAdded: ['Tile added', 'التايل اتضاف'],

    /* map */
    vwMapMap: ['Map', 'خريطة'], vwMapSat: ['Satellite', 'قمر صناعي'], vwMapAdd: ['Add a card', 'ضيف كارت'],
    vwMapFull: ['Toggle fullscreen view', 'ملء الشاشة'], vwMapZoomIn: ['Zoom in', 'قرّب'], vwMapZoomOut: ['Zoom out', 'بعّد'],
    vwLocation: ['Location', 'المكان'], vwLocationPh: ['Search for a location…', 'دوّر على مكان…'],
    vwMapNone: ['No card on this board has a location yet.', 'مفيش كارت في البورد ده ليه مكان لسه.'],
    vwPinned: ['Card added on the map at {x}', 'الكارت اتضاف على الخريطة في {x}'],
    vwMapNote: ['Map drawn for this prototype. No map provider is used.', 'خريطة مرسومة للنموذج ده، من غير أي خدمة خرايط.'],

    /* inbox */
    vwInboxAdd: ['Add a card', 'ضيف كارت'],
    vwInboxH: ['Consolidate your to-dos', 'لمّ المهام بتاعتك في مكان واحد'],
    vwInboxP: ['Email it, say it, forward it — however it comes, get it into gtmworks fast.', 'ابعتها إيميل، قولها، اعملها فوروارد… أياً كانت جاية منين، دخّلها gtmworks بسرعة.'],
    vwInboxPrivate: ['Inbox is only visible to you', 'الوارد بتاعك، محدش بيشوفه غيرك'],
    vwInboxNew: ['NEW', 'جديد'],
    vwInboxFilter: ['Filter Inbox', 'فلتر الوارد'], vwInboxMore: ['More Inbox actions', 'أوامر تانية للوارد'],
    vwInboxEmail: ['Email to Inbox', 'ابعت للوارد بالإيميل'],
    vwInboxEmailP: ['Forward emails to this address and they show up as cards in your Inbox.', 'اعمل فوروارد لأي إيميل على العنوان ده ويظهر كارت في الوارد بتاعك.'],
    vwInboxArchived: ['Archived cards', 'الكروت اللي في الأرشيف'], vwInboxNoArchived: ['No archived cards', 'مفيش كروت في الأرشيف'],
    vwInboxSources: ['Add from email, Slack, the mobile app, web pages and Google Chat', 'ضيف من الإيميل، Slack، أبلكيشن الموبايل، صفحات الويب، وGoogle Chat'],
    vwInboxMoved: ['Moved to {x}', 'اتنقل لـ {x}'],
    vwInboxDragTip: ['Drag a card onto a list to move it to the board.', 'اسحب الكارت على أي لستة عشان تنقله للبورد.'],
    vwDueFilter: ['Due date', 'الميعاد'], vwHasDue: ['Has a due date', 'ليه ميعاد'], vwNoDueF: ['No due date', 'من غير ميعاد'],

    /* planner */
    vwConnectH: ['Connect your calendar account', 'اربط حساب الكالندر بتاعك'],
    vwConnectP: ['See all of your events. Drag, drop, get it done. Schedule your to-dos on your calendar and make time for what truly matters.', 'شوف كل مواعيدك. اسحب وحط وخلّص. جدول المهام بتاعتك على الكالندر وخلّي وقت للحاجات اللي تفرق بجد.'],
    vwConnect: ['Connect an account', 'اربط حساب'],
    vwConnectPick: ['Connect a calendar', 'اربط كالندر'],
    vwConnectNote: ['Signing in to a calendar is not part of this prototype.', 'الدخول على حساب كالندر مش جزء من النموذج ده.'],
    vwTomorrow: ['Tomorrow', 'بكرة'], vwNothingToday: ['Nothing planned today', 'مفيش حاجة متخططة النهارده'], vwNothing: ['Nothing planned', 'مفيش حاجة متخططة'],
    vwOneDue: ['1 card due', 'كارت واحد ميعاده'], vwNDue: ['{n} cards due', '{n} كروت ميعادها'],
    vwPlannerView: ['Planner view', 'شكل الأجندة'], vwPlannerList: ['List', 'لستة'], vwPlannerDay: ['Day', 'يوم'],
    vwPlannerMore: ['More Planner actions', 'أوامر تانية للأجندة'], vwPlannerSettings: ['Planner settings', 'إعدادات الأجندة'],
    vwShowWeekends: ['Show weekends', 'اعرض الويك إند'], vwDismiss: ['Dismiss', 'اقفل'],
    vwAllDay: ['All day', 'طول اليوم'],

    /* split screen + switch boards */
    vwResize: ['Resize panel', 'غيّر عرض الجزء ده'], vwKeepOne: ['Keep at least one panel open', 'لازم جزء واحد على الأقل يفضل مفتوح'],
    vwSwitchH: ['Switch boards', 'غيّر البورد'], vwSearchBoards: ['Search your boards', 'دوّر في البوردات بتاعتك'],
    vwStarredH: ['Starred boards', 'البوردات المتعلّم عليها'], vwRecentH: ['Recent boards', 'بوردات فتحتها قريب'], vwYourWs: ['Your Workspaces', 'مساحات العمل بتاعتك'],
    vwCurrentBoard: ['Current board', 'البورد ده'], vwViewAll: ['View all boards', 'اعرض كل البوردات'], vwCreateBoard: ['Create new board', 'اعمل بورد جديد'],
    vwNoBoards: ['No boards match “{x}”', 'مفيش بوردات فيها «{x}»'],
    vwStar: ['Star {x}', 'علّم على {x}'], vwUnstar: ['Unstar {x}', 'شيل العلامة من {x}']
  });
})();
