/* gtmworks Plan board · interface strings. English = Trello's wording; Arabic = Egyptian, as a team says it.
   Product names (gtmworks, Power-Ups, checklist) stay as the team writes them. Later parts ADD keys. */
(function () {
  const S = {
    /* general */
    close: ['Close', 'اقفل'], back: ['Back', 'رجوع'], cancel: ['Cancel', 'إلغاء'], save: ['Save', 'احفظ'], del: ['Delete', 'امسح'],
    remove: ['Remove', 'شيل'], create: ['Create', 'اعمل'], add: ['Add', 'ضيف'], edit: ['Edit', 'عدّل'], copy: ['Copy', 'انسخ'],
    copied: ['Copied to clipboard', 'اتنسخ'], undo: ['Undo', 'تراجع'], send: ['Send', 'ابعت'], name: ['Name', 'الاسم'], title: ['Title', 'العنوان'],
    board: ['Board', 'البورد'], list: ['List', 'اللستة'], position: ['Position', 'المكان'], top: ['Top', 'فوق'], bottom: ['Bottom', 'تحت'],
    current: ['(current)', '(الحالية)'], none: ['None', 'من غير'], you: ['(you)', '(إنت)'], more: ['More…', 'أكتر…'],

    /* top bar */
    switchTo: ['Switch to…', 'روح على…'], switchToH: ['Switch to', 'روح على'], logoHome: ['Go to your boards', 'روح للبوردات بتاعتك'],
    search: ['Search', 'دوّر'], createBtn: ['Create', 'جديد'], whatsNew: ["What's new", 'الجديد'], notifications: ['Notifications', 'الإشعارات'],
    infoMenu: ['Open information menu', 'افتح قايمة المعلومات'], accountMenu: ['Open member menu', 'افتح قايمة الحساب'],
    appPlanBoard: ['Plan board', 'بورد الخطة'], appBoards: ['Boards', 'البوردات'], appWorkspace: ['Workspace', 'مساحة العمل'],
    appAutomation: ['Automation', 'الأتمتة'], appPowerUps: ['Power-Ups', 'Power-Ups'], appAccount: ['Account', 'الحساب'], youAreHere: ['You are here', 'إنت هنا'],

    /* create menu */
    createBoardAI: ['Create board with AI', 'اعمل بورد بالذكاء الاصطناعي'],
    createBoardAISub: ['Start with an idea. AI builds a board tailored to you instantly.', 'ابدأ بفكرة، والذكاء الاصطناعي يبنيلك بورد على مقاسك على طول.'],
    createBoard: ['Create board', 'اعمل بورد'],
    createBoardSub: ['A board is made up of cards ordered on lists. Use it to manage projects, track information, or organize anything.', 'البورد عبارة عن كروت مترتبة في لستات. استخدمه تدير بيه مشاريع، تتابع معلومات، أو تنظّم أي حاجة.'],
    startTemplate: ['Start with a template', 'ابدأ من تمبليت'], startTemplateSub: ['Get started faster with a board template.', 'ابدأ أسرع ببورد جاهز.'],
    boardTitle: ['Board title', 'اسم البورد'], boardTitleReq: ['👋 Board title is required', 'لازم تكتب اسم للبورد'], boardTitleReqPlain: ['Board title is required', 'لازم تكتب اسم للبورد'],
    background: ['Background', 'الخلفية'], workspace: ['Workspace', 'مساحة العمل'], visibility: ['Visibility', 'مين يشوفه'],
    describeIdea: ['Describe your idea', 'اوصف فكرتك'], describeIdeaPh: ['A content calendar for our December campaigns…', 'مثلاً: كالندر محتوى لحملات ديسمبر…'],
    generateBoard: ['Generate board', 'طلّع البورد'], boardCreated: ['Board created: {x}', 'البورد اتعمل: {x}'], boardDrafting: ['Building a board from your idea…', 'بنجهّزلك بورد من فكرتك…'],
    tplBusiness: ['Business', 'بيزنس'], tplDesign: ['Design', 'تصميم'], tplEducation: ['Education', 'تعليم'], tplMarketing: ['Marketing', 'تسويق'],
    tplPM: ['Project management', 'إدارة مشاريع'], tplRemote: ['Remote work', 'شغل من البيت'], tplCategories: ['Categories', 'الأقسام'],
    tplContent: ['Content calendar', 'كالندر المحتوى'], tplLaunch: ['Campaign launch', 'إطلاق حملة'], tplWeekly: ['Weekly team meeting', 'اجتماع الفريق الأسبوعي'],
    tplSeeAll: ['Browse the full template gallery', 'شوف كل التمبليتس'], useTemplate: ['Use template', 'استخدم التمبليت'],

    /* notifications */
    onlyUnread: ['Only show unread', 'اللي ما اتقراش بس'], markAllRead: ['Mark all as read', 'علّم الكل إنه اتقرا'],
    notifSettings: ['Notification settings', 'إعدادات الإشعارات'], noUnread: ['No unread notifications', 'مفيش إشعارات جديدة'],
    nfMention: ['mentioned you on', 'عمل لك منشن على'], nfAdded: ['added you to', 'ضافك على'], nfDue: ['changed the due date to Dec 10 on', 'غيّر الميعاد لـ 10 ديسمبر على'],
    nfComment1: ['@gtmworks the copy is ready, check the second slide please', '@gtmworks الكوبي جاهز، بص على السلايد التانية لو سمحت'],
    when2h: ['2 hours ago', 'من ساعتين'], whenYest: ['Yesterday at 6:40 PM', 'امبارح الساعة 6:40 م'], whenDec7: ['Dec 7 at 11:05 AM', '7 ديسمبر الساعة 11:05 ص'],
    newsTitle1: ['Plan your day beside the board', 'خطط يومك جنب البورد'], newsBody1: ['Open Inbox and Planner from the bar at the bottom of the board.', 'افتح الوارد والأجندة من الشريط اللي تحت البورد.'],
    newsTitle2: ['Label names on every card', 'أسماء الليبلز على كل كارت'], newsBody2: ['Click any label, or press ;, to show or hide label names.', 'دوس على أي ليبل، أو دوس ; عشان تعرض أسماء الليبلز أو تخفيها.'],

    /* information menu */
    tip1: ['Press E on a card to quick edit it.', 'دوس E على أي كارت عشان تعدّله بسرعة.'],
    tip2: ['Press ; to show or hide label names on every card.', 'دوس ; عشان تعرض أو تخفي أسماء الليبلز على كل الكروت.'],
    tip3: ['Hold Shift and scroll to move the board sideways.', 'دوس Shift واعمل سكرول عشان البورد يتحرك يمين وشمال.'],
    newTip: ['Get a new tip.', 'هات نصيحة تانية.'], kbShortcuts: ['Keyboard shortcuts', 'اختصارات الكيبورد'], templatesLink: ['Templates', 'التمبليتس'],
    helpLink: ['Help', 'المساعدة'], privacyLink: ['Privacy', 'الخصوصية'],

    /* account menu */
    accountH: ['Account', 'الحساب'], switchAccounts: ['Switch accounts', 'غيّر الحساب'], manageAccount: ['Manage account', 'إدارة الحساب'],
    profileVis: ['Profile and visibility', 'البروفايل ومين يشوفه'], activity: ['Activity', 'النشاط'], cards: ['Cards', 'الكروت'], settings: ['Settings', 'الإعدادات'],
    theme: ['Theme', 'الشكل'], createWorkspace: ['Create Workspace', 'اعمل مساحة عمل'], help: ['Help', 'المساعدة'], shortcuts: ['Shortcuts', 'الاختصارات'],
    logout: ['Log out', 'اخرج'], themeLight: ['Light', 'فاتح'], themeDark: ['Dark', 'غامق'], themeSystem: ['Match browser', 'زي المتصفح'],
    loggedOut: ['Logging out is not part of this prototype.', 'الخروج مش جزء من البروتوتايب ده.'],

    /* search */
    recentBoards: ['Recent boards', 'بوردات فتحتها قريب'], recentCards: ['Recent cards', 'كروت فتحتها قريب'], boardsH: ['Boards', 'البوردات'],
    noResults: ['No cards or boards match “{x}”', 'مفيش كروت ولا بوردات فيها «{x}»'], advancedSearch: ['Advanced search', 'بحث متقدم'], inList: ['in {x}', 'في {x}'],
    searchHint: ['Type to search cards and boards', 'اكتب عشان تدوّر في الكروت والبوردات'],

    /* board header */
    renameBoard: ['Rename board', 'غيّر اسم البورد'], views: ['Views', 'طرق العرض'], viewBoard: ['Board', 'البورد'], viewTable: ['Table', 'جدول'],
    viewCalendar: ['Calendar', 'كالندر'], viewTimeline: ['Timeline', 'تايم لاين'], viewDashboard: ['Dashboard', 'داشبورد'], viewMap: ['Map', 'خريطة'],
    workspaceViews: ['Workspace views', 'طرق عرض مساحة العمل'], boardMembers: ['Board members', 'أعضاء البورد'], powerUps: ['Power-Ups', 'Power-Ups'],
    automation: ['Automation', 'الأتمتة'], filterCards: ['Filter cards', 'فلتر الكروت'], starBoard: ['Star or unstar board', 'علّم البورد بنجمة أو شيلها'],
    share: ['Share', 'شارك'], showMenu: ['Show menu', 'القايمة'], watching: ['You are watching this board', 'إنت متابع البورد ده'],
    viewProfile: ['View profile', 'افتح البروفايل'], removeFromBoard: ['Remove from board', 'شيله من البورد'], admin: ['Admin', 'أدمن'],

    /* filter */
    filter: ['Filter', 'فلتر'], keyword: ['Keyword', 'كلمة'], keywordPh: ['Enter a keyword…', 'اكتب كلمة…'],
    keywordHelp: ['Search cards, members, labels, and more.', 'دوّر في الكروت والأعضاء والليبلز وغيرهم.'], members: ['Members', 'الأعضاء'],
    noMembers: ['No members', 'من غير أعضاء'], assignedMe: ['Cards assigned to me', 'الكروت اللي عليّا'], selectMembers: ['Select members', 'اختار أعضاء'],
    cardStatus: ['Card status', 'حالة الكارت'], markedComplete: ['Marked as complete', 'متعلّم إنه خلص'], notMarkedComplete: ['Not marked as complete', 'لسه ما خلصش'],
    dueDate: ['Due date', 'الميعاد'], noDates: ['No dates', 'من غير مواعيد'], overdue: ['Overdue', 'ميعاده فات'], dueNextDay: ['Due in the next day', 'ميعاده خلال يوم'],
    dueNextWeek: ['Due in the next week', 'ميعاده خلال أسبوع'], dueNextMonth: ['Due in the next month', 'ميعاده خلال شهر'], labels: ['Labels', 'الليبلز'],
    noLabels: ['No labels', 'من غير ليبلز'], selectLabels: ['Select labels', 'اختار ليبلز'], act1w: ['Active in the last week', 'اتحرك آخر أسبوع'],
    act2w: ['Active in the last two weeks', 'اتحرك آخر أسبوعين'], act4w: ['Active in the last four weeks', 'اتحرك آخر 4 أسابيع'],
    actNone: ['Without activity in the last four weeks', 'ما اتحركش آخر 4 أسابيع'], matchAny: ['Any match', 'أي تطابق'],
    matchAnySub: ['Matches any label and any member', 'يطابق أي ليبل وأي عضو'], matchAll: ['Exact match', 'تطابق كامل'],
    matchAllSub: ['Matches all labels and all members', 'يطابق كل الليبلز وكل الأعضاء'], cardsMatch: ['{n} cards match filters', '{n} كارت مطابقين للفلتر'],
    clearAll: ['Clear all', 'امسح الكل'], filtersOn: ['Filters are on', 'الفلتر شغال'], noMatchInList: ['No cards match the filters', 'مفيش كروت مطابقة للفلتر'],

    /* visibility */
    changeVis: ['Change visibility', 'غيّر مين يشوف البورد'], visPrivate: ['Private', 'خاص'],
    visPrivateSub: ['Only board members can see this board. Workspace admins can close the board or remove members.', 'أعضاء البورد بس اللي يشوفوه. أدمنز مساحة العمل يقدروا يقفلوا البورد أو يشيلوا أعضاء.'],
    visWorkspace: ['Workspace', 'مساحة العمل'], visWorkspaceSub: ['All members of the gtmworks Workspace can see and edit this board.', 'كل أعضاء مساحة عمل gtmworks يقدروا يشوفوا البورد ويعدّلوا فيه.'],
    visOrg: ['Organization', 'المؤسسة'], visOrgSub: ['All members of the organization can see this board.', 'كل أعضاء المؤسسة يقدروا يشوفوا البورد.'],
    visPublic: ['Public', 'عام'], visPublicSub: ['Anyone on the internet can see this board. Only board members can edit.', 'أي حد على الإنترنت يقدر يشوف البورد. أعضاء البورد بس اللي يعدّلوا.'],
    visibleTo: ['{x} visible', 'ظاهر: {x}'],

    /* share dialog */
    shareBoard: ['Share board', 'شارك البورد'], emailOrName: ['Email address or name', 'إيميل أو اسم'], roleMember: ['Member', 'عضو'],
    roleAdmin: ['Admin', 'أدمن'], roleObserver: ['Observer', 'متفرج'], shareWithLink: ['Share this board with a link', 'شارك البورد بلينك'],
    createLink: ['Create link', 'اعمل لينك'], copyLink: ['Copy link', 'انسخ اللينك'], deleteLink: ['Delete link', 'امسح اللينك'],
    linkJoinAs: ['Anyone with the link can join as a member', 'أي حد معاه اللينك يقدر يدخل كعضو'], joinRequests: ['Join requests', 'طلبات الانضمام'],
    noJoinRequests: ['There are no requests to join this board.', 'مفيش طلبات انضمام للبورد ده.'], wsAdmin: ['Workspace admin', 'أدمن مساحة العمل'],
    wsMember: ['Workspace member', 'عضو في مساحة العمل'], leaveBoard: ['Leave board', 'اخرج من البورد'], invited: ['Invitation sent to {x}', 'الدعوة اتبعتت لـ {x}'],
    enterEmail: ['Enter an email address or a name', 'اكتب إيميل أو اسم'],

    /* board menu */
    menu: ['Menu', 'القايمة'], aboutBoard: ['About this board', 'عن البورد'], aboutSub: ['Add a description to your board', 'ضيف وصف للبورد'],
    visRow: ['Visibility: {x}', 'مين يشوفه: {x}'], printExport: ['Print, export, and share', 'اطبع، صدّر، وشارك'], star: ['Star', 'علّم بنجمة'], unstar: ['Unstar', 'شيل النجمة'],
    changeBg: ['Change background', 'غيّر الخلفية'], customFields: ['Custom Fields', 'حقول مخصصة'], stickers: ['Stickers', 'الاستيكرز'],
    makeTemplate: ['Make template', 'خلّيه تمبليت'], archivedItems: ['Archived items', 'الأرشيف'], watch: ['Watch', 'تابع'], copyBoard: ['Copy board', 'انسخ البورد'],
    emailToBoard: ['Email-to-board', 'ابعت للبورد بالإيميل'], closeBoard: ['Close board', 'اقفل البورد'], reportAbuse: ['Report abuse', 'بلّغ عن إساءة'],
    boardAdmins: ['Board admins', 'أدمنز البورد'], description: ['Description', 'الوصف'],
    descPh: ["Add a description to let your teammates know what this board is used for. You'll get bonus points if you add instructions for how to collaborate!", 'اكتب وصف يعرّف الفريق البورد ده بيستخدم في إيه. ولو كتبت إزاي نشتغل عليه سوا يبقى أحسن!'],
    editProfile: ['Edit profile info', 'عدّل بيانات البروفايل'],
    linkToBoard: ['Link to this board', 'لينك البورد'], visNote: ['All members of the Workspace can see and edit this board.', 'كل أعضاء مساحة العمل يقدروا يشوفوا البورد ويعدّلوا فيه.'],
    print: ['Print', 'اطبع'], exportCsv: ['Export as CSV', 'صدّر CSV'], exportJson: ['Export as JSON', 'صدّر JSON'], showQr: ['Show QR code', 'اعرض كود الـ QR'],
    qrCode: ['QR code', 'كود QR'], qrNote: ['Scan to open this board on your phone.', 'امسحه عشان تفتح البورد من موبايلك.'], download: ['Download', 'نزّله'],
    exported: ['Export ready: {x}', 'التصدير جاهز: {x}'],
    permissions: ['Permissions', 'الصلاحيات'], commenting: ['Commenting', 'التعليقات'], addRemove: ['Adding and removing members', 'إضافة وشيل الأعضاء'],
    wsEditing: ['Workspace editing', 'تعديل مساحة العمل'], wsEditingSub: ['Any Workspace member can edit and join this board.', 'أي عضو في مساحة العمل يقدر يعدّل ويدخل البورد.'],
    completeStatus: ['Complete status', 'علامة الإنجاز'], showComplete: ['Show complete status on card front', 'اعرض علامة الإنجاز على وش الكارت'],
    covers: ['Covers', 'الكفرات'], coversEnabled: ['Card covers enabled', 'كفرات الكروت شغالة'], coversSub: ['Show image attachments and colors on the front of cards.', 'اعرض الصور والألوان على وش الكروت.'],
    collections: ['Collections', 'المجموعات'], collectionsSub: ['Group this board with others by team, topic, or project.', 'جمّع البورد ده مع بوردات تانية حسب الفريق أو الموضوع أو المشروع.'],
    addToCollection: ['Add to a collection', 'ضيفه لمجموعة'], optDisabled: ['Disabled', 'مقفولة'], optObservers: ['Observers', 'المتفرجين'], optMembers: ['Members', 'الأعضاء'],
    optWsMembers: ['Workspace members', 'أعضاء مساحة العمل'], optAnyone: ['Any gtmworks user', 'أي حد على gtmworks'], optAdmins: ['Admins', 'الأدمنز'], optAllMembers: ['All members', 'كل الأعضاء'],
    photos: ['Photos', 'صور'], colors: ['Colors', 'ألوان'], custom: ['Custom', 'مخصص'], uploadBg: ['Upload a background image', 'ارفع صورة خلفية'],
    photosNote: ['Photos are drawn patterns in this prototype.', 'الصور هنا رسومات بديلة في البروتوتايب ده.'],
    searchLabels: ['Search labels…', 'دوّر في الليبلز…'], createLabel: ['Create a new label', 'اعمل ليبل جديد'], colorblindOn: ['Enable colorblind friendly mode', 'شغّل الوضع المناسب لعمى الألوان'],
    colorblindOff: ['Disable colorblind friendly mode', 'اقفل الوضع المناسب لعمى الألوان'], editLabel: ['Edit label', 'عدّل الليبل'], selectColor: ['Select a color', 'اختار لون'],
    removeColor: ['Remove color', 'شيل اللون'], labelColor: ['Color: {x}, title: {y}', 'اللون: {x}، العنوان: {y}'], noTitle: ['none', 'من غير'],
    stickersNote: ['Drag a sticker onto a card.', 'اسحب استيكر وحطّه على أي كارت.'], stickerStandard: ['Standard stickers', 'الاستيكرز الأساسية'], stickerTeam: ['Team pack', 'باكدج الفريق'],
    stickerAdded: ['Sticker added to {x}', 'الاستيكر اتحط على {x}'],
    cfIntro: ['Select “New field” to build a completely customizable field. Fields will be added to every card on the board.', 'دوس «حقل جديد» عشان تعمل حقل على مزاجك. الحقول هتتضاف لكل كارت في البورد.'],
    suggestedFields: ['Suggested fields', 'حقول مقترحة'], newField: ['New field', 'حقل جديد'], type: ['Type', 'النوع'], showOnFront: ['Show field on front of card', 'اعرض الحقل على وش الكارت'],
    cfText: ['Text', 'نص'], cfNumber: ['Number', 'رقم'], cfDate: ['Date', 'تاريخ'], cfCheckbox: ['Checkbox', 'صح وغلط'], cfDropdown: ['Dropdown', 'قايمة اختيارات'],
    cfPlatform: ['Platform', 'المنصة'], cfPublishDate: ['Publish date', 'ميعاد النشر'], cfPriority: ['Priority', 'الأولوية'], cfStatus: ['Status', 'الحالة'], cfRisk: ['Risk', 'المخاطرة'], cfEffort: ['Effort', 'المجهود'],
    cfOptions: ['Options', 'الاختيارات'], cfAddOption: ['Add item…', 'ضيف اختيار…'], cfDeleteField: ['Delete field', 'امسح الحقل'],
    makeTemplateSub: ['Make this board a template so your team can start new boards from it.', 'خلّي البورد ده تمبليت عشان الفريق يبدأ منه بوردات جديدة.'],
    templateOn: ['This board is a template.', 'البورد ده بقى تمبليت.'], convertBack: ['Convert to board', 'رجّعه بورد عادي'], templateTag: ['Template', 'تمبليت'],
    all: ['All', 'الكل'], comments: ['Comments', 'التعليقات'], searchArchive: ['Search archive…', 'دوّر في الأرشيف…'], switchToLists: ['Lists', 'اللستات'],
    switchToCards: ['Cards', 'الكروت'], past7: ['Past 7 days', 'آخر 7 أيام'], archived: ['Archived', 'في الأرشيف'], restore: ['Restore', 'رجّعه'],
    noArchivedCards: ['No archived cards', 'مفيش كروت في الأرشيف'], noArchivedLists: ['No archived lists', 'مفيش لستات في الأرشيف'],
    bulkTip: ['Tip: select cards with Shift + click, then press E for bulk actions.', 'نصيحة: اختار كروت بـ Shift + كليك، وبعدين دوس E عشان تعمل حاجة للكل.'],
    deleteCardQ: ['Delete card?', 'تمسح الكارت؟'], deleteCardSub: ["All actions will be removed from the activity feed and you won't be able to re-open the card. There is no undo.", 'كل اللي حصل على الكارت هيتشال من النشاط ومش هتقدر تفتحه تاني. مفيش تراجع.'],
    keepCards: ['Keep cards', 'خلّي الكروت'], keepTemplates: ['Keep templates', 'خلّي التمبليتس'],
    copyBoardNote: ['Activity, comments, and members will not be copied to the new board.', 'النشاط والتعليقات والأعضاء مش هيتنسخوا للبورد الجديد.'], copyOf: ['{x} (copy)', '{x} (نسخة)'],
    yourEmail: ['Your email address for this board', 'الإيميل بتاع البورد ده'], emailedCards: ['Your emailed cards appear in…', 'الكروت اللي هتبعتها هتظهر في…'],
    generateEmail: ['Generate a new email address', 'اعمل إيميل جديد'], emailTip: ["Tip: Don't share this email address. Anyone who has it can add cards as you.", 'نصيحة: ما تشاركش الإيميل ده مع حد. أي حد معاه يقدر يضيف كروت باسمك.'],
    newEmailMade: ['New email address generated', 'اتعمل إيميل جديد'],
    closeBoardQ: ['Close board?', 'تقفل البورد؟'], closeBoardSub: ['You can find and reopen closed boards at the bottom of your boards page.', 'تقدر تلاقي البوردات المقفولة وتفتحها تاني من آخر صفحة البوردات.'],
    boardIsClosed: ['This board is closed.', 'البورد ده مقفول.'], reopenBoard: ['Reopen board', 'افتح البورد تاني'], deleteBoardForever: ['Permanently delete board', 'امسح البورد نهائي'],
    reportSub: ["Tell us what's wrong with this board. Our team will review it.", 'قولنا إيه المشكلة في البورد ده، والفريق هيراجعه.'], reportSent: ['Report sent', 'البلاغ اتبعت'],
    whatsWrong: ["What's wrong?", 'إيه المشكلة؟'],

    /* list */
    listActions: ['List actions', 'أوامر اللستة'], addCard: ['Add card', 'ضيف كارت'], addACard: ['Add a card', 'ضيف كارت'], copyList: ['Copy list', 'انسخ اللستة'],
    moveList: ['Move list', 'انقل اللستة'], moveAllCards: ['Move all cards in this list', 'انقل كل كروت اللستة'], moveAllCardsH: ['Move all cards in list', 'انقل كل كروت اللستة'],
    sortBy: ['Sort by', 'رتّب حسب'], sortList: ['Sort list', 'رتّب اللستة'], pinList: ['Pin list', 'ثبّت اللستة'], unpinList: ['Unpin list', 'فك تثبيت اللستة'],
    changeListColor: ['Change list color', 'غيّر لون اللستة'], whenCardAdded: ['When a card is added to the list', 'لما كارت يتضاف للستة'],
    everyDaySort: ['Every day, sort list by', 'كل يوم، رتّب اللستة حسب'], everyMondaySort: ['Every Monday, sort list by', 'كل اتنين، رتّب اللستة حسب'],
    createRule: ['Create a rule', 'اعمل قاعدة'], archiveList: ['Archive this list', 'ودّي اللستة للأرشيف'], archiveAllCards: ['Archive all cards in this list', 'ودّي كل كروت اللستة للأرشيف'],
    archiveAllQ: ['Archive all cards in this list?', 'تودّي كل كروت اللستة للأرشيف؟'],
    archiveAllSub: ['This will remove all the cards in this list from the board. To view archived cards and bring them back to the board, click “Menu” > “Archived items.”', 'كده كل كروت اللستة هتتشال من البورد. عشان تشوفها أو ترجّعها، افتح «القايمة» ← «الأرشيف».'],
    archiveAll: ['Archive all', 'ودّيهم الأرشيف'], listArchived: ['List archived', 'اللستة راحت الأرشيف'], cardsArchived: ['{n} cards archived', '{n} كارت راحوا الأرشيف'],
    createListBtn: ['Create list', 'اعمل اللستة'], move: ['Move', 'انقل'], dateNewest: ['Date created (newest first)', 'تاريخ الإنشاء (الأحدث الأول)'],
    dateOldest: ['Date created (oldest first)', 'تاريخ الإنشاء (الأقدم الأول)'], cardNameAlpha: ['Card name (alphabetically)', 'اسم الكارت (أبجدي)'],
    sortDue: ['Due date', 'الميعاد'], collapseList: ['Collapse list', 'صغّر اللستة'], expandList: ['Expand list', 'كبّر اللستة'], moreOn: ['More actions on {x}', 'أوامر أكتر على {x}'],
    fromTemplate: ['Create from template…', 'اعمل من تمبليت…'], cardTemplates: ['Card templates', 'تمبليتس الكروت'],
    noTemplates: ["You don't have any templates. Create a template to make copying cards easy.", 'معندكش تمبليتس. اعمل تمبليت عشان تنسخ الكروت بسهولة.'],
    createTemplate: ['Create a new template', 'اعمل تمبليت جديد'], templateCard: ['This card is a template.', 'الكارت ده تمبليت.'], newTemplateName: ['New template', 'تمبليت جديد'],
    listColorNames: ['Green|Yellow|Orange|Red|Purple|Blue|Sky|Lime|Pink|Black', 'أخضر|أصفر|برتقاني|أحمر|بنفسجي|أزرق|لبني|ليموني|بمبي|أسود'],
    ruleSaved: ['Rule added: {x}', 'القاعدة اتضافت: {x}'],

    /* composer and lists */
    enterTitle: ['Enter a title or paste a link', 'اكتب عنوان أو حط لينك'], addCardBtn: ['Add card', 'ضيف الكارت'], cancelNewCard: ['Cancel new card', 'إلغاء الكارت الجديد'],
    addAnotherList: ['Add another list', 'ضيف لستة تانية'], addAList: ['Add a list', 'ضيف لستة'], enterListName: ['Enter list name…', 'اكتب اسم اللستة…'], addListBtn: ['Add list', 'ضيف اللستة'],

    /* card front */
    editCard: ['Edit card', 'عدّل الكارت'], markComplete: ['Mark this card complete', 'علّم الكارت إنه خلص'], markIncomplete: ['Mark this card incomplete', 'شيل علامة الإنجاز'],
    hasDesc: ['This card has a description.', 'الكارت ده فيه وصف.'], commentsN: ['Comments', 'تعليقات'], attachN: ['Attachments', 'مرفقات'], checklistN: ['Checklist items', 'بنود الـ checklist'],
    dueSoonL: ['This card is due soon.', 'ميعاد الكارت قرّب.'], overdueL: ['This card is overdue.', 'ميعاد الكارت فات.'], doneL: ['This card is complete.', 'الكارت خلص.'],
    dueLaterL: ['This card is due later.', 'ميعاد الكارت لسه بدري.'], watchingCard: ['You are watching this card.', 'إنت متابع الكارت ده.'], unreadN: ['Unread notifications', 'إشعارات ما اتقرتش'],
    labelToggle: ['Show or hide label names', 'اعرض أو اخفي أسماء الليبلز'], cardAdded: ['Card added', 'الكارت اتضاف'],

    /* quick editor + its popovers */
    openCard: ['Open card', 'افتح الكارت'], editLabels: ['Edit labels', 'عدّل الليبلز'], changeMembers: ['Change members', 'غيّر الأعضاء'], changeCover: ['Change cover', 'غيّر الكفر'],
    editDates: ['Edit dates', 'عدّل المواعيد'], moveCard: ['Move', 'انقل'], copyCard: ['Copy card', 'انسخ الكارت'], copyLinkCard: ['Copy link', 'انسخ اللينك'], mirror: ['Mirror', 'نسخة مرآية'],
    archiveCard: ['Archive', 'ودّيه الأرشيف'], linkCopied: ['Link copied to clipboard', 'اللينك اتنسخ'], cardArchived: ['Card archived', 'الكارت راح الأرشيف'],
    searchMembers: ['Search members', 'دوّر على عضو'], cardMembers: ['Card members', 'أعضاء الكارت'], coverH: ['Cover', 'الكفر'], size: ['Size', 'الحجم'],
    attachmentsH: ['Attachments', 'المرفقات'], uploadCover: ['Upload a cover image', 'ارفع صورة كفر'], removeCover: ['Remove cover', 'شيل الكفر'],
    coverTip: ['Tip: Drag an image on to the card to upload it.', 'نصيحة: اسحب صورة على الكارت عشان ترفعها.'], datesH: ['Dates', 'المواعيد'], startDate: ['Start date', 'ميعاد البداية'],
    dueDateL: ['Due date', 'ميعاد التسليم'], recurring: ['Recurring', 'يتكرر'], never: ['Never', 'لا'], daily: ['Daily', 'كل يوم'], weekly: ['Weekly on Wednesday', 'كل أسبوع يوم الأربع'],
    monthly: ['Monthly on the 9th', 'كل شهر يوم 9'], reminder: ['Set due date reminder', 'فكّرني بالميعاد'], atDue: ['At time of due date', 'وقت الميعاد'], min5: ['5 Minutes before', 'قبلها بـ 5 دقايق'],
    hour1: ['1 Hour before', 'قبلها بساعة'], day1: ['1 Day before', 'قبلها بيوم'], day2: ['2 Days before', 'قبلها بيومين'],
    reminderNote: ['Reminders will be sent to all members and watchers of this card.', 'التذكير هيروح لكل أعضاء الكارت واللي متابعينه.'], time: ['Time', 'الوقت'],
    moveCardH: ['Move card', 'انقل الكارت'], inboxTab: ['Inbox', 'الوارد'], boardTab: ['Board', 'بورد'], selectDest: ['Select destination', 'اختار هتروح فين'],
    copyCardH: ['Copy card', 'انسخ الكارت'], keep: ['Keep…', 'خلّي…'], checklists: ['Checklists', 'الـ checklists'], attachmentsK: ['Attachments', 'المرفقات'], commentsK: ['Comments', 'التعليقات'],
    stickersK: ['Stickers', 'الاستيكرز'], copyTo: ['Copy to…', 'انسخ لـ…'], createCard: ['Create card', 'اعمل الكارت'], mirrorH: ['Mirror card', 'نسخة مرآية للكارت'],
    mirrorNote: ['Only people with access to this board will be able to view this mirror card.', 'اللي عندهم صلاحية على البورد ده بس هما اللي هيشوفوا النسخة المرآية.'],
    mirrorAdded: ['Mirror card added to {x}', 'النسخة المرآية اتضافت في {x}'], cardCopied: ['Card copied to {x}', 'الكارت اتنسخ في {x}'], cardMoved: ['Card moved to {x}', 'الكارت اتنقل لـ {x}'],
    inboxNote: ['Only visible to you', 'إنت بس اللي بتشوفه'],

    /* bottom bar + switches */
    inbox: ['Inbox', 'الوارد'], planner: ['Planner', 'الأجندة'], boardNav: ['Board', 'البورد'], switchBoards: ['Switch boards', 'غيّر البورد'],
    swColours: ['Colours', 'الألوان'], swOriginal: ['Original', 'الأصلي'], swLanguage: ['Language', 'اللغة'], swTheme: ['Theme', 'الشكل']
  };

  const MONTHS = {
    en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
  };
  const MONTHS_LONG = {
    en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    ar: MONTHS.ar
  };
  const DOW = { en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], ar: ['حد', 'اتنين', 'تلات', 'أربع', 'خميس', 'جمعة', 'سبت'] };

  window.GWStrings = { S, MONTHS, MONTHS_LONG, DOW };
})();
