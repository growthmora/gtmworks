/* gtmworks Plan board · Part D core: boards home, the settings shell (Personal Settings + Workspace),
   workspace pages (Boards, Members, Settings, Table, Calendar, Export) and the account pages.
   Part D ADDS this file; it reads GW.data from board.js and the popover / dialog engine from shell.js. */
(function () {
  const GW = window.GW, t = GW.t, esc = GW.esc, icon = GW.icon, Pop = GW.Pop, H = GW.HREF;
  const S = window.GWStrings.S, I = window.GWIcons;
  const add = o => { for (const k in o) if (!(k in S)) S[k] = o[k]; };
  const D = (GW.D = GW.D || {});

  /* ───────── our own extra line icons (16px box, 1.5 stroke, same family as icons.js) ───────── */
  Object.entries({
    history: '<path d="M2.75 8a5.25 5.25 0 1 0 1.6-3.8"/><path d="M2.5 2.75v2.5H5"/><path d="M8 5.25V8l2 1.25"/>',
    hexagon: '<path d="M8 1.75 13.5 4.9v6.2L8 14.25 2.5 11.1V4.9z"/><circle cx="8" cy="8" r="2"/>',
    flask: '<path d="M6.25 2.5h3.5M6.75 2.5v4L3.5 12.25a1 1 0 0 0 .9 1.5h7.2a1 1 0 0 0 .9-1.5L9.25 6.5v-4"/><path d="M4.75 10h6.5"/>',
    video: '<rect x="2" y="4" width="8.5" height="8" rx="1.5"/><path d="m10.5 7 3.5-2v6l-3.5-2"/>',
    play: '<path d="M5 3.5v9l7-4.5z" fill="currentColor"/>',
    sparkles: '<path d="M6 2.5 7 5.5 10 6.5 7 7.5 6 10.5 5 7.5 2 6.5 5 5.5z"/><path d="M11.5 9.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/>',
    list: '<path d="M5.5 4h8M5.5 8h8M5.5 12h8"/><path d="M2.5 4h.1M2.5 8h.1M2.5 12h.1"/>',
    cursor: '<path d="M3.5 2.5 12.5 7 8.5 8.5 7 12.5z"/><path d="m8.5 8.5 4 4"/>',
    bulb: '<path d="M6 11.5h4M6.5 13.5h3"/><path d="M5.25 9.5a4 4 0 1 1 5.5 0c-.5.5-.75 1-.75 2h-4c0-1-.25-1.5-.75-2z"/>',
    report: '<rect x="3" y="2" width="10" height="12" rx="1.5"/><path d="M5.5 10.5V9M8 10.5V6.5M10.5 10.5V8"/>',
    feedback: '<path d="M2.5 3h11v8h-6.5L4 13.5V11H2.5z"/><path d="M5.5 6h5M5.5 8.25h3"/>',
    hashmark: '<path d="M6 2.5 5 13.5M11 2.5l-1 11M2.75 6h11M2.25 10h11"/>',
    dueClock: '<rect x="2.5" y="3.5" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3"/><path d="M8 8.5v2l1.25.75"/>',
    btnIcon: '<rect x="2" y="4.5" width="12" height="7" rx="3.5"/><path d="M6 8h4"/>',
    tagMove: '<path d="M2.5 8h9M8.5 4.5 12 8l-3.5 3.5"/><path d="M13.5 3v10"/>',
    rocket: '<path d="M9.5 2.5c2.5 0 4 1.5 4 4L9 11 5 7z"/><path d="M5 7 3 7.5 2.5 9.5l2-.5M9 11l-.5 2-2 .5.5-2"/><circle cx="10" cy="6" r="1"/>',
    heart: '<path d="M8 13.25S2.5 10 2.5 6.25a2.75 2.75 0 0 1 5.5-.9 2.75 2.75 0 0 1 5.5.9C13.5 10 8 13.25 8 13.25z"/>',
    smile: '<circle cx="8" cy="8" r="5.75"/><path d="M5.75 9.5a2.75 2.75 0 0 0 4.5 0M6 6.5h.1M10 6.5h.1"/>',
    thumb: '<path d="M5.5 7v6.5H3V7zM5.5 7l2.5-4.5a1.25 1.25 0 0 1 1.75 1.5L9 6.5h3.25a1.25 1.25 0 0 1 1.2 1.6l-1.2 4.4a1.25 1.25 0 0 1-1.2 1H5.5"/>',
    vote: '<path d="M3.5 8.5 8 3.5l4.5 5H10v4H6v-4z"/>',
    aging: '<circle cx="8" cy="8" r="5.75"/><path d="M8 2.25v5.75l4 2.5"/>',
    mapPin: '<path d="M8 14s4.5-4.25 4.5-7.75a4.5 4.5 0 0 0-9 0C3.5 9.75 8 14 8 14z"/><circle cx="8" cy="6.25" r="1.5"/>',
    limit: '<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M5.5 10.5h5M5.5 7.5h5M5.5 4.5h2"/>'
  }).forEach(([k, v]) => { if (!I.paths[k]) I.paths[k] = v; });

  add({
    /* shell */
    dPersonal: ['Personal Settings', 'إعداداتك الشخصية'], dProfile: ['Profile and Visibility', 'البروفايل ومين يشوفه'], dApps: ['Applications', 'التطبيقات'],
    dAiSettings: ['AI Settings', 'إعدادات الـ AI'], dLabs: ['Labs', 'التجارب'], dWorkspaceH: ['Workspace', 'مساحة العمل'],
    dExport: ['Export', 'التصدير'],
    dWsViews: ['Workspace views', 'طرق عرض مساحة العمل'], dCollapse: ['Collapse sidebar', 'اقفل الشريط الجانبي'], dExpand: ['Expand sidebar', 'افتح الشريط الجانبي'],
    dCloseSettings: ['Close', 'اقفل'], dSwitchWs: ['Switch Workspace', 'غيّر مساحة العمل'],
    dWsCurrent: ['Current Workspace', 'مساحة العمل الحالية'], dYourWs: ['Your Workspaces', 'مساحات العمل بتاعتك'],
    dRsDesc: ['The RS marketing team’s content pipeline: ideas, briefs, production, review and publishing.', 'خط المحتوى بتاع فريق تسويق RS: أفكار، بريفات، إنتاج، مراجعة ونشر.'],
    dOnlyOneBoard: ['This prototype draws one board: RS Marketing Pipeline.', 'البروتوتايب ده فيه بورد واحد بس مرسوم: RS Marketing Pipeline.'],
    /* boards home */
    dTemplatesNav: ['Templates', 'التمبليتس'], dHomeNav: ['Home', 'الرئيسية'], dWorkspacesH: ['Workspaces', 'مساحات العمل'],
    dPopularTpl: ['Most popular templates', 'أشهر التمبليتس'], dTplLede: ['Get going faster with a template from the gtmworks community or', 'ابدأ أسرع بتمبليت من مجتمع gtmworks أو'],
    dChooseCat: ['choose a category', 'اختار تصنيف'], dBrowseTpl: ['Browse the full template gallery', 'شوف كل التمبليتس'], dDismiss: ['Close', 'اقفل'],
    dRecent: ['Recently viewed', 'اتفتحت قريب'], dYourWorkspaces: ['Your Workspaces', 'مساحات العمل بتاعتك'], dGuestWs: ['Guest Workspaces', 'مساحات عمل إنت ضيف فيها'],
    dCreateNew: ['Create new board', 'اعمل بورد جديد'], dRemaining: ['{n} remaining', 'فاضل {n}'], dViewClosed: ['View all closed boards', 'شوف كل البوردات المقفولة'],
    dViews: ['Views', 'طرق العرض'], dStarBoard: ['Click to star {x}. It will be added to your starred list.', 'دوس عشان تحط نجمة على {x}. هيتضاف للبوردات المميزة.'],
    dUnstarBoard: ['Click to unstar {x}. It will be removed from your starred list.', 'دوس عشان تشيل النجمة من {x}.'], dStarred: ['Starred boards', 'البوردات المميزة'],
    dNoClosed: ['No boards have been closed', 'مفيش بوردات مقفولة'], dClosedBoards: ['Closed boards', 'البوردات المقفولة'],
    dTplFeatured: ['Featured categories', 'تصنيفات مميزة'], dTplNew: ['New and notable templates', 'تمبليتس جديدة ومميزة'], dTplEngineering: ['Engineering', 'هندسة'],
    dTplBy: ['by gtmworks', 'من gtmworks'], dUseTpl: ['Use template', 'استخدم التمبليت'], dKeepCards: ['Keep cards', 'خلّي الكروت'], dTplTag: ['Template', 'تمبليت'],
    dHomeEmptyH: ['Stay on track and up to date', 'خليك متابع وعارف كل جديد'], dHomeEmptyP: ['Invite people to boards and cards, leave comments, add due dates, and we’ll show the most important activity here.', 'ضيف ناس على البوردات والكروت، اكتب كومنتات، وحط مواعيد، وإحنا هنوريك أهم حاجة بتحصل هنا.'],
    dUpNext: ['Up next', 'اللي جاي'], dLinks: ['Links', 'لينكات'], dDueOn: ['Due {x}', 'ميعاده {x}'], dHomeFeed: ['Highlights', 'أهم الحاجات'],
    dTpl1d: ['Plan posts, reels and campaigns week by week.', 'خطط البوستات والريلز والحملات أسبوع بأسبوع.'], dTpl2d: ['Brief, produce, review and ship a launch.', 'بريف، إنتاج، مراجعة، ونزول الحملة.'],
    dTpl3d: ['Agenda, notes and follow-ups for every meeting.', 'أجندة وملاحظات ومتابعة لكل اجتماع.'], dTpl4: ['Editorial review', 'مراجعة المحتوى'], dTpl4d: ['Drafts move from writer to editor to approved.', 'المسودات بتمشي من الكاتب للمحرر للموافقة.'],
    dTpl5: ['Design requests', 'طلبات التصميم'], dTpl5d: ['Collect requests and track each design to delivery.', 'لمّ الطلبات وتابع كل تصميم لحد التسليم.'], dTpl6: ['Course launch', 'إطلاق كورس'], dTpl6d: ['Landing page, ads and enrolment in one board.', 'اللاندنج والإعلانات والتسجيل في بورد واحد.'],
    dTpl7: ['Sprint board', 'بورد السبرنت'], dTpl7d: ['Backlog, in progress, review and done.', 'المتأجل، الشغال، المراجعة، والخلصان.'], dTpl8: ['Lesson plans', 'خطط الدروس'], dTpl8d: ['Plan each lesson with materials and dates.', 'خطط كل درس بمواده ومواعيده.'],
    dCreateFromTpl: ['Create board from template', 'اعمل بورد من التمبليت'], dMoreBg: ['More backgrounds', 'خلفيات أكتر'], dPhotos: ['Photos', 'صور'], dColors: ['Colors', 'ألوان'],
    dBoardReq: ['Board title is required', 'لازم تكتب اسم للبورد'], dBoardAdded: ['{x} was added to {y}', '{x} اتضاف لـ {y}'],
    /* workspace boards */
    dSortBy: ['Sort by', 'رتّب حسب'], dFilterBy: ['Filter by', 'فلتر حسب'], dSearch: ['Search', 'دوّر'], dSearchBoards: ['Search boards', 'دوّر على بورد'],
    dSortActive: ['Most recently active', 'آخر حاجة اتشغل عليها'], dSortLeast: ['Least recently active', 'أقدم حاجة اتشغل عليها'], dSortAZ: ['Alphabetically A–Z', 'أبجدي من أ لـ ي'], dSortZA: ['Alphabetically Z–A', 'أبجدي من ي لـ أ'],
    dCollection: ['Choose a collection', 'اختار مجموعة'], dNoBoardsMatch: ['No boards match “{x}”', 'مفيش بوردات فيها «{x}»'],
    /* members */
    dCollaborators: ['Collaborators', 'المتعاونين'],
    dTabMembers: ['Members ({n})', 'الأعضاء ({n})'], dTabSingle: ['Single-board guests ({n})', 'ضيوف بورد واحد ({n})'],
    dTabMulti: ['Multi-board guests ({n})', 'ضيوف أكتر من بورد ({n})'], dTabRequests: ['Join requests ({n})', 'طلبات الانضمام ({n})'],
    dMembersP: ['Workspace members can view and join all Workspace visible boards and create new boards in the Workspace.', 'أعضاء مساحة العمل يقدروا يشوفوا وينضموا لكل البوردات اللي ظاهرة لمساحة العمل، ويعملوا بوردات جديدة فيها.'],
    dInviteMembers: ['Invite Workspace members', 'ادعي أعضاء لمساحة العمل'], dFilterName: ['Filter by name', 'فلتر بالاسم'], dLastActive: ['Last active {x}', 'آخر ظهور {x}'],
    dBoardsN: ['Boards ({n})', 'البوردات ({n})'], dLeave: ['Leave', 'اخرج'], dRemoveDots: ['Remove…', 'شيل…'], dNormal: ['Normal', 'عادي'],
    dSingleP: ['Single-board guests are members of only one Workspace board.', 'ضيوف البورد الواحد أعضاء في بورد واحد بس من بوردات مساحة العمل.'], dNoSingle: ['There are no single-board guests in this Workspace.', 'مفيش ضيوف بورد واحد في مساحة العمل دي.'],
    dMultiP: ['Multi-board guests are members of two or more Workspace boards.', 'ضيوف أكتر من بورد أعضاء في بوردين أو أكتر.'],
    dNoMulti: ['There are no multi-board guests in this Workspace.', 'مفيش ضيوف أكتر من بورد في مساحة العمل دي.'], dReqP: ['These people have requested to join this Workspace. Adding new Workspace members will automatically update your bill.', 'الناس دي طلبت تنضم لمساحة العمل. لو ضفت أعضاء جداد الفاتورة هتتحدّث لوحدها.'],
    dNoRequests: ['There are no pending requests.', 'مفيش طلبات مستنية.'], dMemberBoards: ['Boards', 'البوردات'], dChangePerm: ['Change permissions', 'غيّر الصلاحيات'],
    dAdminSub: ['Can view, create and edit Workspace boards, and change settings for the Workspace.', 'يقدر يشوف ويعمل ويعدّل بوردات مساحة العمل، ويغيّر إعداداتها.'],
    dNormalSub: ['Can view, create, and edit Workspace boards, but not change settings.', 'يقدر يشوف ويعمل ويعدّل البوردات، بس ميغيّرش الإعدادات.'], dLastAdmin: ['You can’t change roles because there must be at least one admin.', 'مينفعش تغيّر الدور، لازم يفضل أدمن واحد على الأقل.'],
    dLeaveWs: ['Leave Workspace', 'اخرج من مساحة العمل'], dLeaveWsP: ['You will be removed from all boards in this Workspace, and you will no longer be able to see them.', 'هتتشال من كل بوردات مساحة العمل دي ومش هتقدر تشوفها تاني.'],
    dLeaveOnlyAdmin: ['You can’t leave because you are the last admin of this Workspace.', 'مينفعش تخرج لأنك آخر أدمن في مساحة العمل دي.'], dRemoveWs: ['Remove from Workspace', 'شيله من مساحة العمل'],
    dRemoveWsP: ['Remove all access to the Workspace. The member will remain on all their boards in this Workspace. They will receive a notification.', 'هيتشال وصوله لمساحة العمل. العضو هيفضل على البوردات بتاعته فيها، وهيوصله إشعار.'],
    dDeactivate: ['Deactivate', 'وقّف الحساب'], dDeactivateP: ['Deactivated members keep their boards’ history but can’t edit.', 'العضو الموقوف بيفضل تاريخه موجود بس مبيقدرش يعدّل.'], dRemoved: ['{x} was removed from the Workspace', '{x} اتشال من مساحة العمل'],
    dInviteTitle: ['Invite to Workspace', 'ادعي لمساحة العمل'], dInviteMsg: ['Join this gtmworks Workspace to start collaborating with me!', 'انضم لمساحة العمل دي على gtmworks عشان نشتغل سوا!'], dSendInvite: ['Send invite', 'ابعت الدعوة'],
    dInviteMsgL: ['Invitation message (optional)', 'رسالة الدعوة (اختياري)'], dInviteLinkP: ['Invite someone to this Workspace with a link:', 'ادعي حد لمساحة العمل دي بلينك:'], dDisableLink: ['Disable link', 'اقفل اللينك'], dInviteHelp: ['Type an email address or a name; separate several with commas.', 'اكتب إيميل أو اسم، ولو كذا واحد افصل بينهم بفاصلة.'],
    /* settings */
    dWsSettings: ['Workspace settings', 'إعدادات مساحة العمل'], dEditDetails: ['Edit Workspace details', 'عدّل بيانات مساحة العمل'], dWsName: ['Name', 'الاسم'], dWsShort: ['Short name', 'الاسم المختصر'],
    dWebsite: ['Website (optional)', 'الموقع (اختياري)'], dDescOpt: ['Description (optional)', 'الوصف (اختياري)'], dNameReq: ['Name is required', 'لازم تكتب اسم'],
    dWsVis: ['Workspace visibility', 'مين يشوف مساحة العمل'], dVisPrivLine: ['Private – This Workspace is private. It’s not indexed or visible to those outside the Workspace.', 'خاصة – مساحة العمل دي خاصة. مش بتظهر في البحث ولا لحد من بره.'],
    dVisPubLine: ['Public – This Workspace is public. It’s visible to anyone with the link and will show up in search engines like Google.', 'عامة – مساحة العمل دي عامة. أي حد معاه اللينك يشوفها، وهتظهر في محركات البحث زي Google.'],
    dChange: ['Change', 'غيّر'], dSelectVis: ['Select Workspace visibility', 'اختار مين يشوف مساحة العمل'],
    dVisPrivSub: ['This Workspace is private. It’s not indexed or visible to those outside the Workspace.', 'مساحة العمل خاصة. مش بتظهر في البحث ولا لحد من بره.'], dVisPubSub: ['This Workspace is public. It’s visible to anyone with the link and will show up in search engines like Google. Only those invited to the Workspace can add and edit Workspace boards.', 'مساحة العمل عامة. أي حد معاه اللينك يشوفها وهتظهر في محركات البحث. بس اللي معزومين بس هما اللي يضيفوا ويعدّلوا البوردات.'],
    dSlackH: ['Slack workspaces linking', 'ربط مساحات عمل Slack'], dSlackP: ['Link your Slack and gtmworks Workspaces together to collaborate on gtmworks projects from within Slack.', 'اربط Slack بمساحة العمل على gtmworks عشان تشتغلوا على المشاريع من جوه Slack.'],
    dLearnMore: ['Learn more.', 'اعرف أكتر.'], dAddSlack: ['Add to Slack', 'ضيف لـ Slack'], dSlackFlag: ['Slack opens in a new window to finish linking.', 'Slack هيفتح في نافذة جديدة عشان تكمّل الربط.'],
    dMembership: ['Workspace membership restrictions', 'قيود العضوية في مساحة العمل'], dMembershipP: ['Anyone can be added to this Workspace.', 'أي حد ممكن يتضاف لمساحة العمل دي.'],
    dMembershipDom: ['Only people with an email address on {x} can be added to this Workspace.', 'بس اللي إيميلهم على {x} يتضافوا لمساحة العمل دي.'],
    dBoardCreation: ['Board creation restrictions', 'قيود عمل البوردات'], dBoardDeletion: ['Board deletion restrictions', 'قيود مسح البوردات'], dGuestSharing: ['Sharing boards with guests', 'مشاركة البوردات مع ضيوف'],
    dAnyCanCreate: ['Any Workspace member can create {i} {x} boards.', 'أي عضو في مساحة العمل يقدر يعمل بوردات {i} {x}.'], dAdminsCanCreate: ['Only Workspace admins can create {i} {x} boards.', 'أدمنز مساحة العمل بس يقدروا يعملوا بوردات {i} {x}.'],
    dNobodyCreate: ['Nobody can create {i} {x} boards.', 'محدش يقدر يعمل بوردات {i} {x}.'], dAnyCanDelete: ['Any Workspace member can delete {i} {x} boards.', 'أي عضو في مساحة العمل يقدر يمسح بوردات {i} {x}.'],
    dAdminsCanDelete: ['Only Workspace admins can delete {i} {x} boards.', 'أدمنز مساحة العمل بس يقدروا يمسحوا بوردات {i} {x}.'], dNobodyDelete: ['Nobody can delete {i} {x} boards.', 'محدش يقدر يمسح بوردات {i} {x}.'],
    dPublicL: ['public', 'عامة'], dWorkspaceVisL: ['Workspace visible', 'ظاهرة لمساحة العمل'], dPrivateL: ['private', 'خاصة'],
    dGuestAny: ['Anybody can send or receive invitations to boards in this Workspace.', 'أي حد يقدر يبعت أو يستقبل دعوات لبوردات مساحة العمل دي.'], dGuestMembers: ['Only Workspace members can be invited to boards in this Workspace.', 'أعضاء مساحة العمل بس اللي يتعزموا على بوردات مساحة العمل دي.'],
    dWhoCreate: ['Who can create boards?', 'مين يقدر يعمل بوردات؟'], dWhoDelete: ['Who can delete boards?', 'مين يقدر يمسح بوردات؟'], dAnyMember: ['Any Workspace member', 'أي عضو في مساحة العمل'], dOnlyAdmins: ['Only Workspace admins', 'أدمنز مساحة العمل بس'],
    dNobody: ['Nobody', 'محدش'], dAnyoneAdded: ['Anyone can be added', 'أي حد ممكن يتضاف'], dDomainOnly: ['Only specific email domains', 'دومينات إيميل معيّنة بس'], dDomain: ['Email domain', 'دومين الإيميل'],
    dAnyGuest: ['Anybody', 'أي حد'], dMembersOnly: ['Workspace members only', 'أعضاء مساحة العمل بس'], dDeleteWs: ['Delete this Workspace?', 'تمسح مساحة العمل دي؟'],
    dDeleteWsH: ['Delete Workspace?', 'تمسح مساحة العمل؟'], dDeleteWsP: ['Enter the Workspace name “{x}” to delete. Things to know: this is permanent and can’t be undone. All boards in this Workspace will be closed. Board admins can reopen closed boards.', 'اكتب اسم مساحة العمل «{x}» عشان تمسحها. خد بالك: ده نهائي ومفيش رجوع. كل البوردات اللي فيها هتتقفل، وأدمنز البوردات يقدروا يفتحوها تاني.'],
    dDeleteWsBtn: ['Delete Workspace', 'امسح مساحة العمل'], dWsDeleted: ['{x} was deleted. This prototype keeps showing it so you can keep clicking.', '{x} اتمسحت. البروتوتايب هيفضل يعرضها عشان تكمل.'],
    dAiH: ['AI', 'AI'], dAiP1: ['AI is <strong>activated</strong> for all boards in this Workspace.', 'الـ AI <strong>شغال</strong> لكل البوردات في مساحة العمل دي.'], dAiP1off: ['AI is <strong>turned off</strong> for all boards in this Workspace.', 'الـ AI <strong>مقفول</strong> لكل البوردات في مساحة العمل دي.'],
    dAiP2: ['AI is an artificial intelligence tool to help generate, improve, and summarize content while writing on gtmworks.', 'الـ AI أداة ذكاء اصطناعي بتساعدك تكتب وتحسّن وتلخّص المحتوى وإنت بتكتب على gtmworks.'], dLearnAi: ['Learn about AI', 'اعرف عن الـ AI'],
    dSaved: ['Saved', 'اتحفظ'],
    
    
    dExportH: ['Export Workspace', 'صدّر مساحة العمل'], dExportP: ['Export all the boards in this Workspace, with their cards, lists, checklists and attachments’ links.', 'صدّر كل بوردات مساحة العمل بالكروت واللستات والـ checklists ولينكات المرفقات.'],
    dExportCsv: ['Export as CSV', 'صدّر CSV'], dExportJson: ['Export as JSON', 'صدّر JSON'], dExportAtt: ['Include attachments', 'ضمّن المرفقات'], dExportsH: ['Exports', 'التصديرات'], dNoExports: ['No exports yet.', 'لسه مفيش تصديرات.'],
    dExportReady: ['Export ready: {x}', 'التصدير جاهز: {x}'], dExportRow: ['{x} · exported {y}', '{x} · اتصدّر {y}'], dJustNow: ['just now', 'دلوقتي'],
    /* workspace views */
    dNoBoardsSel: ['No boards selected', 'مفيش بوردات متختارة'], dSelectBoards: ['Select boards to create your Workspace view', 'اختار بوردات عشان تعمل عرض لمساحة العمل'], dFilter: ['Filter', 'فلتر'],
    dBoardsPick: ['Boards', 'البوردات'], dDuePick: ['Due date', 'الميعاد'], dAnyDue: ['Any due date', 'أي ميعاد'], dOverdue: ['Overdue', 'متأخر'], dNextWeek: ['Due in the next week', 'ميعاده الأسبوع الجاي'],
    dNoDates: ['No due date', 'من غير ميعاد'], dShowDone: ['Show completed cards', 'اعرض الكروت اللي خلصت'], dToday: ['Today', 'النهارده'], dWeek: ['Week', 'أسبوع'], dMonth: ['Month', 'شهر'],
    dPrev: ['Previous', 'اللي قبل'], dNext: ['Next', 'اللي بعد'], dCardCol: ['Card', 'الكارت'], dListCol: ['List', 'اللستة'], dBoardCol: ['Board', 'البورد'], dLabelsCol: ['Labels', 'الـ labels'],
    dMembersCol: ['Members', 'الأعضاء'], dDueCol: ['Due date', 'الميعاد'], dNoCardsMatch: ['No cards match these filters.', 'مفيش كروت على الفلاتر دي.'], dCardsN: ['{n} cards', '{n} كارت'],
    dSortAsc: ['Sorted ascending', 'مترتب تصاعدي'], dPickMonth: ['Pick a month', 'اختار شهر'],
    /* create workspace */
    dBuildWs: ['Let’s build a Workspace', 'يلا نعمل مساحة عمل'], dBuildWsP: ['Boost your productivity by making it easier for everyone to access boards in one location.', 'زوّد إنتاجيتكم: كل الناس توصل للبوردات من مكان واحد.'],
    dWsType: ['Workspace type', 'نوع مساحة العمل'], dChooseType: ['Choose…', 'اختار…'], dWsDescL: ['Workspace description', 'وصف مساحة العمل'], dWsDescPh: ['Our team organizes everything here.', 'فريقنا بينظم كل حاجة هنا.'],
    dWsDescHelp: ['Get your members on board with a few words about your Workspace.', 'اكتب كلمتين عن مساحة العمل عشان الأعضاء يفهموا.'], dContinue: ['Continue', 'كمّل'], dInviteTeam: ['Invite your team', 'ادعي فريقك'],
    dInviteTeamP: ['Invite your team so you can work on this Workspace’s boards together.', 'ادعي فريقك عشان تشتغلوا سوا على بوردات مساحة العمل دي.'], dLater: ['I’ll do this later', 'بعدين'], dWsCreated: ['Workspace created: {x}', 'مساحة العمل اتعملت: {x}'],
    dTypeMarketing: ['Marketing', 'تسويق'], dTypeOps: ['Operations', 'تشغيل'], dTypeEng: ['Engineering-IT', 'هندسة وتقنية'], dTypeSmall: ['Small business', 'بيزنس صغير'], dTypeSales: ['Sales CRM', 'مبيعات'], dTypeHr: ['Human resources', 'موارد بشرية'], dTypeEdu: ['Education', 'تعليم'], dTypeOther: ['Other', 'حاجة تانية'],
    /* account */
    dProfileBannerP: ['Manage your personal information, and control which information other people see and apps may access.', 'ظبّط بياناتك الشخصية، وحدد مين يشوف إيه والتطبيقات توصل لإيه.'],
    dManageInfo: ['Manage your personal information', 'ظبّط بياناتك الشخصية'], dAvatarNote: ['Your name and avatar are managed in your gtmworks account. Changes there show here.', 'اسمك وصورتك بيتظبطوا من حساب gtmworks بتاعك، وأي تغيير هناك بيظهر هنا.'],
    dAbout: ['About', 'عنك'], dUsername: ['Username', 'اسم المستخدم'], dBio: ['Bio', 'نبذة'], dBioPh: ['Write something about yourself', 'اكتب حاجة عن نفسك'],
    dUserReq: ['Username is required', 'لازم تكتب اسم مستخدم'], dUserBad: ['Use lowercase letters, numbers and underscores only', 'استخدم حروف إنجليزي صغيرة وأرقام وشرطة سفلية بس'],
    dActivityH: ['Activity', 'النشاط'], dCardsH: ['Cards', 'الكروت'], dMyCardsP: ['Every card you are a member of, sorted by due date.', 'كل الكروت اللي إنت عضو فيها، مترتبة بالميعاد.'], dNoMyCards: ['You are not a member of any card that matches.', 'إنت مش عضو في أي كارت على الفلتر ده.'],
    dGroupBoard: ['Group by board', 'جمّع بالبورد'], dSortDue: ['Sort by due date', 'رتّب بالميعاد'], dAllDue: ['All due dates', 'كل المواعيد'],
    dNotifH: ['Notifications', 'الإشعارات'], dEmailFreq: ['Email notification frequency', 'الإيميلات بتاعة الإشعارات بتوصل إمتى'], dNever: ['Never', 'أبدًا'], dPeriodically: ['Periodically', 'كل شوية'], dInstantly: ['Instantly', 'على طول'],
    dDesktopNotif: ['Allow desktop notifications', 'اسمح بإشعارات الكمبيوتر'], dDesktopNotifP: ['Get notified on this computer when something happens on your cards.', 'يوصلك إشعار على الجهاز ده لما حاجة تحصل في كروتك.'], dDesktopOn: ['Desktop notifications are on for this browser.', 'إشعارات الكمبيوتر اشتغلت على المتصفح ده.'],
    dEmailAbout: ['Email me about', 'ابعتلي إيميل لما'], dEvComments: ['Comments', 'الكومنتات'], dEvDue: ['Due dates', 'المواعيد'], dEvRemoved: ['Removed from a card', 'اتشلت من كارت'], dEvAttach: ['Attachments', 'المرفقات'],
    dEvCreated: ['Cards created', 'كروت اتعملت'], dEvMoved: ['Cards moved', 'كروت اتنقلت'], dEvArchived: ['Cards archived', 'كروت اتأرشفت'],
    dAccessH: ['Accessibility', 'سهولة الاستخدام'], dColorblind: ['Enable color blind friendly mode', 'شغّل الوضع المناسب لعمى الألوان'], dColorblindP: ['Adds patterns to labels so they can be told apart without colour.', 'بيضيف نقوش على الـ labels عشان تفرّق بينهم من غير الألوان.'],
    dReduceMotion: ['Reduce motion', 'قلّل الحركة'], dReduceMotionP: ['Follows your system setting.', 'بيمشي على إعداد الجهاز.'], dLangH: ['Language', 'اللغة'], dLangP: ['Change the interface language.', 'غيّر لغة الواجهة.'],
    dThemeP: ['Choose how gtmworks looks to you.', 'اختار شكل gtmworks عندك.'], dSuggestH: ['Suggestions', 'الاقتراحات'], dSuggestP: ['Show suggested actions on boards and cards.', 'اعرض أفعال مقترحة على البوردات والكروت.'],
    dMarketingH: ['Marketing emails', 'إيميلات التسويق'], dMarketingP: ['Product news, tips and offers.', 'أخبار المنتج ونصايح وعروض.'], dCookiesH: ['Cookie settings', 'إعدادات الكوكيز'], dCookiesP: ['Manage which cookies this site can use.', 'حدد الكوكيز اللي الموقع يقدر يستخدمها.'],
    dCookiesBtn: ['Manage cookie settings', 'ظبّط الكوكيز'], dCookiesFlag: ['Only the cookies needed for sign-in are on.', 'شغالة بس الكوكيز اللازمة لتسجيل الدخول.'],
    dAppsH: ['Applications', 'التطبيقات'], dAppsP: ['Apps you authorize can read or change your boards. You can revoke access at any time.', 'التطبيقات اللي بتسمح لها تقدر تقرا أو تعدّل بوردات. تقدر تلغي الإذن في أي وقت.'],
    dNoApps: ['You haven’t authorized any applications yet.', 'لسه مسمحتش لأي تطبيق.'], dDevPortal: ['Power-Up admin portal', 'بوابة إدارة الـ Power-Ups'], dTokens: ['API tokens and webhooks', 'توكنز الـ API والـ webhooks'],
    dLabsH: ['Labs', 'التجارب'], dLabsP: ['Try early features before they’re released to everyone.', 'جرّب مميزات بدري قبل ما تنزل للكل.'], dNoLabs: ['There are no experiments available right now.', 'مفيش تجارب متاحة دلوقتي.'],
    dAiSetH: ['AI Settings', 'إعدادات الـ AI'], dAiSetP: ['Use AI to summarize cards, write descriptions and suggest checklists.', 'استخدم الـ AI يلخّص الكروت ويكتب الأوصاف ويقترح checklists.'], dAiMine: ['Use AI features', 'استخدم مميزات الـ AI'],
    dSearchH: ['Search', 'البحث'], dSearchPh: ['Search cards and boards', 'دوّر في الكروت والبوردات'], dOperators: ['Search operators', 'معاملات البحث'], dRefine: ['Refine', 'ظبّط البحث'],
    dInclArchived: ['Include archived cards and closed boards', 'ضمّن الكروت المأرشفة والبوردات المقفولة'], dStarredOnly: ['Starred boards only', 'البوردات المميزة بس'], dInclDesc: ['Include descriptions', 'دوّر في الأوصاف'],
    dLastUpdated: ['Last updated', 'آخر تحديث'], dAnyTime: ['Any time', 'أي وقت'], d24h: ['In the last 24 hours', 'آخر 24 ساعة'], dLastWeek: ['In the last week', 'آخر أسبوع'], dLastMonth: ['In the last month', 'آخر شهر'], dLastYear: ['In the last year', 'آخر سنة'],
    dResultsN: ['{n} cards', '{n} كارت'], dTypeToSearch: ['Type to search across your boards.', 'اكتب عشان تدوّر في كل بورداتك.'], dNoSearch: ['We couldn’t find any cards or boards that matched your search.', 'ملقيناش كروت ولا بوردات على البحث ده.'],
    opMember: ['cards with this member', 'كروت عليها العضو ده'], opLabel: ['cards with this label', 'كروت عليها الـ label ده'], opBoard: ['cards on this board', 'كروت في البورد ده'], opList: ['cards in this list', 'كروت في اللستة دي'],
    opDueDay: ['due in the next 24 hours', 'ميعادها في الـ 24 ساعة الجاية'], opDueWeek: ['due in the next week', 'ميعادها الأسبوع الجاي'], opOverdue: ['past due', 'متأخرة'], opAttach: ['cards with attachments', 'كروت فيها مرفقات'],
    opDesc: ['words in the description', 'كلام في الوصف'], opArchived: ['archived cards', 'كروت مأرشفة'], opStarred: ['cards on starred boards', 'كروت في بوردات مميزة'], opCreated: ['created in the last week', 'اتعملت آخر أسبوع'],
    dHelpH: ['Help', 'المساعدة'], dHelpP: ['Guides and answers for working on gtmworks.', 'شروحات وإجابات للشغل على gtmworks.'], dHelpGuide: ['Getting started guide', 'دليل البداية'], dHelpGuideP: ['Boards, lists and cards in five minutes.', 'البوردات واللستات والكروت في خمس دقايق.'],
    dHelpShort: ['Keyboard shortcuts', 'اختصارات الكيبورد'], dHelpShortP: ['Every shortcut, also with “?” on any page.', 'كل الاختصارات، وكمان بـ «?» من أي صفحة.'], dHelpContact: ['Contact support', 'كلّم الدعم'], dHelpContactP: ['Write to us and we reply by email.', 'ابعتلنا ونرد عليك بالإيميل.'],
    dHelpSent: ['Your message was sent to support.', 'رسالتك اتبعتت للدعم.'], dHelpMsg: ['How can we help?', 'نقدر نساعدك في إيه؟'], dPrivacyH: ['Privacy', 'الخصوصية'],
    dPrivacyP1: ['Your boards, cards and comments are visible only to the people you share them with, following each board’s visibility.', 'البوردات والكروت والكومنتات بتاعتك بتظهر بس للناس اللي بتشاركهم، حسب مين يشوف كل بورد.'],
    dPrivacyP2: ['Your profile shows your name, username and bio to members of your Workspaces. You can change your bio under Profile and Visibility.', 'البروفايل بيظهر اسمك واسم المستخدم والنبذة لأعضاء مساحات العمل بتاعتك. تقدر تغيّر النبذة من البروفايل.'],
    dManageH: ['Account', 'الحساب'], dEmail: ['Email', 'الإيميل'], dPassword: ['Password', 'الباسورد'], dChangePass: ['Change password', 'غيّر الباسورد'], dPassFlag: ['A link to change your password was sent to your email.', 'اتبعتلك لينك على الإيميل عشان تغيّر الباسورد.'],
    dDeleteAcc: ['Delete account', 'امسح الحساب'], dDeleteAccP: ['Deleting your account removes your profile and your personal boards. Workspace boards stay with their Workspace.', 'مسح الحساب بيشيل البروفايل والبوردات الشخصية. بوردات مساحة العمل بتفضل في مساحة العمل.'],
    dDeleteAccFlag: ['Account deletion needs a confirmation email; nothing was deleted in this prototype.', 'مسح الحساب محتاج تأكيد على الإيميل؛ ومفيش حاجة اتمسحت في البروتوتايب ده.'],
    dSwitchH: ['Switch accounts', 'غيّر الحساب'], dSignedIn: ['Signed in', 'داخل بيه'], dAddAccount: ['Add another account', 'ضيف حساب تاني'], dAddAccountFlag: ['A sign-in page opens for the other account.', 'هتفتح صفحة دخول للحساب التاني.'], dLogoutAll: ['Log out of all accounts', 'اخرج من كل الحسابات'],
    dActAdded: ['added {card} to {list}', 'ضاف {card} على {list}'], dActMoved: ['moved {card} from {from} to {list}', 'نقل {card} من {from} لـ {list}'], dActDone: ['marked the due date on {card} complete', 'علّم إن ميعاد {card} خلص'],
    dActJoined: ['joined {card}', 'انضم لـ {card}'], dActCreatedBoard: ['created this board', 'عمل البورد ده'], dActOn: ['on {x}', 'في {x}'],
    whenToday: ['Today', 'النهارده'], whenYesterday: ['Yesterday', 'امبارح']
  });

  const isAr = () => GW.isAr();
  const me = () => GW.member('g');
  const navGo = href => { location.href = href; };
  function safeHash(h) { try { history.replaceState(null, '', h ? '#' + h : location.pathname + location.search); } catch (e) { /* sandboxed preview */ } }
  D.safeHash = safeHash;

  /* ───────── data (in memory; the board itself comes from board.js) ───────── */
  D.workspaces = [
    { id: 'rs', name: 'RS Marketing', short: 'rsmarketing', letter: 'R', vis: 'private', descKey: 'dRsDesc', desc: null, website: '', ai: true,
      rules: { membership: 'any', domain: '', create: { public: 'any', workspace: 'any', private: 'any' }, del: { public: 'any', workspace: 'any', private: 'any' }, guests: 'any' } },
    { id: 'gw', name: 'gtmworks Workspace', short: 'gtmworksworkspace', letter: 'G', vis: 'private', descKey: null, desc: '', website: '', ai: true,
      rules: { membership: 'any', domain: '', create: { public: 'any', workspace: 'any', private: 'any' }, del: { public: 'any', workspace: 'any', private: 'any' }, guests: 'any' } }
  ];
  D.wsById = id => D.workspaces.find(w => w.id === id) || D.workspaces[0];
  D.wsDesc = w => (w.desc != null ? w.desc : w.descKey ? t(w.descKey) : '');
  D.boards = [{ id: 'rs-pipe', ws: 'rs', real: true, bg: null, active: 0 }];
  D.boardName = b => (b.real ? GW.data.board.name : b.name);
  D.boardBg = b => (b.real ? 'var(--board-user-bg, var(--board-bg))' : b.bg);
  D.wsMembers = { rs: ['g', 'oa', 'st', 'aa', 'ne', 'sh', 'mh'], gw: ['g'] };
  D.wsAdmins = { rs: ['g', 'oa'], gw: ['g'] };
  D.closed = [];

  /* ───────── small builders ───────── */
  D.wsLogo = (w, size) => `<span class="ws-logo${size ? ' s' + size : ''}" data-ws="${w.id}" aria-hidden="true">${esc(w.letter)}</span>`;
  D.tile = function (b) {
    const name = D.boardName(b), starred = b.real ? GW.data.board.starred : !!b.starred;
    return `<div class="btile" style="--tile-bg:${D.boardBg(b)}">
      ${b.real ? `<a class="bg" href="${H.board}" aria-label="${esc(name)}"></a><a class="nm od-truncate" href="${H.board}" tabindex="-1">${esc(name)}</a>`
        : `<button type="button" class="bg" data-only-one aria-label="${esc(name)}"></button><button type="button" class="nm od-truncate" data-only-one tabindex="-1" style="text-align:start">${esc(name)}</button>`}
      <button type="button" class="star" data-star="${b.id}" aria-pressed="${starred}" aria-label="${esc(t(starred ? 'dUnstarBoard' : 'dStarBoard', { x: name }))}">${icon(starred ? 'starFill' : 'star')}</button></div>`;
  };
  D.bindTiles = function (root, rerender) {
    root.querySelectorAll('[data-star]').forEach(b => b.onclick = e => {
      e.preventDefault(); const bd = D.boards.find(x => x.id === b.dataset.star);
      if (bd.real) GW.data.board.starred = !GW.data.board.starred; else bd.starred = !bd.starred;
      rerender(); const n = document.querySelector(`[data-star="${bd.id}"]`); n && n.focus();
    });
    root.querySelectorAll('[data-only-one]').forEach(b => b.onclick = () => GW.flag(t('dOnlyOneBoard')));
  };
  D.emptyArt = () => `<svg class="empty-art" viewBox="0 0 64 64" aria-hidden="true"><rect x="4" y="14" width="52" height="40" rx="4" fill="var(--ds-background-neutral-hovered)" transform="rotate(6 30 34)"/><rect x="4" y="12" width="52" height="40" rx="4" fill="var(--ds-surface-sunken)" stroke="var(--ds-border)"/><rect x="10" y="20" width="12" height="16" rx="2" fill="var(--ds-background-neutral-hovered)"/><rect x="25" y="20" width="12" height="10" rx="2" fill="var(--ds-background-neutral-hovered)"/><rect x="40" y="20" width="10" height="14" rx="2" fill="var(--ds-background-neutral-hovered)"/><circle cx="54" cy="10" r="7" fill="var(--ds-icon-success)"/><path d="M54 6.5v7M50.5 10h7" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/></svg>`;

  /* create board popover (Trello's: preview, background, title, Workspace, visibility, Create, Start with a template) */
  D.createBoardPanel = function (wsId, onDone, preset) {
    const B = GW.BG;
    const photos = B.PHOTO_PATTERNS.slice(0, 4), colors = B.BG_COLORS.slice(0, 5).concat(B.BG_GRADIENTS.slice(0, 1));
    const all = B.BG_COLORS.concat(B.BG_GRADIENTS, B.PHOTO_PATTERNS);
    const st = { title: preset ? preset.title : '', bg: preset ? preset.bg : photos[0].id, ws: wsId || 'rs', vis: 'workspace', touched: false, keep: true };
    const bgCss = () => (all.find(x => x.id === st.bg) || photos[0]).css;
    const sw = (o, w, h) => `<button type="button" class="swatch" data-bg="${o.id}" style="--sw:${o.css};width:${w}px;height:${h}px;background-size:cover" aria-pressed="${st.bg === o.id}" aria-label="${esc(o.id)}"></button>`;
    return {
      title: preset ? t('dCreateFromTpl') : t('createBoard'),
      render: () => `
        <div class="pop-pad" style="margin-bottom:8px"><div style="height:120px;border-radius:4px;display:grid;place-items:center;background:${bgCss()};background-size:cover"><svg viewBox="0 0 186 101" width="186" height="101" aria-hidden="true"><rect width="186" height="101" rx="4" fill="#FFFFFF33"/><rect x="12" y="12" width="48" height="60" rx="3" fill="#FFFFFFCC"/><rect x="69" y="12" width="48" height="44" rx="3" fill="#FFFFFFCC"/><rect x="126" y="12" width="48" height="72" rx="3" fill="#FFFFFFCC"/></svg></div></div>
        <div class="field"><span class="field-label">${t('background')}</span>
          <div class="od-row" style="--od-gap:8px">${photos.map(o => sw(o, 64, 40)).join('')}</div>
          <div class="od-row" style="--od-gap:8px;margin-top:4px">${colors.map(o => sw(o, 40, 32)).join('')}<button type="button" class="btn" data-x="more" aria-label="${t('dMoreBg')}" style="width:40px;height:32px;padding:0">${icon('more')}</button></div></div>
        <div class="field"><label for="cbd-title">${t('boardTitle')} <span style="color:var(--ds-text-danger)" aria-hidden="true">*</span></label>
          <input id="cbd-title" class="input${st.touched && !st.title.trim() ? ' is-invalid' : ''}" value="${esc(st.title)}" data-autofocus aria-required="true" aria-describedby="cbd-err">
          ${st.touched && !st.title.trim() ? `<span class="field-error" id="cbd-err">${icon('warn', 12)}${t('dBoardReq')}</span>` : ''}</div>
        <div class="field"><label for="cbd-ws">${t('workspace')}</label><select id="cbd-ws" class="select">${D.workspaces.map(w => `<option value="${w.id}" ${w.id === st.ws ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="cbd-vis">${t('visibility')}</label><select id="cbd-vis" class="select">${[['private', 'visPrivate'], ['workspace', 'visWorkspace'], ['public', 'visPublic']].map(([v, k]) => `<option value="${v}" ${st.vis === v ? 'selected' : ''}>${t(k)}</option>`).join('')}</select></div>
        ${preset ? `<label class="check"><input type="checkbox" data-x="keep" ${st.keep ? 'checked' : ''}><span>${t('dKeepCards')}</span></label>` : ''}
        <div class="pop-pad" style="display:grid;gap:8px;margin-top:4px"><button type="button" class="btn btn-primary btn-block" data-x="go" ${st.title.trim() ? '' : 'disabled'}>${t('create')}</button>
        ${preset ? '' : `<button type="button" class="btn btn-block" data-x="tpl">${t('startTemplate')}</button>`}</div>`,
      bind: (b, ctx) => {
        const inp = b.querySelector('#cbd-title');
        inp.oninput = () => { st.title = inp.value; b.querySelector('[data-x="go"]').disabled = !st.title.trim(); if (st.title.trim() && st.touched) { st.touched = false; ctx.rerender(); const n = ctx.el.querySelector('#cbd-title'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); } };
        inp.onblur = e => { if (!st.title.trim() && !st.touched && !(e.relatedTarget && ctx.el && ctx.el.contains(e.relatedTarget) && e.relatedTarget.dataset.bg)) { st.touched = true; ctx.rerender(); } };
        const go = () => {
          if (!st.title.trim()) { st.touched = true; ctx.rerender(); return; }
          const bd = { id: 'b' + Date.now().toString(36), ws: st.ws, name: st.title.trim(), bg: bgCss(), active: Date.now() };
          D.boards.push(bd); ctx.close(); GW.flag(t('dBoardAdded', { x: bd.name, y: D.wsById(bd.ws).name })); if (onDone) onDone(bd);
        };
        inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
        b.querySelector('[data-x="go"]').onclick = go;
        b.querySelector('#cbd-ws').onchange = e => { st.ws = e.target.value; };
        b.querySelector('#cbd-vis').onchange = e => { st.vis = e.target.value; };
        const k = b.querySelector('[data-x="keep"]'); if (k) k.onchange = e => { st.keep = e.target.checked; };
        b.querySelectorAll('[data-bg]').forEach(x => x.onclick = () => { st.bg = x.dataset.bg; ctx.rerender(); });
        b.querySelector('[data-x="more"]').onclick = () => ctx.push({
          title: t('dMoreBg'),
          render: () => `<div class="sec-h">${t('dPhotos')}</div><div class="bg-grid">${B.PHOTO_PATTERNS.map(o => `<button type="button" data-bg="${o.id}" style="--sw:${o.css};background:var(--sw);background-size:cover" aria-pressed="${st.bg === o.id}" aria-label="${o.id}"></button>`).join('')}</div>
            <div class="sec-h">${t('dColors')}</div><div class="bg-grid">${B.BG_COLORS.concat(B.BG_GRADIENTS).map(o => `<button type="button" data-bg="${o.id}" style="--sw:${o.css};background:var(--sw)" aria-pressed="${st.bg === o.id}" aria-label="${o.id}"></button>`).join('')}</div>`,
          bind: (bb, c2) => bb.querySelectorAll('[data-bg]').forEach(x => x.onclick = () => { st.bg = x.dataset.bg; c2.back(); })
        });
        const tp = b.querySelector('[data-x="tpl"]'); if (tp) tp.onclick = () => ctx.push(GW.panels.templates());
      }
    };
  };

  /* open a popover beside its trigger (Trello opens Create board to the side of the tile) */
  D.openSide = function (anchor, panel) {
    const r = anchor.getBoundingClientRect(), w = panel.width || 304;
    const left = GW.isRTL() ? r.left - 8 - w : r.right + 8;
    Pop.open(anchor, panel, { rect: { left, right: left + w, top: r.top, bottom: r.top }, gap: 0 });
  };

  /* simple option-list popover used by many controls */
  D.choicePanel = function (title, opts, cur, onPick, note) {
    return {
      title,
      render: () => `${note ? `<p class="pop-note">${note}</p>` : ''}${opts.map(o => `<button type="button" class="mi${o.disabled ? '' : ''}" data-v="${esc(o.v)}" ${o.disabled ? 'aria-disabled="true"' : ''} style="${o.sub ? 'align-items:flex-start;padding:8px 12px' : ''}" aria-pressed="${o.v === cur}">
        ${o.ic ? icon(o.ic) : ''}<span class="stack od-fill"><span>${o.label}</span>${o.sub ? `<span class="sub">${o.sub}</span>` : ''}</span>${o.v === cur ? `<span class="end">${icon('check')}</span>` : ''}</button>`).join('')}`,
      bind: (b, ctx) => b.querySelectorAll('[data-v]').forEach(x => x.onclick = () => { if (x.getAttribute('aria-disabled') === 'true') return; onPick(x.dataset.v, ctx); })
    };
  };

  /* boot for pages without a board: top bar (optional), corner switches, language re-render */
  D.bootPage = function (opts) {
    D.render = opts.render;
    GW.rerenderAll = function () { GW.renderTopbar(); GW.renderSwitches(); D.render(); };
    document.body.classList.add('d-page');
    if (opts.bodyClass) document.body.classList.add(opts.bodyClass);
    document.body.innerHTML = opts.shell + `<div class="flags" id="flags" aria-live="polite"></div>`;
    GW.renderTopbar(); GW.renderSwitches();
    if (opts.setup) opts.setup();
    D.render();
    window.addEventListener('hashchange', () => { if (opts.onHash) opts.onHash(location.hash.replace('#', '')); });
    setTimeout(() => { if (opts.route) opts.route(location.hash.replace('#', '')); }, 60);
  };

  /* ═════════════════════════ BOARDS HOME (d/boards-home.html) ═════════════════════════ */
  const HM = (D.home = { view: 'boards', open: { rs: false, gw: false }, tplHidden: false, cat: '', tplCat: 'tplMarketing' });
  const TPL = [
    { k: 'tplContent', d: 'dTpl1d', cat: 'tplMarketing', bg: 'linear-gradient(135deg, #0C66E4 0%, #37B4C3 100%)' },
    { k: 'tplLaunch', d: 'dTpl2d', cat: 'tplMarketing', bg: 'linear-gradient(135deg, #E774BB 0%, #F87168 100%)' },
    { k: 'dTpl4', d: 'dTpl4d', cat: 'tplMarketing', bg: '#89609E' },
    { k: 'dTpl5', d: 'dTpl5d', cat: 'tplDesign', bg: '#CD5A91' },
    { k: 'tplWeekly', d: 'dTpl3d', cat: 'tplBusiness', bg: '#519839' },
    { k: 'dTpl6', d: 'dTpl6d', cat: 'tplEducation', bg: '#D29034' },
    { k: 'dTpl7', d: 'dTpl7d', cat: 'dTplEngineering', bg: '#0079BF' },
    { k: 'dTpl8', d: 'dTpl8d', cat: 'tplEducation', bg: '#00AECC' },
    { k: 'dTpl9', d: 'dTpl3d', cat: 'tplRemote', bg: 'linear-gradient(135deg, #172B4D 0%, #5E4DB2 100%)' },
    { k: 'dTpl10', d: 'dTpl7d', cat: 'tplPM', bg: '#4BBF6B' }
  ];
  add({ dTpl9: ['Remote team hub', 'مركز الفريق اللي شغال من بعيد'], dTpl10: ['Project tracker', 'متابعة المشروع'] });
  const TPL_CATS = ['tplBusiness', 'tplDesign', 'tplEducation', 'dTplEngineering', 'tplMarketing', 'tplPM', 'tplRemote'];
  const tplTile = (x, i) => `<button type="button" class="tpl-tile" data-tpl="${i}" style="--tile-bg:${x.bg}"><span class="bg"><span class="tag">${t('dTplTag')}</span></span><span class="bd"><strong>${t(x.k)}</strong><span class="od-clamp-2">${t(x.d)}</span><span>${t('dTplBy')}</span></span></button>`;

  function homeSide() {
    const nav = [['boards', 'board', 'boardsH', 'boards-home.html'], ['templates', 'template', 'dTemplatesNav', '#templates'], ['home', 'activity', 'dHomeNav', '#home']];
    return `<nav class="hm-nav" aria-label="${t('boardsH')}"><ul>${nav.map(([v, ic, k]) => `<li><a href="#${v === 'boards' ? '' : v}" data-hv="${v}" ${HM.view === v ? 'aria-current="page"' : ''}>${icon(ic)}<span>${t(k)}</span></a></li>`).join('')}</ul></nav>
      <div class="hm-sep"></div><h2 class="hm-wsh">${t('dWorkspacesH')}</h2>
      ${D.workspaces.map(w => `<div class="hm-ws"><button type="button" data-wsx="${w.id}" aria-expanded="${!!HM.open[w.id]}" aria-controls="hmws-${w.id}">${D.wsLogo(w)}<span class="od-truncate">${esc(w.name)}</span>${icon('chevDown')}</button>
        <ul id="hmws-${w.id}" ${HM.open[w.id] ? '' : 'hidden'}>
          <li><a href="${H.workspace}#boards">${icon('board')}<span>${t('boardsH')}</span></a></li>
          <li><a href="${H.workspace}#table">${icon('desc')}<span>${t('dViews')}</span></a></li>
          <li><a href="${H.workspace}#members">${icon('people')}<span>${t('members')}</span><span class="end">${icon('plus')}</span></a></li>
          <li><a href="${H.workspace}#settings">${icon('gear')}<span>${t('settings')}</span></a></li>
        </ul></div>`).join('')}`;
  }
  function homeBoards() {
    const recent = D.boards.filter(b => b.real);
    const starred = D.boards.filter(b => (b.real ? GW.data.board.starred : b.starred));
    return `
      ${HM.tplHidden ? '' : `<section class="hm-sec" aria-labelledby="hm-tpl">
        <div class="hm-sec-h">${icon('template')}<h2 id="hm-tpl" class="grow">${t('dPopularTpl')}</h2><button type="button" class="ibtn" data-x="tpl-x" aria-label="${t('dDismiss')}">${icon('close')}</button></div>
        <div class="hm-tpl-row"><span>${t('dTplLede')}</span><select class="select" data-x="cat" aria-label="${t('dChooseCat')}"><option value="">${t('dChooseCat')}</option>${TPL_CATS.map(c => `<option value="${c}" ${HM.cat === c ? 'selected' : ''}>${t(c)}</option>`).join('')}</select></div>
        ${HM.cat ? `<div class="tpl-grid">${TPL.map((x, i) => x.cat === HM.cat ? tplTile(x, i) : '').join('')}</div>` : ''}
        <a class="d-link" href="#templates" data-hv="templates">${t('dBrowseTpl')}</a></section>`}
      ${starred.length ? `<section class="hm-sec"><div class="hm-sec-h">${icon('star', 24)}<h3>${t('dStarred')}</h3></div><div class="btiles">${starred.map(D.tile).join('')}</div></section>` : ''}
      <section class="hm-sec"><div class="hm-sec-h">${icon('clock', 24)}<h3>${t('dRecent')}</h3></div><div class="btiles">${recent.map(D.tile).join('')}</div></section>
      <h2 class="hm-caps">${t('dYourWorkspaces')}</h2>
      ${D.workspaces.map(w => {
        const bs = D.boards.filter(b => b.ws === w.id);
        return `<section class="hm-ws-block" aria-label="${esc(w.name)}"><div class="hm-wsrow">${D.wsLogo(w, 32)}<h3>${esc(w.name)}</h3><div class="acts">
          <a class="btn" href="${H.workspace}#boards">${icon('board')}${t('boardsH')}</a><a class="btn" href="${H.workspace}#table">${icon('desc')}${t('dViews')}</a>
          <a class="btn" href="${H.workspace}#members">${icon('people')}${t('members')} (${(D.wsMembers[w.id] || []).length})</a><a class="btn" href="${H.workspace}#settings">${icon('gear')}${t('settings')}</a></div></div>
          <div class="btiles">${bs.map(D.tile).join('')}<button type="button" class="btile-create" data-create="${w.id}"><span>${t('dCreateNew')}</span></button></div></section>`;
      }).join('')}
      <button type="button" class="btn" data-x="closed">${t('dViewClosed')}</button>`;
  }
  function homeTemplates() {
    const list = TPL.map((x, i) => (!HM.tplCat || x.cat === HM.tplCat ? tplTile(x, i) : '')).join('');
    return `<section class="hm-sec"><div class="hm-sec-h">${icon('template')}<h2>${t('dTplFeatured')}</h2></div>
      <div class="chips" role="group" aria-label="${t('dTplFeatured')}">${TPL_CATS.map(c => `<button type="button" class="chip" data-tcat="${c}" aria-pressed="${HM.tplCat === c}">${t(c)}</button>`).join('')}</div>
      <div class="hm-sec-h"><h3>${HM.tplCat ? t(HM.tplCat) : t('dTplNew')}</h3></div><div class="tpl-grid">${list}</div></section>`;
  }
  function upNext() {
    const out = [];
    GW.data.lists.forEach(l => l.cards.forEach(c => { if (c.due && !c.due.done) out.push({ c, l }); }));
    out.sort((a, b) => new Date(a.c.due.at) - new Date(b.c.due.at));
    return out.slice(0, 6);
  }
  D.upNext = upNext;
  D.duePill = function (c) {
    const st = GW.Board.dueState(c); const d = new Date(c.due.at);
    return `<span class="due-pill ${st === 'over' ? 'over' : st === 'soon' ? 'soon' : st === 'done' ? 'done' : ''}">${icon('clock')}<span>${GW.fmtDate(d)}</span></span>`;
  };
  function homeFeed() {
    const items = upNext();
    return `<div class="hm-feed"><div>
        <div class="hm-sec-h">${icon('clock', 24)}<h3>${t('dUpNext')}</h3></div>
        <div class="hm-upnext" style="margin-bottom:40px">${items.map(({ c, l }) => `<a href="${H.card}?card=${c.id}"><span class="od-field"><span dir="auto">${esc(c.name)}</span><span class="where">${esc(GW.data.board.name)}: ${esc(l.name)}</span></span>${D.duePill(c)}</a>`).join('')}</div>
        <div class="d-empty" style="justify-content:flex-start;padding:0">${D.emptyArt()}<div><strong>${t('dHomeEmptyH')}</strong><p>${t('dHomeEmptyP')}</p></div></div>
      </div><aside><div class="hm-sec-h"><h3>${t('dRecent')}</h3></div><div class="hm-recent" style="margin-bottom:24px">${D.boards.filter(b => b.real).map(b => `<a href="${H.board}"><span class="sw" style="--tile-bg:${D.boardBg(b)}"></span><span class="od-field"><span>${esc(D.boardName(b))}</span><span class="d-small d-muted">${esc(D.wsById(b.ws).name)}</span></span></a>`).join('')}</div>
        <div class="hm-sec-h"><h3>${t('dLinks')}</h3></div><button type="button" class="btn btn-subtle" data-create="rs" style="padding-inline:4px">${icon('plus')}${t('createBoard')}</button></aside></div>`;
  }
  D.renderHome = function () {
    const el = document.getElementById('hm-wrap'); if (!el) return;
    el.innerHTML = `<aside class="hm-side">${homeSide()}</aside><main class="hm-main" id="hm-main">${HM.view === 'templates' ? homeTemplates() : HM.view === 'home' ? homeFeed() : homeBoards()}</main>`;
    bindHome(el);
  };
  function homeGo(v, focus) {
    HM.view = v; safeHash(v === 'boards' ? '' : v); D.renderHome();
    if (focus) { const a = document.querySelector(`[data-hv="${v}"]`); a && a.focus(); }
    const body = document.querySelector('.hm-body'); if (body) body.scrollTop = 0;
  }
  D.homeGo = homeGo;
  function bindHome(el) {
    el.querySelectorAll('[data-hv]').forEach(a => a.onclick = e => { e.preventDefault(); homeGo(a.dataset.hv, true); });
    el.querySelectorAll('[data-wsx]').forEach(b => b.onclick = () => { HM.open[b.dataset.wsx] = !HM.open[b.dataset.wsx]; D.renderHome(); document.querySelector(`[data-wsx="${b.dataset.wsx}"]`).focus(); });
    const x = el.querySelector('[data-x="tpl-x"]'); if (x) x.onclick = () => { HM.tplHidden = true; D.renderHome(); const h = document.querySelector('.hm-main h3'); if (h) { h.tabIndex = -1; h.focus(); } };
    const cat = el.querySelector('[data-x="cat"]'); if (cat) cat.onchange = () => { HM.cat = cat.value; D.renderHome(); const n = document.querySelector('[data-x="cat"]'); n && n.focus(); };
    el.querySelectorAll('[data-tcat]').forEach(b => b.onclick = () => { HM.tplCat = HM.tplCat === b.dataset.tcat ? '' : b.dataset.tcat; D.renderHome(); document.querySelector(`[data-tcat="${b.dataset.tcat}"]`).focus(); });
    el.querySelectorAll('[data-tpl]').forEach(b => b.onclick = () => { const x2 = TPL[+b.dataset.tpl]; Pop.open(b, D.createBoardPanel('rs', () => D.renderHome(), { title: t(x2.k), bg: 'g-ocean' })); });
    el.querySelectorAll('[data-create]').forEach(b => b.onclick = () => D.openSide(b, D.createBoardPanel(b.dataset.create, () => { HM.view === 'boards' || homeGo('boards'); D.renderHome(); })));
    const cl = el.querySelector('[data-x="closed"]'); if (cl) cl.onclick = () => GW.dialog.open(`<div class="dialog-h"><h2>${t('dClosedBoards')}</h2><button class="ibtn" type="button" data-x="close" aria-label="${t('close')}">${icon('close')}</button></div>
      <div class="d-empty">${D.emptyArt()}<div><strong>${t('dNoClosed')}</strong></div></div>`, d => { d.querySelector('[data-x="close"]').onclick = () => GW.dialog.close(); }, t('dClosedBoards'), cl);
    D.bindTiles(el, D.renderHome);
  }

  D.bootHome = function () {
    D.bootPage({
      bodyClass: 'page-home',
      shell: `<a class="sr-only" href="#hm-main">Skip to content</a><div class="hm-app app" id="app"><header class="topbar" id="topbar"></header><div class="hm-body"><div class="hm-wrap" id="hm-wrap"></div></div></div>`,
      render: D.renderHome,
      onHash: h => { if (['templates', 'home', 'boards', ''].includes(h)) homeGo(h || 'boards'); },
      route: h => {
        if (h === 'templates' || h === 'home') homeGo(h);
        else if (h === 'create-board') { const b = document.querySelector('[data-create="rs"]'); b.scrollIntoView({ block: 'center' }); D.openSide(b, D.createBoardPanel('rs', () => D.renderHome())); }
        else if (h === 'template-category') { HM.cat = 'tplMarketing'; D.renderHome(); }
        else if (h === 'workspace-open') { HM.open.rs = true; HM.open.gw = true; D.renderHome(); }
      }
    });
  };

  /* ═════════════════════════ SETTINGS SHELL (workspace.html + account.html) ═════════════════════════ */
  const ST = (D.st = { page: 'workspace', view: 'boards', ws: 'rs', collapsed: false, tab: 'members', filter: '', sort: 'active', q: '', editing: false });
  const PERSONAL = [['profile', 'user', 'dProfile'], ['activity', 'history', 'activity'], ['cards', 'card', 'cards'], ['settings', 'gear', 'settings'], ['apps', 'hexagon', 'dApps'], ['ai', 'sparkles', 'dAiSettings'], ['labs', 'flask', 'dLabs']];
  function wsNavItems() {
    const base = [['boards', 'board', 'boardsH'], ['members', 'people', 'members'], ['settings', 'gear', 'settings']];
    return base.concat([['powerups', 'plug', 'powerUps'], ['export', 'download', 'dExport']]);
  }
  function stSide() {
    const w = D.wsById(ST.ws);
    const pHref = v => (ST.page === 'account' ? '#' + v : H.account + '#' + v);
    const wHref = v => (ST.page === 'workspace' ? '#' + v : H.workspace + '#' + v);
    const cur = (page, v) => (ST.page === page && ST.view === v ? 'aria-current="page"' : '');
    return `<h2 class="st-h">${t('dPersonal')}</h2>
      <nav class="st-nav" aria-label="${t('dPersonal')}">${PERSONAL.map(([v, ic, k]) => `<a href="${pHref(v)}" data-go="account:${v}" ${cur('account', v)}>${icon(ic)}<span>${t(k)}</span></a>`).join('')}</nav>
      <div class="st-sep"></div>
      <h2 class="st-h">${t('dWorkspaceH')}</h2>
      <button type="button" class="st-switcher" data-x="switcher" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('dSwitchWs')}: ${esc(w.name)}">${D.wsLogo(w, 20)}<span class="od-truncate">${esc(w.name)}</span>${icon('chevDown')}</button>
      <nav class="st-nav" aria-label="${t('dWorkspaceH')}">${wsNavItems().map(([v, ic, k, ext]) => v === 'powerups'
        ? `<a href="${H.powerUps}#directory">${icon(ic)}<span>${t(k)}</span></a>`
        : `<a href="${wHref(v)}" data-go="workspace:${v}" ${cur('workspace', v)}>${icon(ic)}<span>${t(k)}</span>${ext ? `<span class="end">${icon('external')}</span>` : ''}</a>`).join('')}
        <div class="st-sub">${t('dWsViews')}</div>
        ${[['table', 'desc', 'viewTable'], ['calendar', 'calendar', 'viewCalendar']].map(([v, ic, k]) => `<a href="${wHref(v)}" data-go="workspace:${v}" ${cur('workspace', v)}>${icon(ic)}<span>${t(k)}</span></a>`).join('')}</nav>`;
  }
  D.renderSettings = function () {
    const app = document.getElementById('app'); if (!app) return;
    const full = ST.page === 'workspace' && (ST.view === 'table' || ST.view === 'calendar');
    app.classList.toggle('is-collapsed', ST.collapsed);
    app.innerHTML = full
      ? `<main class="st-main" id="st-main" style="grid-column:1 / -1"><div class="wv">${ST.view === 'table' ? wsTable() : wsCalendar()}</div></main>
         <button type="button" class="st-close" data-x="close-view" aria-label="${t('close')}">${icon('close')}</button>`
      : `<aside class="st-side" id="st-side">${stSide()}</aside>
         <button type="button" class="st-collapse" data-x="collapse" aria-expanded="${!ST.collapsed}" aria-controls="st-side" aria-label="${ST.collapsed ? t('dExpand') : t('dCollapse')}">${icon('chevLeft')}</button>
         <main class="st-main" id="st-main"><div class="st-in">${ST.page === 'workspace' ? wsView() : accView()}</div></main>
         <button type="button" class="st-close" data-x="close" aria-label="${t('dCloseSettings')}">${icon('close')}</button>`;
    bindSettings(app);
  };
  function stGo(page, view, focus) {
    if (page !== ST.page) { navGo((page === 'account' ? H.account : H.workspace) + '#' + view); return; }
    ST.view = view; ST.editing = false; safeHash(view);
    if (matchMedia('(max-width: 749px)').matches) ST.collapsed = true;
    D.renderSettings();
    const m = document.getElementById('st-main'); if (m) m.scrollTop = 0;
    if (focus) { const a = document.querySelector(`[data-go="${page}:${view}"]`); (a || document.querySelector('.st-title') || document.getElementById('st-main')).focus(); }
  }
  D.stGo = stGo;
  function bindSettings(app) {
    app.querySelectorAll('[data-go]').forEach(a => a.onclick = e => { const [p, v] = a.dataset.go.split(':'); if (p !== ST.page) return; e.preventDefault(); stGo(p, v, true); });
    const col = app.querySelector('[data-x="collapse"]'); if (col) col.onclick = () => { ST.collapsed = !ST.collapsed; D.renderSettings(); app.querySelector('[data-x="collapse"]').focus(); };
    const cl = app.querySelector('[data-x="close"]'); if (cl) cl.onclick = () => navGo(document.referrer && /a\/board\.html|c\/|b\/card/.test(document.referrer) ? document.referrer : H.boardsHome);
    const cv = app.querySelector('[data-x="close-view"]'); if (cv) cv.onclick = () => stGo('workspace', 'boards', true);
    const sw = app.querySelector('[data-x="switcher"]');
    if (sw) sw.onclick = () => Pop.open(sw, {
      title: t('dSwitchWs'), width: 280,
      render: () => `<div class="sec-h">${t('dYourWs')}</div>${D.workspaces.map(w => `<button type="button" class="mi" data-ws="${w.id}" aria-pressed="${w.id === ST.ws}">${D.wsLogo(w, 20)}<span class="od-fill od-truncate">${esc(w.name)}</span>${w.id === ST.ws ? `<span class="end">${icon('check')}</span>` : ''}</button>`).join('')}
        <div class="sep"></div>${GW.mi('plus', t('createWorkspace'), 'data-x="new-ws"')}`,
      bind: (b, ctx) => {
        b.querySelectorAll('[data-ws]').forEach(x => x.onclick = () => { ST.ws = x.dataset.ws; ctx.close(); D.renderSettings(); const n = document.querySelector('[data-x="switcher"]'); n && n.focus(); });
        b.querySelector('[data-x="new-ws"]').onclick = () => { ctx.close(); D.openCreateWs(sw, id => { ST.ws = id; D.renderSettings(); }); };
      }
    });
    if (ST.page === 'workspace') bindWs(app); else bindAcc(app);
  }

  D.bootSettings = function (page, defView, routes) {
    ST.page = page; ST.view = defView; ST.collapsed = matchMedia('(max-width: 749px)').matches;
    D.bootPage({
      bodyClass: 'page-settings',
      shell: `<a class="sr-only" href="#st-main">Skip to content</a><div class="st-page app"><header class="topbar" id="topbar"></header><div class="st-app" id="app"></div></div>`,
      render: D.renderSettings,
      onHash: h => { const v = (h || defView).split('-')[0]; if (routes.views.includes(v)) { ST.view = v; D.renderSettings(); } },
      route: h => {
        const r = routes.map[h];
        if (r) r(); else if (routes.views.includes(h)) stGo(page, h);
      }
    });
  };

  /* ───────── workspace views ───────── */
  const WS = (D.wsState = { tab: 'members', inviteLink: false, sel: new Set(), due: 'any', showDone: true, sortKey: 'due', mode: 'week', anchor: new Date(GW.NOW), exports: [] });
  function wsView() {
    switch (ST.view) {
      case 'members': return wsMembers();
      case 'settings': return wsSettings();
      case 'export': return wsExport();
      default: return wsBoards();
    }
  }
  function wsBoards() {
    const w = D.wsById(ST.ws);
    let bs = D.boards.filter(b => b.ws === w.id && D.boardName(b).toLowerCase().includes(ST.q.toLowerCase()));
    if (ST.sort === 'az') bs.sort((a, b) => D.boardName(a).localeCompare(D.boardName(b)));
    if (ST.sort === 'za') bs.sort((a, b) => D.boardName(b).localeCompare(D.boardName(a)));
    if (ST.sort === 'least') bs.reverse();
    return `<h1 class="st-title" tabindex="-1">${t('boardsH')}</h1>
      <div class="wb-bar"><div class="fld"><label for="wb-sort">${t('dSortBy')}</label><select id="wb-sort" class="select">${[['active', 'dSortActive'], ['least', 'dSortLeast'], ['az', 'dSortAZ'], ['za', 'dSortZA']].map(([v, k]) => `<option value="${v}" ${ST.sort === v ? 'selected' : ''}>${t(k)}</option>`).join('')}</select></div>
        <div class="fld"><label for="wb-col">${t('dFilterBy')}</label><select id="wb-col" class="select"><option>${t('dCollection')}</option></select></div>
        <span class="grow"></span>
        <div class="fld"><label for="wb-q">${t('dSearch')}</label><div class="wb-search">${icon('search')}<input id="wb-q" class="input" type="search" placeholder="${t('dSearchBoards')}" value="${esc(ST.q)}"></div></div></div>
      <section aria-label="${t('boardsH')}"><div class="btiles w240"><button type="button" class="btile-create" data-x="create-tile"><span>${t('dCreateNew')}</span></button>${bs.map(D.tile).join('')}</div>
      ${!bs.length && ST.q ? `<p class="d-muted" style="margin-top:16px">${t('dNoBoardsMatch', { x: esc(ST.q) })}</p>` : ''}</section>
      <button type="button" class="btn wb-closed" data-x="closed">${t('dViewClosed')}</button>`;
  }
  function wsMembers() {
    const w = D.wsById(ST.ws), ids = D.wsMembers[w.id] || [];
    const q = ST.filter.trim().toLowerCase();
    const rows = ids.map(GW.member).filter(m => !q || m.name.toLowerCase().includes(q) || m.user.toLowerCase().includes(q));
    const admins = D.wsAdmins[w.id] || [];
    const tabs = [['members', 'dTabMembers', ids.length], ['single', 'dTabSingle', 0], ['multi', 'dTabMulti', 0], ['requests', 'dTabRequests', 0]];
    let panel = '';
    if (WS.tab === 'members') {
      panel = `<div class="st-band"><p>${t('dMembersP')}</p><button type="button" class="btn btn-primary" data-x="invite">${icon('userPlus')}${t('dInviteMembers')}</button></div>
        <input class="input st-filter" type="search" data-x="mfilter" placeholder="${t('dFilterName')}" aria-label="${t('dFilterName')}" value="${esc(ST.filter)}">
        <div role="list">${rows.map(m => `<div class="mrow" role="listitem"><span class="who">${GW.avatar(m, 32)}<span class="od-truncate"><strong>${esc(m.name)}</strong> <span class="user">@${esc(m.user)}</span></span></span>
          <span class="seen">${t('dLastActive', { x: (GW.isAr() ? GW.monthLong(11) : 'Dec') + ' 2026' })}</span>
          <span class="acts"><button type="button" class="btn-line" data-mboards="${m.id}" aria-haspopup="dialog">${t('dBoardsN', { n: 1 })}${icon('chevDown')}</button>
          <button type="button" class="btn-line" data-mrole="${m.id}" aria-haspopup="dialog">${admins.includes(m.id) ? t('admin') : t('dNormal')}${admins.includes(m.id) ? icon('help') : ''}</button>
          ${m.me ? `<button type="button" class="btn-line" data-mleave="${m.id}" aria-haspopup="dialog">${icon('logout')}${t('dLeave')}</button>` : `<button type="button" class="btn-line" data-mremove="${m.id}" aria-haspopup="dialog">${icon('close')}${t('dRemoveDots')}</button>`}</span></div>`).join('')}</div>
        ${!rows.length ? `<p class="d-muted" style="padding:16px 4px">${t('noResults', { x: esc(ST.filter) })}</p>` : ''}`;
    } else {
      const map = { single: ['dSingleP', 'dNoSingle'], multi: ['dMultiP', 'dNoMulti'], requests: ['dReqP', 'dNoRequests'] }[WS.tab];
      panel = `<div class="st-band"><p>${t(map[0])}</p></div><div class="d-empty">${D.emptyArt()}<div><strong>${t(map[1])}</strong></div></div>`;
    }
    return `<h1 class="st-title" tabindex="-1">${t('dCollaborators')}<span class="count-chip">${ids.length}</span></h1>
      <div class="st-tabs" role="tablist">${tabs.map(([v, k, n]) => `<button type="button" role="tab" data-tab="${v}" aria-selected="${WS.tab === v}">${t(k, { n })}</button>`).join('')}</div>
      <div role="tabpanel">${panel}</div>`;
  }
  const visIco = v => ({ public: ['globe', 'ic-success'], workspace: ['people', 'ic-warn'], private: ['lock', 'ic-danger'] }[v]);
  function ruleLine(kind, v, who) {
    const key = kind === 'create' ? { any: 'dAnyCanCreate', admins: 'dAdminsCanCreate', none: 'dNobodyCreate' }[who] : { any: 'dAnyCanDelete', admins: 'dAdminsCanDelete', none: 'dNobodyDelete' }[who];
    const [ic, cls] = visIco(v);
    return `<p>${t(key, { i: `<span class="${cls}" style="display:inline-flex">${icon(ic)}</span>`, x: t({ public: 'dPublicL', workspace: 'dWorkspaceVisL', private: 'dPrivateL' }[v]) })}</p>`;
  }
  function wsSettings() {
    const w = D.wsById(ST.ws), r = w.rules;
    const restricted = `
      <div class="sset"><h3>${t('dMembership')}</h3><div class="line"><div class="txt"><p>${r.membership === 'any' ? t('dMembershipP') : t('dMembershipDom', { x: esc(r.domain) })}</p></div><button type="button" class="btn-line" data-rule="membership">${t('dChange')}</button></div></div>
      <div class="sset"><h3>${t('dBoardCreation')}</h3><div class="line"><div class="txt">${['public', 'workspace', 'private'].map(v => ruleLine('create', v, r.create[v])).join('')}</div><button type="button" class="btn-line" data-rule="create">${t('dChange')}</button></div></div>
      <div class="sset"><h3>${t('dBoardDeletion')}</h3><div class="line"><div class="txt">${['public', 'workspace', 'private'].map(v => ruleLine('delete', v, r.del[v])).join('')}</div><button type="button" class="btn-line" data-rule="del">${t('dChange')}</button></div></div>
      <div class="sset"><h3>${t('dGuestSharing')}</h3><div class="line"><div class="txt"><p>${r.guests === 'any' ? t('dGuestAny') : t('dGuestMembers')}</p></div><button type="button" class="btn-line" data-rule="guests">${t('dChange')}</button></div></div>`;
    return `<h1 class="st-title" tabindex="-1">${t('dWsSettings')}</h1>
      ${ST.editing ? `<div class="ws-edit" role="group" aria-label="${t('dEditDetails')}">
          <div class="field"><label for="we-name">${t('dWsName')} <span style="color:var(--ds-text-danger)" aria-hidden="true">*</span></label><input id="we-name" class="input" value="${esc(w.name)}" aria-required="true"><span class="field-error" id="we-err" hidden>${icon('warn', 12)}${t('dNameReq')}</span></div>
          <div class="field"><label for="we-short">${t('dWsShort')} <span style="color:var(--ds-text-danger)" aria-hidden="true">*</span></label><input id="we-short" class="input" value="${esc(w.short)}" dir="ltr"></div>
          <div class="field"><label for="we-web">${t('dWebsite')}</label><input id="we-web" class="input" value="${esc(w.website)}" dir="ltr" placeholder="https://"></div>
          <div class="field"><label for="we-desc">${t('dDescOpt')}</label><textarea id="we-desc" class="textarea" dir="auto">${esc(D.wsDesc(w))}</textarea></div>
          <div class="row"><button type="button" class="btn btn-primary" data-x="we-save">${t('save')}</button><button type="button" class="btn btn-subtle" data-x="we-cancel">${t('cancel')}</button></div></div>`
        : `<div class="wsh">${D.wsLogo(w, 60)}<div><div class="nm"><span>${esc(w.name)}</span><button type="button" class="ibtn" data-x="we-edit" aria-label="${t('dEditDetails')}">${icon('pencil')}</button></div>
          <div class="meta"><span>${icon(w.vis === 'public' ? 'globe' : 'lock')}${t(w.vis === 'public' ? 'visPublic' : 'visPrivate')}</span>${w.website ? `<a class="d-link" href="${esc(w.website)}" target="_blank" rel="noopener">${esc(w.website)}</a>` : ''}</div></div></div>
          <p class="ws-desc" dir="auto">${esc(D.wsDesc(w))}</p>`}
      <div class="sset"><h3><span class="ai-ic" style="display:inline-flex">${icon('sparkles', 20)}</span>${t('dAiH')}</h3><div class="line"><div class="txt"><p style="display:block">${w.ai ? t('dAiP1') : t('dAiP1off')}<br>${t('dAiP2')}</p><a class="d-link" href="${H.account}#ai">${t('dLearnAi')}</a></div><input type="checkbox" class="toggle toggle-lg" data-x="ai" ${w.ai ? 'checked' : ''} aria-label="${t('dAiH')}" style="margin-top:8px"></div></div>
      <div class="sset"><h3>${t('dWsVis')}</h3><div class="line"><div class="txt"><p><span class="${w.vis === 'public' ? 'ic-success' : 'ic-danger'}" style="display:inline-flex">${icon(w.vis === 'public' ? 'globe' : 'lock')}</span>${t(w.vis === 'public' ? 'dVisPubLine' : 'dVisPrivLine')}</p></div><button type="button" class="btn-line" data-x="vis" aria-haspopup="dialog">${t('dChange')}</button></div></div>
      ${restricted}
      <div class="sset"><h3>${t('dSlackH')}</h3><div class="line"><div class="txt"><p style="display:block">${t('dSlackP')} <a class="d-link" href="${H.account}#help">${t('dLearnMore')}</a></p></div><button type="button" class="btn-line btn-slack" data-x="slack">${icon('hashmark')}${t('dAddSlack')}</button></div></div>
      <button type="button" class="danger-link" data-x="delete-ws">${t('dDeleteWs')}</button>`;
  }
  function wsExport() {
    return `<h1 class="st-title" tabindex="-1">${t('dExportH')}</h1><p class="st-lede">${t('dExportP')}</p>
      <label class="check" style="margin-inline-start:-12px;width:max-content"><input type="checkbox" data-x="att" checked><span>${t('dExportAtt')}</span></label>
      <div class="od-row" style="margin:16px 0 32px"><button type="button" class="btn btn-primary" data-exp="CSV">${icon('download')}${t('dExportCsv')}</button><button type="button" class="btn" data-exp="JSON">${icon('download')}${t('dExportJson')}</button></div>
      <div class="sset"><h3>${t('dExportsH')}</h3>${WS.exports.length ? WS.exports.map(x => `<p class="od-row" style="padding:8px 0">${icon('download')}<span>${t('dExportRow', { x: 'RS Marketing.' + x.toLowerCase(), y: t('dJustNow') })}</span></p>`).join('') : `<p class="d-muted">${t('dNoExports')}</p>`}</div>`;
  }
  /* workspace table and calendar */
  function wvCards() {
    if (!WS.sel.has('rs-pipe')) return [];
    const out = [];
    GW.data.lists.forEach(l => l.cards.forEach(c => {
      if (!WS.showDone && c.due && c.due.done) return;
      const st = GW.Board.dueState(c);
      if (WS.due === 'over' && st !== 'over') return;
      if (WS.due === 'week' && !(c.due && !c.due.done && new Date(c.due.at) >= GW.NOW && new Date(c.due.at) - GW.NOW <= 7 * 864e5)) return;
      if (WS.due === 'none' && c.due) return;
      out.push({ c, l });
    }));
    return out;
  }
  function wvHead(title) {
    return `<div class="wv-head"><h1 tabindex="-1" class="st-title" style="margin:0">${title}</h1><button type="button" class="wv-filter" data-x="wv-filter" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('dFilter')}">${icon('filter')}</button></div>`;
  }
  const wvEmpty = () => `<div class="d-empty">${D.emptyArt()}<div><strong>${t('dNoBoardsSel')}</strong><p>${t('dSelectBoards')}</p></div></div>`;
  function wsTable() {
    const rows = wvCards();
    if (WS.sortKey === 'due') rows.sort((a, b) => (a.c.due ? new Date(a.c.due.at) : Infinity) - (b.c.due ? new Date(b.c.due.at) : Infinity));
    else rows.sort((a, b) => a.c.name.localeCompare(b.c.name));
    if (!WS.sel.size) return wvHead(t('viewTable')) + wvEmpty();
    return wvHead(t('viewTable')) + `<p class="d-muted" style="margin-bottom:8px">${t('dCardsN', { n: rows.length })}</p>
      <table class="wt"><thead><tr><th scope="col"><button type="button" data-sort="name">${t('dCardCol')}${WS.sortKey === 'name' ? icon('chevDown') : ''}</button></th><th scope="col">${t('dListCol')}</th><th scope="col">${t('dBoardCol')}</th><th scope="col">${t('dLabelsCol')}</th><th scope="col">${t('dMembersCol')}</th><th scope="col"><button type="button" data-sort="due">${t('dDueCol')}${WS.sortKey === 'due' ? icon('chevDown') : ''}</button></th></tr></thead>
      <tbody>${rows.map(({ c, l }) => `<tr><td><a href="${H.card}?card=${c.id}" dir="auto">${esc(c.name)}</a></td><td>${esc(l.name)}</td><td>${esc(GW.data.board.name)}</td>
        <td><span class="lbs">${c.labels.map(id => GW.labelById(id)).filter(Boolean).map(lb => GW.labelHTML(lb)).join('')}</span></td><td><span class="avs">${c.members.map(id => GW.avatar(GW.member(id))).join('')}</span></td><td>${c.due ? D.duePill(c) : ''}</td></tr>`).join('')}</tbody></table>
      ${rows.length ? '' : `<p class="d-muted" style="padding:16px 8px">${t('dNoCardsMatch')}</p>`}`;
  }
  function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function wsCalendar() {
    const a = new Date(WS.anchor); a.setHours(0, 0, 0, 0);
    const dows = GW.dow();
    const cards = wvCards().filter(x => x.c.due);
    let days = [];
    if (WS.mode === 'week') { const s = new Date(a); s.setDate(a.getDate() - a.getDay()); for (let i = 0; i < 7; i++) { const d = new Date(s); d.setDate(s.getDate() + i); days.push(d); } }
    else { const f = new Date(a.getFullYear(), a.getMonth(), 1); const s = new Date(f); s.setDate(1 - f.getDay()); for (let i = 0; i < 42; i++) { const d = new Date(s); d.setDate(s.getDate() + i); days.push(d); } }
    const col = d => {
      const on = cards.filter(x => sameDay(new Date(x.c.due.at), d));
      const lbl = WS.mode === 'week' ? `<span>${dows[d.getDay()]}</span><b>${d.getDate() === 1 ? (isAr() ? d.getDate() + ' ' + GW.monthLong(d.getMonth()) : GW.fmtDate(d)) : d.getDate()}</b>` : `<b>${d.getDate()}</b>`;
      return `<div class="col${d.getDay() === 0 || d.getDay() === 6 ? ' we' : ''}${sameDay(d, GW.NOW) ? ' today' : ''}${WS.mode === 'month' && d.getMonth() !== a.getMonth() ? ' out' : ''}" role="gridcell" aria-label="${GW.fmtDate(d)}"><div class="dh">${lbl}</div>
        ${on.map(({ c, l }) => `<a class="cal-card" href="${H.card}?card=${c.id}"><span dir="auto" class="od-clamp-2">${esc(c.name)}</span><span class="bd od-truncate">${esc(l.name)}</span></a>`).join('')}</div>`;
    };
    const monthLbl = isAr() ? `${GW.monthLong(a.getMonth())} ${a.getFullYear()}` : `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][a.getMonth()]} ${a.getFullYear()}`;
    return wvHead(t('viewCalendar')) + `<div class="wv-bar"><button type="button" class="btn-line" data-x="month" aria-haspopup="dialog" style="min-width:112px">${monthLbl}${icon('chevDown')}</button><span class="gap"></span>
        <button type="button" class="btn-line sq chev-flip" data-x="prev" aria-label="${t('dPrev')}">${icon('chevLeft')}</button><button type="button" class="btn-line" data-x="today">${t('dToday')}</button><button type="button" class="btn-line sq chev-flip" data-x="next" aria-label="${t('dNext')}">${icon('chevRight')}</button>
        <span class="vsep"></span><button type="button" class="btn-line" data-x="mode" aria-haspopup="dialog" style="min-width:93px">${t(WS.mode === 'week' ? 'dWeek' : 'dMonth')}${icon('chevDown')}</button></div>
      ${WS.mode === 'month' ? `<div class="cal month" role="row" style="border-bottom:0">${dows.map(x => `<div class="col" style="min-height:0;padding:4px"><div class="dh" style="margin:0"><span>${x}</span></div></div>`).join('')}</div>` : ''}
      <div class="cal${WS.mode === 'month' ? ' month' : ''}" role="grid" aria-label="${t('viewCalendar')}">${days.map(col).join('')}</div>
      ${WS.sel.size ? '' : wvEmpty()}`;
  }
  function wvFilterPanel(rerender) {
    return {
      title: t('dFilter'), width: 304,
      render: () => `<div class="sec-h">${t('dBoardsPick')}</div>
        ${D.boards.filter(b => b.ws === ST.ws).map(b => `<label class="check"><input type="checkbox" data-sel="${b.id}" ${WS.sel.has(b.id) ? 'checked' : ''}><span class="od-row" style="--od-gap:8px"><span style="width:24px;height:20px;border-radius:3px;background:${D.boardBg(b)};flex:none"></span><span>${esc(D.boardName(b))}</span></span></label>`).join('')}
        <div class="sec-h">${t('dDuePick')}</div>
        ${[['any', 'dAnyDue'], ['over', 'dOverdue'], ['week', 'dNextWeek'], ['none', 'dNoDates']].map(([v, k]) => `<label class="check"><input type="radio" name="wv-due" value="${v}" ${WS.due === v ? 'checked' : ''}><span>${t(k)}</span></label>`).join('')}
        <div class="sep"></div><label class="check"><input type="checkbox" data-x="done" ${WS.showDone ? 'checked' : ''}><span>${t('dShowDone')}</span></label>`,
      bind: (b) => {
        b.querySelectorAll('[data-sel]').forEach(x => x.onchange = () => { x.checked ? WS.sel.add(x.dataset.sel) : WS.sel.delete(x.dataset.sel); rerender(); });
        b.querySelectorAll('[name="wv-due"]').forEach(x => x.onchange = () => { WS.due = x.value; rerender(); });
        b.querySelector('[data-x="done"]').onchange = e => { WS.showDone = e.target.checked; rerender(); };
      }
    };
  }
  function wsRerenderKeepPop() {
    const main = document.querySelector('.wv'); if (!main) return;
    main.innerHTML = ST.view === 'table' ? wsTable() : wsCalendar();
    bindWv(document.getElementById('app'));
    const f = document.querySelector('[data-x="wv-filter"]');
    if (Pop.cur && f) { Pop.cur.anchor = f; f.setAttribute('aria-expanded', 'true'); }
  }
  function bindWv(app) {
    const f = app.querySelector('[data-x="wv-filter"]'); if (f) f.onclick = () => Pop.open(f, wvFilterPanel(wsRerenderKeepPop), { align: 'end' });
    app.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => { WS.sortKey = b.dataset.sort; wsRerenderKeepPop(); document.querySelector(`[data-sort="${b.dataset.sort}"]`).focus(); });
    const step = dir => { const a = new Date(WS.anchor); if (WS.mode === 'week') a.setDate(a.getDate() + 7 * dir); else a.setMonth(a.getMonth() + dir); WS.anchor = a; wsRerenderKeepPop(); };
    const on = (k, fn) => { const x = app.querySelector(`[data-x="${k}"]`); if (x) x.onclick = fn; };
    on('prev', () => { step(-1); app.querySelector('[data-x="prev"]').focus(); });
    on('next', () => { step(1); app.querySelector('[data-x="next"]').focus(); });
    on('today', () => { WS.anchor = new Date(GW.NOW); wsRerenderKeepPop(); app.querySelector('[data-x="today"]').focus(); });
    on('mode', () => { const b = app.querySelector('[data-x="mode"]'); Pop.open(b, D.choicePanel(t('dWeek') + ' / ' + t('dMonth'), [{ v: 'week', label: t('dWeek') }, { v: 'month', label: t('dMonth') }], WS.mode, (v, ctx) => { WS.mode = v; ctx.close(); wsRerenderKeepPop(); app.querySelector('[data-x="mode"]').focus(); }), { width: 200 }); });
    on('month', () => {
      const b = app.querySelector('[data-x="month"]'); const yr = new Date(WS.anchor).getFullYear();
      Pop.open(b, { title: t('dPickMonth'), width: 280, render: () => `<div class="pop-pad" style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px">${Array.from({ length: 12 }, (_, i) => `<button type="button" class="btn${new Date(WS.anchor).getMonth() === i ? ' btn-primary' : ' btn-subtle'}" data-m="${i}">${GW.monthLong(i)}</button>`).join('')}</div><p class="pop-note" style="text-align:center;margin-top:8px">${yr}</p>`,
        bind: (bb, ctx) => bb.querySelectorAll('[data-m]').forEach(x => x.onclick = () => { const a = new Date(WS.anchor); a.setDate(1); a.setMonth(+x.dataset.m); WS.anchor = a; ctx.close(); wsRerenderKeepPop(); }) });
    });
  }
  function bindWs(app) {
    const on = (k, fn) => app.querySelectorAll(`[data-x="${k}"]`).forEach(x => x.onclick = () => fn(x));
    bindWv(app);
    if (ST.view === 'boards') {
      const s = app.querySelector('#wb-sort'); if (s) s.onchange = () => { ST.sort = s.value; D.renderSettings(); document.getElementById('wb-sort').focus(); };
      const q = app.querySelector('#wb-q'); if (q) q.oninput = () => { ST.q = q.value; D.renderSettings(); const n = document.getElementById('wb-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
      on('create-tile', b => D.openSide(b, D.createBoardPanel(ST.ws, () => D.renderSettings())));
      on('closed', b => GW.dialog.open(`<div class="dialog-h"><h2>${t('dClosedBoards')}</h2><button class="ibtn" type="button" data-x="close" aria-label="${t('close')}">${icon('close')}</button></div><div class="d-empty">${D.emptyArt()}<div><strong>${t('dNoClosed')}</strong></div></div>`, d => { d.querySelector('[data-x="close"]').onclick = () => GW.dialog.close(); }, t('dClosedBoards'), b));
      D.bindTiles(app, D.renderSettings);
    }
    if (ST.view === 'members') {
      app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { WS.tab = b.dataset.tab; D.renderSettings(); document.querySelector(`[data-tab="${WS.tab}"]`).focus(); });
      app.querySelectorAll('[role="tab"]').forEach(b => b.onkeydown = e => { if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; const tabs = [...app.querySelectorAll('[role="tab"]')]; const i = tabs.indexOf(b); const d = (e.key === 'ArrowRight') !== GW.isRTL() ? 1 : -1; tabs[(i + d + tabs.length) % tabs.length].click(); });
      const mf = app.querySelector('[data-x="mfilter"]'); if (mf) mf.oninput = () => { ST.filter = mf.value; D.renderSettings(); const n = document.querySelector('[data-x="mfilter"]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
      on('invite', b => D.openInvite(b));
      app.querySelectorAll('[data-mboards]').forEach(b => b.onclick = () => Pop.open(b, { title: t('dMemberBoards'), render: () => D.boards.filter(x => x.ws === ST.ws).map(x => x.real ? GW.miLink('', `<span class="od-row" style="--od-gap:8px"><span style="width:24px;height:20px;border-radius:3px;background:${D.boardBg(x)};flex:none"></span>${esc(D.boardName(x))}</span>`, H.board) : '').join('') }));
      app.querySelectorAll('[data-mrole]').forEach(b => b.onclick = () => {
        const id = b.dataset.mrole, adm = D.wsAdmins[ST.ws], isA = adm.includes(id), last = isA && adm.length === 1;
        Pop.open(b, D.choicePanel(t('dChangePerm'), [{ v: 'admin', label: t('admin'), sub: t('dAdminSub') }, { v: 'normal', label: t('dNormal'), sub: t('dNormalSub'), disabled: last }], isA ? 'admin' : 'normal', (v, ctx) => {
          const i = adm.indexOf(id); if (v === 'admin' && i < 0) adm.push(id); if (v === 'normal' && i >= 0) adm.splice(i, 1); ctx.close(); D.renderSettings(); const n = document.querySelector(`[data-mrole="${id}"]`); n && n.focus();
        }, last ? t('dLastAdmin') : ''), { width: 320 });
      });
      app.querySelectorAll('[data-mleave]').forEach(b => b.onclick = () => {
        const last = D.wsAdmins[ST.ws].length === 1 && D.wsAdmins[ST.ws][0] === 'g';
        Pop.open(b, { title: t('dLeaveWs'), render: () => `<p class="pop-note">${last ? t('dLeaveOnlyAdmin') : t('dLeaveWsP')}</p><div class="pop-pad"><button type="button" class="btn btn-danger btn-block" data-x="go" ${last ? 'disabled' : ''}>${t('dLeaveWs')}</button></div>`,
          bind: (bb, ctx) => { bb.querySelector('[data-x="go"]').onclick = () => { ctx.close(); navGo(H.boardsHome); }; } });
      });
      app.querySelectorAll('[data-mremove]').forEach(b => b.onclick = () => {
        const id = b.dataset.mremove, m = GW.member(id);
        Pop.open(b, { title: t('dRemoveWs'), width: 320, render: () => `<button type="button" class="mi" data-x="rm" style="align-items:flex-start;padding:8px 12px"><span class="stack"><span>${t('dRemoveWs')}</span><span class="sub">${t('dRemoveWsP')}</span></span></button>
          <button type="button" class="mi" data-x="deact" style="align-items:flex-start;padding:8px 12px"><span class="stack"><span>${t('dDeactivate')}</span><span class="sub">${t('dDeactivateP')}</span></span></button>`,
          bind: (bb, ctx) => {
            bb.querySelector('[data-x="rm"]').onclick = () => { D.wsMembers[ST.ws] = D.wsMembers[ST.ws].filter(x => x !== id); D.wsAdmins[ST.ws] = D.wsAdmins[ST.ws].filter(x => x !== id); ctx.close(); D.renderSettings();
              GW.flag(t('dRemoved', { x: m.name }), () => { D.wsMembers[ST.ws].push(id); D.renderSettings(); }); const h = document.querySelector('.st-title'); h && h.focus(); };
            bb.querySelector('[data-x="deact"]').onclick = () => { D.wsMembers[ST.ws] = D.wsMembers[ST.ws].filter(x => x !== id); ctx.close(); D.renderSettings(); GW.flag(t('dRemoved', { x: m.name })); };
          } });
      });
    }
    if (ST.view === 'settings') {
      const w = D.wsById(ST.ws);
      on('we-edit', () => { ST.editing = true; D.renderSettings(); document.getElementById('we-name').focus(); });
      on('we-cancel', () => { ST.editing = false; D.renderSettings(); document.querySelector('[data-x="we-edit"]').focus(); });
      on('we-save', () => {
        const n = document.getElementById('we-name');
        if (!n.value.trim()) { n.classList.add('is-invalid'); n.setAttribute('aria-describedby', 'we-err'); document.getElementById('we-err').hidden = false; n.focus(); return; }
        w.name = n.value.trim(); w.short = document.getElementById('we-short').value.trim() || w.short; w.website = document.getElementById('we-web').value.trim(); w.desc = document.getElementById('we-desc').value;
        ST.editing = false; D.renderSettings(); GW.flag(t('dSaved')); document.querySelector('[data-x="we-edit"]').focus();
      });
      on('vis', b => Pop.open(b, D.choicePanel(t('dSelectVis'), [{ v: 'private', ic: 'lock', label: t('visPrivate'), sub: t('dVisPrivSub') }, { v: 'public', ic: 'globe', label: t('visPublic'), sub: t('dVisPubSub') }], w.vis, (v, ctx) => { w.vis = v; ctx.close(); D.renderSettings(); document.querySelector('[data-x="vis"]').focus(); }), { width: 360 }));
      on('slack', () => GW.flag(t('dSlackFlag')));
      const ai = app.querySelector('[data-x="ai"]'); if (ai) ai.onchange = () => { w.ai = ai.checked; D.renderSettings(); document.querySelector('[data-x="ai"]').focus(); };
      app.querySelectorAll('[data-rule]').forEach(b => b.onclick = () => openRule(b, w));
      on('delete-ws', b => Pop.open(b, {
        title: t('dDeleteWsH'), width: 320,
        render: () => `<p class="pop-note">${t('dDeleteWsP', { x: esc(w.name) })}</p><div class="field"><label for="dw-n">${t('dWsName')}</label><input id="dw-n" class="input" data-autofocus></div><div class="pop-pad"><button type="button" class="btn btn-danger btn-block" data-x="go" disabled>${t('dDeleteWsBtn')}</button></div>`,
        bind: (bb, ctx) => { const i = bb.querySelector('#dw-n'), g = bb.querySelector('[data-x="go"]'); i.oninput = () => { g.disabled = i.value.trim() !== w.name; }; g.onclick = () => { ctx.close(); GW.flag(t('dWsDeleted', { x: w.name })); }; }
      }));
    }
    if (ST.view === 'export') {
      app.querySelectorAll('[data-exp]').forEach(b => b.onclick = () => { WS.exports.unshift(b.dataset.exp); D.renderSettings(); GW.flag(t('dExportReady', { x: 'RS Marketing.' + b.dataset.exp.toLowerCase() })); });
    }
  }
  function openRule(b, w) {
    const r = w.rules, k = b.dataset.rule;
    const who = [{ v: 'any', label: t('dAnyMember') }, { v: 'admins', label: t('dOnlyAdmins') }, { v: 'none', label: t('dNobody') }];
    const done = (ctx) => { ctx.close(); D.renderSettings(); GW.flag(t('dSaved')); const n = document.querySelector(`[data-rule="${k}"]`); n && n.focus(); };
    if (k === 'membership') {
      Pop.open(b, { title: t('dMembership'), width: 320, render: () => `${[['any', 'dAnyoneAdded'], ['domain', 'dDomainOnly']].map(([v, l]) => `<label class="check"><input type="radio" name="mr" value="${v}" ${r.membership === v ? 'checked' : ''}><span>${t(l)}</span></label>`).join('')}
        <div class="field" style="margin-top:8px"><label for="mr-d">${t('dDomain')}</label><input id="mr-d" class="input" dir="ltr" placeholder="rsmarketing.com" value="${esc(r.domain)}"></div><div class="pop-pad"><button type="button" class="btn btn-primary" data-x="go">${t('save')}</button></div>`,
        bind: (bb, ctx) => { bb.querySelector('[data-x="go"]').onclick = () => { const v = bb.querySelector('[name="mr"]:checked').value; const d = bb.querySelector('#mr-d').value.trim(); r.membership = v === 'domain' && d ? 'domain' : 'any'; r.domain = d; done(ctx); }; } });
    } else if (k === 'guests') {
      Pop.open(b, D.choicePanel(t('dGuestSharing'), [{ v: 'any', label: t('dAnyGuest'), sub: t('dGuestAny') }, { v: 'members', label: t('dMembersOnly'), sub: t('dGuestMembers') }], r.guests, (v, ctx) => { r.guests = v; done(ctx); }), { width: 320 });
    } else {
      const obj = k === 'create' ? r.create : r.del;
      Pop.open(b, { title: k === 'create' ? t('dWhoCreate') : t('dWhoDelete'), width: 320,
        render: () => ['public', 'workspace', 'private'].map(v => `<div class="field"><label for="rr-${v}">${t({ public: 'visPublic', workspace: 'visWorkspace', private: 'visPrivate' }[v])}</label><select id="rr-${v}" class="select">${who.map(o => `<option value="${o.v}" ${obj[v] === o.v ? 'selected' : ''}>${o.label}</option>`).join('')}</select></div>`).join('') + `<div class="pop-pad"><button type="button" class="btn btn-primary" data-x="go">${t('save')}</button></div>`,
        bind: (bb, ctx) => { bb.querySelector('[data-x="go"]').onclick = () => { ['public', 'workspace', 'private'].forEach(v => { obj[v] = bb.querySelector('#rr-' + v).value; }); done(ctx); }; } });
    }
  }

  /* invite and create-workspace dialogs */
  D.openInvite = function (ret) {
    const st = { v: '', link: false, err: false };
    function draw(d) {
      d.innerHTML = `<div class="dialog-h"><h2>${t('dInviteTitle')}</h2><button class="ibtn" type="button" data-x="close" aria-label="${t('close')}">${icon('close')}</button></div>
        <div class="field"><label for="inv-v">${t('emailOrName')}</label><input id="inv-v" class="input${st.err ? ' is-invalid' : ''}" data-autofocus value="${esc(st.v)}" aria-describedby="inv-help${st.err ? ' inv-err' : ''}"><span class="helper" id="inv-help">${t('dInviteHelp')}</span>${st.err ? `<span class="field-error" id="inv-err">${icon('warn', 12)}${t('enterEmail')}</span>` : ''}</div>
        <div class="field"><label for="inv-m">${t('dInviteMsgL')}</label><textarea id="inv-m" class="textarea" dir="auto">${t('dInviteMsg')}</textarea></div>
        <div class="od-row" style="justify-content:space-between;flex-wrap:wrap;margin-top:8px"><span class="od-row" style="--od-gap:8px"><span class="d-muted">${t('dInviteLinkP')}</span>${st.link ? `<button type="button" class="link-btn" data-x="copy">${t('copyLink')}</button><button type="button" class="link-btn" data-x="dis">${t('dDisableLink')}</button>` : `<button type="button" class="link-btn" data-x="link">${t('createLink')}</button>`}</span>
        <button type="button" class="btn btn-primary" data-x="send">${t('dSendInvite')}</button></div>`;
      d.querySelector('[data-x="close"]').onclick = () => GW.dialog.close();
      const i = d.querySelector('#inv-v'); i.oninput = () => { st.v = i.value; };
      const send = () => { if (!st.v.trim()) { st.err = true; draw(d); d.querySelector('#inv-v').focus(); return; } const who = st.v.trim(); GW.dialog.close(); GW.flag(t('invited', { x: who })); };
      i.onkeydown = e => { if (e.key === 'Enter') send(); };
      d.querySelector('[data-x="send"]').onclick = send;
      const l = d.querySelector('[data-x="link"]'); if (l) l.onclick = () => { st.link = true; draw(d); d.querySelector('[data-x="copy"]').focus(); };
      const c = d.querySelector('[data-x="copy"]'); if (c) c.onclick = () => { GW.copyText(location.href); GW.flag(t('linkCopied')); };
      const ds = d.querySelector('[data-x="dis"]'); if (ds) ds.onclick = () => { st.link = false; draw(d); d.querySelector('[data-x="link"]').focus(); };
    }
    GW.dialog.open('', draw, t('dInviteTitle'), ret);
  };
  D.openCreateWs = function (ret, after) {
    const st = { step: 1, name: '', type: '', desc: '', touched: false, invite: '' };
    function draw(d) {
      if (st.step === 1) {
        d.innerHTML = `<div class="dialog-h"><h2>${t('dBuildWs')}</h2><button class="ibtn" type="button" data-x="close" aria-label="${t('close')}">${icon('close')}</button></div>
          <p class="d-muted" style="margin-bottom:20px">${t('dBuildWsP')}</p>
          <div class="field"><label for="cw-n">${t('dWsName')} <span style="color:var(--ds-text-danger)" aria-hidden="true">*</span></label><input id="cw-n" class="input${st.touched && !st.name.trim() ? ' is-invalid' : ''}" data-autofocus value="${esc(st.name)}" placeholder="RS Marketing" aria-required="true">${st.touched && !st.name.trim() ? `<span class="field-error">${icon('warn', 12)}${t('dNameReq')}</span>` : ''}</div>
          <div class="field"><label for="cw-t">${t('dWsType')} <span style="color:var(--ds-text-danger)" aria-hidden="true">*</span></label><select id="cw-t" class="select"><option value="">${t('dChooseType')}</option>${['dTypeMarketing', 'dTypeOps', 'dTypeEng', 'dTypeSmall', 'dTypeSales', 'dTypeHr', 'dTypeEdu', 'dTypeOther'].map(k => `<option value="${k}" ${st.type === k ? 'selected' : ''}>${t(k)}</option>`).join('')}</select></div>
          <div class="field"><label for="cw-d">${t('dWsDescL')}</label><textarea id="cw-d" class="textarea" placeholder="${t('dWsDescPh')}" dir="auto">${esc(st.desc)}</textarea><span class="helper">${t('dWsDescHelp')}</span></div>
          <button type="button" class="btn btn-primary btn-block" data-x="next" ${st.name.trim() && st.type ? '' : 'disabled'}>${t('dContinue')}</button>`;
        const n = d.querySelector('#cw-n'), ty = d.querySelector('#cw-t'), nx = d.querySelector('[data-x="next"]');
        const upd = () => { nx.disabled = !(st.name.trim() && st.type); };
        n.oninput = () => { st.name = n.value; upd(); }; n.onblur = () => { if (!st.name.trim() && !st.touched) { st.touched = true; draw(d); } };
        ty.onchange = () => { st.type = ty.value; upd(); }; d.querySelector('#cw-d').oninput = e => { st.desc = e.target.value; };
        nx.onclick = () => { st.step = 2; draw(d); d.querySelector('#cw-i').focus(); };
      } else {
        d.innerHTML = `<div class="dialog-h"><h2>${t('dInviteTeam')}</h2><button class="ibtn" type="button" data-x="close" aria-label="${t('close')}">${icon('close')}</button></div>
          <p class="d-muted" style="margin-bottom:20px">${t('dInviteTeamP')}</p>
          <div class="field"><label for="cw-i">${t('emailOrName')}</label><input id="cw-i" class="input" value="${esc(st.invite)}" placeholder="name@rsmarketing.com"></div>
          <div class="od-row" style="justify-content:space-between"><button type="button" class="btn btn-subtle" data-x="later">${t('dLater')}</button><button type="button" class="btn btn-primary" data-x="done">${t('dSendInvite')}</button></div>`;
        const fin = withInvite => {
          const id = 'w' + Date.now().toString(36);
          D.workspaces.push({ id, name: st.name.trim(), short: st.name.trim().toLowerCase().replace(/[^a-z0-9]/g, ''), letter: st.name.trim()[0].toUpperCase(), vis: 'private', desc: st.desc, website: '', ai: true, rules: JSON.parse(JSON.stringify(D.workspaces[0].rules)) });
          D.wsMembers[id] = ['g']; D.wsAdmins[id] = ['g'];
          GW.dialog.close(); GW.flag(t('dWsCreated', { x: st.name.trim() })); if (withInvite && st.invite.trim()) GW.flag(t('invited', { x: st.invite.trim() }));
          if (after) after(id); else if (D.render) D.render();
        };
        d.querySelector('#cw-i').oninput = e => { st.invite = e.target.value; };
        d.querySelector('[data-x="later"]').onclick = () => fin(false);
        d.querySelector('[data-x="done"]').onclick = () => fin(true);
      }
      d.querySelector('[data-x="close"]').onclick = () => GW.dialog.close();
    }
    GW.dialog.open('', draw, t('dBuildWs'), ret);
  };

  /* ───────── account views ───────── */
  const AC = (D.acc = { username: 'gtmworks', bio: '', uErr: '', freq: 'periodically', events: { dEvComments: true, dEvDue: true, dEvRemoved: true, dEvAttach: false, dEvCreated: false, dEvMoved: false, dEvArchived: false }, desktop: false, marketing: false, suggestions: true, aiMine: true, cardsDue: 'all', q: '', archived: false, starredOnly: false, desc: true, when: 'any' });
  function accView() {
    switch (ST.view) {
      case 'activity': return accActivity();
      case 'cards': return accCards();
      case 'settings': return accSettings();
      case 'apps': return `<h1 class="st-title" tabindex="-1">${t('dAppsH')}</h1><p class="st-lede">${t('dAppsP')}</p><div class="d-empty" style="justify-content:flex-start;padding-inline:0">${D.emptyArt()}<div><strong>${t('dNoApps')}</strong></div></div>
        <div class="sset"><h3>${t('dTokens')}</h3><div class="line"><div class="txt"><p class="d-muted">${t('dDevPortal')}</p></div><button type="button" class="btn-line" data-x="portal">${t('dDevPortal')}${icon('external')}</button></div></div>`;
      case 'labs': return `<h1 class="st-title" tabindex="-1">${t('dLabsH')}</h1><p class="st-lede">${t('dLabsP')}</p><div class="d-empty" style="justify-content:flex-start;padding-inline:0">${D.emptyArt()}<div><strong>${t('dNoLabs')}</strong></div></div>`;
      case 'ai': return `<h1 class="st-title" tabindex="-1">${t('dAiSetH')}</h1><p class="st-lede">${t('dAiSetP')}</p><div class="set-sec"><div class="set-row"><span class="od-field"><span>${t('dAiMine')}</span><span class="helper">${t('dAiP2')}</span></span><input type="checkbox" class="toggle toggle-lg" data-x="aimine" ${AC.aiMine ? 'checked' : ''} aria-label="${t('dAiMine')}"></div></div>`;
      case 'search': return accSearch();
      case 'help': return `<h1 class="st-title" tabindex="-1">${t('dHelpH')}</h1><p class="st-lede">${t('dHelpP')}</p>
        <div class="au-report"><span class="ico">${icon('rocket')}</span><span class="od-field"><span>${t('dHelpGuide')}</span><span class="d-muted">${t('dHelpGuideP')}</span></span><a class="btn" href="${H.board}">${t('dContinue')}</a></div>
        <div class="au-report"><span class="ico">${icon('keyboard')}</span><span class="od-field"><span>${t('dHelpShort')}</span><span class="d-muted">${t('dHelpShortP')}</span></span><button type="button" class="btn" data-x="shortcuts">${t('dHelpShort')}</button></div>
        <div class="au-report"><span class="ico">${icon('feedback')}</span><span class="od-field"><span>${t('dHelpContact')}</span><span class="d-muted">${t('dHelpContactP')}</span></span><button type="button" class="btn" data-x="contact">${t('dHelpContact')}</button></div>`;
      case 'privacy': return `<h1 class="st-title" tabindex="-1">${t('dPrivacyH')}</h1><div class="set-sec"><p style="margin-bottom:12px">${t('dPrivacyP1')}</p><p style="margin-bottom:12px">${t('dPrivacyP2')}</p><a class="d-link" href="#profile" data-go="account:profile">${t('dProfile')}</a></div>`;
      case 'manage': return `<h1 class="st-title" tabindex="-1">${t('dManageH')}</h1><div class="prof-banner">${GW.avatar(me(), 40)}<span class="who"><strong>${esc(me().name)}</strong><span>@${esc(AC.username)}</span></span></div>
        <div class="set-sec"><h2>${t('dEmail')}</h2><p dir="ltr" style="text-align:start">team@gtmworks.app</p></div>
        <div class="set-sec"><h2>${t('dPassword')}</h2><button type="button" class="btn" data-x="pass">${t('dChangePass')}</button></div>
        <div class="set-sec"><h2>${t('dDeleteAcc')}</h2><p class="d-muted" style="margin-bottom:12px">${t('dDeleteAccP')}</p><button type="button" class="btn btn-danger" data-x="delacc">${t('dDeleteAcc')}</button></div>`;
      default: return accProfile();
    }
  }
  function accProfile() {
    const m = me();
    return `<h1 class="sr-only">${t('dProfile')}</h1><div class="prof-banner">${GW.avatar(m, 40)}<span class="who"><strong>${esc(m.name)}</strong><span>@${esc(AC.username)}</span></span></div>
      <p class="st-lede">${t('dProfileBannerP')}</p>
      <h2 class="prof-h">${t('dManageInfo')}</h2><p>${t('dAvatarNote')}</p>
      <h2 class="prof-h">${t('dAbout')}</h2>
      <div class="prof-form">
        <div class="field"><label for="pf-u">${t('dUsername')} <span style="color:var(--ds-text-danger)" aria-hidden="true">*</span></label><input id="pf-u" class="input${AC.uErr ? ' is-invalid' : ''}" dir="ltr" value="${esc(AC.username)}" aria-required="true" ${AC.uErr ? 'aria-describedby="pf-err"' : ''}>${AC.uErr ? `<span class="field-error" id="pf-err">${icon('warn', 12)}${t(AC.uErr)}</span>` : ''}</div>
        <div class="field"><label for="pf-b">${t('dBio')}</label><textarea id="pf-b" class="textarea" dir="auto" placeholder="${t('dBioPh')}">${esc(AC.bio)}</textarea></div>
        <div><button type="button" class="btn btn-primary" data-x="pf-save">${t('save')}</button></div></div>`;
  }
  function accActivity() {
    const L = GW.data.lists, find = id => GW.Board.findCard(id);
    const link = id => { const f = find(id); return f ? `<a href="${H.card}?card=${id}" dir="auto">${esc(f.card.name)}</a>` : ''; };
    const items = [
      { day: 'whenToday', key: 'dActAdded', card: 'c1-5', list: 'Brief & Copy', when: '9:12' },
      { day: 'whenToday', key: 'dActDone', card: 'c5-11', when: '8:40' },
      { day: 'whenYesterday', key: 'dActMoved', card: 'c3-0', from: 'In Production', list: 'Review', when: '17:05' },
      { day: 'whenYesterday', key: 'dActJoined', card: 'c1-0', when: '11:30' },
      { day: 'whenYesterday', key: 'dActAdded', card: 'c0-11', list: 'Ideas', when: '10:02' }
    ];
    void L;
    let last = '';
    return `<h1 class="st-title" tabindex="-1">${t('dActivityH')}</h1><div class="acc-list">${items.map(x => {
      const head = x.day !== last ? `<div class="acc-day">${t(x.day)}</div>` : ''; last = x.day;
      return head + `<div class="act">${GW.avatar(me(), 32)}<div class="body"><span class="who">${esc(me().name)}</span> ${t(x.key, { card: link(x.card), list: esc(x.list || ''), from: esc(x.from || '') })} ${t('dActOn', { x: `<a href="${H.board}">${esc(GW.data.board.name)}</a>` })}<span class="when d-muted">${t(x.day)} · <span dir="ltr">${x.when}</span></span></div></div>`;
    }).join('')}</div>`;
  }
  function myCards() {
    const out = [];
    GW.data.lists.forEach(l => l.cards.forEach(c => { if (c.members.includes('g')) out.push({ c, l }); }));
    const f = AC.cardsDue;
    return out.filter(({ c }) => {
      const s = GW.Board.dueState(c);
      if (f === 'over') return s === 'over'; if (f === 'week') return c.due && !c.due.done && new Date(c.due.at) - GW.NOW <= 7 * 864e5 && new Date(c.due.at) >= GW.NOW; if (f === 'none') return !c.due; return true;
    }).sort((a, b) => (a.c.due ? new Date(a.c.due.at) : Infinity) - (b.c.due ? new Date(b.c.due.at) : Infinity));
  }
  function accCards() {
    const rows = myCards();
    return `<h1 class="st-title" tabindex="-1">${t('dCardsH')}</h1><p class="st-lede">${t('dMyCardsP')}</p>
      <div class="wb-bar" style="margin-bottom:16px"><div class="fld"><label for="mc-due">${t('dDuePick')}</label><select id="mc-due" class="select">${[['all', 'dAllDue'], ['over', 'dOverdue'], ['week', 'dNextWeek'], ['none', 'dNoDates']].map(([v, k]) => `<option value="${v}" ${AC.cardsDue === v ? 'selected' : ''}>${t(k)}</option>`).join('')}</select></div></div>
      <h2 class="prof-h" style="margin-top:0;display:flex;align-items:center;gap:8px"><span style="width:24px;height:20px;border-radius:3px;background:var(--board-user-bg, var(--board-bg))"></span>${esc(GW.data.board.name)}</h2>
      ${rows.length ? `<table class="wt"><thead><tr><th scope="col">${t('dCardCol')}</th><th scope="col">${t('dListCol')}</th><th scope="col">${t('dLabelsCol')}</th><th scope="col">${t('dDueCol')}</th></tr></thead><tbody>
        ${rows.map(({ c, l }) => `<tr><td><a href="${H.card}?card=${c.id}" dir="auto">${esc(c.name)}</a></td><td>${esc(l.name)}</td><td><span class="lbs">${c.labels.map(GW.labelById).filter(Boolean).map(x => GW.labelHTML(x)).join('')}</span></td><td>${c.due ? D.duePill(c) : ''}</td></tr>`).join('')}</tbody></table>`
        : `<div class="d-empty" style="justify-content:flex-start;padding-inline:0">${D.emptyArt()}<div><strong>${t('dNoMyCards')}</strong></div></div>`}`;
  }
  function accSettings() {
    const sw = (k, on, label, sub) => `<div class="set-row"><span class="od-field"><span>${label}</span>${sub ? `<span class="helper">${sub}</span>` : ''}</span><input type="checkbox" class="toggle toggle-lg" data-tg="${k}" ${on ? 'checked' : ''} aria-label="${esc(label)}"></div>`;
    return `<h1 class="st-title" tabindex="-1">${t('settings')}</h1>
      <section class="set-sec"><h2>${t('dNotifH')}</h2>
        <div class="set-row"><span class="od-field"><label for="st-freq">${t('dEmailFreq')}</label></span><select id="st-freq" class="select">${[['never', 'dNever'], ['periodically', 'dPeriodically'], ['instantly', 'dInstantly']].map(([v, k]) => `<option value="${v}" ${AC.freq === v ? 'selected' : ''}>${t(k)}</option>`).join('')}</select></div>
        <div class="set-row"><span class="od-field"><span>${t('dDesktopNotif')}</span><span class="helper">${t('dDesktopNotifP')}</span></span><button type="button" class="btn" data-x="desktop" ${AC.desktop ? 'disabled' : ''}>${AC.desktop ? icon('check') : ''}${t('dDesktopNotif')}</button></div>
        <p class="field-label" style="margin:12px 0 4px">${t('dEmailAbout')}</p>
        <div class="set-checks" ${AC.freq === 'never' ? 'aria-disabled="true" style="opacity:.6"' : ''}>${Object.keys(AC.events).map(k => `<label class="check"><input type="checkbox" data-ev="${k}" ${AC.events[k] ? 'checked' : ''} ${AC.freq === 'never' ? 'disabled' : ''}><span>${t(k)}</span></label>`).join('')}</div></section>
      <section class="set-sec"><h2>${t('theme')}</h2><div class="set-row"><span class="od-field"><label for="st-theme">${t('dThemeP')}</label></span><select id="st-theme" class="select">${[['light', 'themeLight'], ['dark', 'themeDark'], ['system', 'themeSystem']].map(([v, k]) => `<option value="${v}" ${GW.prefs.theme === v ? 'selected' : ''}>${t(k)}</option>`).join('')}</select></div></section>
      <section class="set-sec"><h2>${t('dLangH')}</h2><div class="set-row"><span class="od-field"><label for="st-lang">${t('dLangP')}</label></span><select id="st-lang" class="select"><option value="en" ${GW.prefs.lang === 'en' ? 'selected' : ''}>English</option><option value="ar" ${GW.prefs.lang === 'ar' ? 'selected' : ''}>العربية (مصر)</option></select></div></section>
      <section class="set-sec"><h2>${t('dAccessH')}</h2>${sw('colorblind', GW.data.board.colorblind, t('dColorblind'), t('dColorblindP'))}${sw('motion', matchMedia('(prefers-reduced-motion: reduce)').matches, t('dReduceMotion'), t('dReduceMotionP'))}
        <div class="set-row"><span class="od-field"><span>${t('scTitle')}</span><span class="helper">${t('dHelpShortP')}</span></span><button type="button" class="btn" data-x="shortcuts">${icon('keyboard')}${t('scTitle')}</button></div></section>
      <section class="set-sec"><h2>${t('dSuggestH')}</h2>${sw('suggestions', AC.suggestions, t('dSuggestP'))}</section>
      <section class="set-sec"><h2>${t('dMarketingH')}</h2>${sw('marketing', AC.marketing, t('dMarketingP'))}</section>
      <section class="set-sec"><h2>${t('dCookiesH')}</h2><div class="set-row"><span class="od-field"><span>${t('dCookiesP')}</span></span><button type="button" class="btn" data-x="cookies">${t('dCookiesBtn')}</button></div></section>`;
  }
  const OPS = [['@gtmworks', 'opMember'], ['#reel', 'opLabel'], ['board:pipeline', 'opBoard'], ['list:review', 'opList'], ['due:day', 'opDueDay'], ['due:week', 'opDueWeek'], ['due:overdue', 'opOverdue'], ['has:attachments', 'opAttach'], ['description:', 'opDesc'], ['is:archived', 'opArchived'], ['is:starred', 'opStarred'], ['created:week', 'opCreated']];
  function searchCards(q) {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean); const out = [];
    GW.data.lists.forEach(l => l.cards.forEach(c => {
      const ok = words.every(w => {
        if (w.startsWith('#')) return c.labels.some(id => { const lb = GW.labelById(id); return lb && (lb.name || '').toLowerCase().startsWith(w.slice(1)); });
        if (w.startsWith('@')) return c.members.some(id => GW.member(id).user.startsWith(w.slice(1)));
        if (w.startsWith('list:')) return l.name.toLowerCase().includes(w.slice(5));
        if (w.startsWith('board:')) return GW.data.board.name.toLowerCase().includes(w.slice(6));
        if (w === 'due:overdue') return GW.Board.dueState(c) === 'over';
        if (w === 'due:day') return c.due && !c.due.done && new Date(c.due.at) - GW.NOW <= 864e5 && new Date(c.due.at) >= GW.NOW;
        if (w === 'due:week') return c.due && !c.due.done && new Date(c.due.at) - GW.NOW <= 7 * 864e5 && new Date(c.due.at) >= GW.NOW;
        if (w === 'has:attachments') return !!c.attach;
        if (w === 'is:starred') return GW.data.board.starred;
        if (w === 'is:archived') return false;
        if (w.startsWith('description:') || w.startsWith('created:')) return true;
        return c.name.toLowerCase().includes(w);
      });
      if (ok) out.push({ c, l });
    }));
    if (AC.archived && /is:archived|ريل|old|قديم/.test(q)) GW.data.archivedCards.forEach(a => { if (a.card.name.toLowerCase().includes(words.filter(w => !w.includes(':'))[0] || '')) out.push({ c: a.card, l: { name: t('archivedItems') } }); });
    return AC.starredOnly && !GW.data.board.starred ? [] : out;
  }
  function accSearch() {
    const q = AC.q, res = q.trim() ? searchCards(q) : [];
    const plain = q.trim().split(/\s+/).filter(w => !/[:@#]/.test(w)).join(' ');
    const hl = s => { if (!plain) return esc(s); const i = s.toLowerCase().indexOf(plain.toLowerCase()); if (i < 0) return esc(s); return esc(s.slice(0, i)) + '<mark>' + esc(s.slice(i, i + plain.length)) + '</mark>' + esc(s.slice(i + plain.length)); };
    return `<h1 class="st-title" tabindex="-1">${t('dSearchH')}</h1>
      <div class="srch"><div><div class="srch-in">${icon('search')}<input id="sr-q" class="input" type="search" placeholder="${t('dSearchPh')}" aria-label="${t('dSearchPh')}" value="${esc(q)}" data-autofocus></div>
        <div class="srch-res" aria-live="polite">${!q.trim() ? `<p class="d-muted">${t('dTypeToSearch')}</p>` : res.length ? `<p class="field-label" style="margin-bottom:8px">${t('cards')} · ${t('dResultsN', { n: res.length })}</p>${res.slice(0, 40).map(({ c, l }) => `<a href="${H.card}?card=${c.id}">${icon('card')}<span class="od-field"><span dir="auto">${hl(c.name)}</span><span class="d-small d-muted">${esc(GW.data.board.name)}: ${esc(l.name)}</span></span></a>`).join('')}` : `<div class="d-empty" style="justify-content:flex-start;padding-inline:0">${D.emptyArt()}<div><strong>${t('dNoSearch')}</strong></div></div>`}</div></div>
      <aside class="srch-side"><h3>${t('dRefine')}</h3>
        <label class="check"><input type="checkbox" data-sr="archived" ${AC.archived ? 'checked' : ''}><span>${t('dInclArchived')}</span></label>
        <label class="check"><input type="checkbox" data-sr="starredOnly" ${AC.starredOnly ? 'checked' : ''}><span>${t('dStarredOnly')}</span></label>
        <label class="check"><input type="checkbox" data-sr="desc" ${AC.desc ? 'checked' : ''}><span>${t('dInclDesc')}</span></label>
        <h3>${t('dLastUpdated')}</h3>${[['any', 'dAnyTime'], ['24h', 'd24h'], ['week', 'dLastWeek'], ['month', 'dLastMonth'], ['year', 'dLastYear']].map(([v, k]) => `<label class="check"><input type="radio" name="sr-when" value="${v}" ${AC.when === v ? 'checked' : ''}><span>${t(k)}</span></label>`).join('')}
        <h3>${t('dOperators')}</h3><div class="ops">${OPS.map(([op, k]) => `<button type="button" data-op="${op}"><code dir="ltr">${op}</code><span>${t(k)}</span></button>`).join('')}</div></aside></div>`;
  }
  function bindAcc(app) {
    const on = (k, fn) => app.querySelectorAll(`[data-x="${k}"]`).forEach(x => x.onclick = () => fn(x));
    on('shortcuts', b => GW.openShortcuts(b));
    on('portal', () => GW.flag(t('dDevPortal')));
    on('contact', b => GW.dialog.open(`<div class="dialog-h"><h2>${t('dHelpContact')}</h2><button class="ibtn" type="button" data-x="close" aria-label="${t('close')}">${icon('close')}</button></div><div class="field"><label for="hc-m">${t('dHelpMsg')}</label><textarea id="hc-m" class="textarea" data-autofocus dir="auto"></textarea></div><div class="od-row" style="justify-content:flex-end"><button type="button" class="btn btn-primary" data-x="send" disabled>${t('send')}</button></div>`,
      d => { d.querySelector('[data-x="close"]').onclick = () => GW.dialog.close(); const ta = d.querySelector('textarea'), s = d.querySelector('[data-x="send"]'); ta.oninput = () => { s.disabled = !ta.value.trim(); }; s.onclick = () => { GW.dialog.close(); GW.flag(t('dHelpSent')); }; }, t('dHelpContact'), b));
    on('pass', () => GW.flag(t('dPassFlag')));
    on('delacc', () => GW.flag(t('dDeleteAccFlag')));
    on('desktop', () => { AC.desktop = true; D.renderSettings(); GW.flag(t('dDesktopOn')); });
    on('cookies', () => GW.flag(t('dCookiesFlag')));
    const am = app.querySelector('[data-x="aimine"]'); if (am) am.onchange = () => { AC.aiMine = am.checked; GW.flag(t('dSaved')); };
    on('pf-save', () => {
      const u = app.querySelector('#pf-u').value.trim(); AC.bio = app.querySelector('#pf-b').value;
      AC.uErr = !u ? 'dUserReq' : !/^[a-z0-9_]+$/.test(u) ? 'dUserBad' : '';
      if (!AC.uErr) { AC.username = u; GW.flag(t('dSaved')); }
      D.renderSettings(); (AC.uErr ? document.getElementById('pf-u') : document.querySelector('[data-x="pf-save"]')).focus();
    });
    const pu = app.querySelector('#pf-u'); if (pu) pu.onblur = () => { const u = pu.value.trim(); const e = !u ? 'dUserReq' : !/^[a-z0-9_]+$/.test(u) ? 'dUserBad' : ''; if (e !== AC.uErr) { AC.uErr = e; AC.username = u || AC.username; AC.bio = app.querySelector('#pf-b').value; D.renderSettings(); } };
    const mc = app.querySelector('#mc-due'); if (mc) mc.onchange = () => { AC.cardsDue = mc.value; D.renderSettings(); document.getElementById('mc-due').focus(); };
    const fq = app.querySelector('#st-freq'); if (fq) fq.onchange = () => { AC.freq = fq.value; D.renderSettings(); document.getElementById('st-freq').focus(); GW.flag(t('dSaved')); };
    app.querySelectorAll('[data-ev]').forEach(x => x.onchange = () => { AC.events[x.dataset.ev] = x.checked; });
    const th = app.querySelector('#st-theme'); if (th) th.onchange = () => { GW.setPref('theme', th.value); };
    const lg = app.querySelector('#st-lang'); if (lg) lg.onchange = () => { GW.setPref('lang', lg.value); const n = document.getElementById('st-lang'); n && n.focus(); };
    app.querySelectorAll('[data-tg]').forEach(x => x.onchange = () => {
      const k = x.dataset.tg;
      if (k === 'colorblind') { GW.data.board.colorblind = x.checked; document.documentElement.classList.toggle('cb-mode', x.checked); }
      else if (k === 'motion') { x.checked = matchMedia('(prefers-reduced-motion: reduce)').matches; return; }
      else AC[k] = x.checked;
      GW.flag(t('dSaved'));
    });
    const sq = app.querySelector('#sr-q');
    if (sq) {
      sq.oninput = () => { AC.q = sq.value; D.renderSettings(); const n = document.getElementById('sr-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
      app.querySelectorAll('[data-sr]').forEach(x => x.onchange = () => { AC[x.dataset.sr] = x.checked; D.renderSettings(); document.querySelector(`[data-sr="${x.dataset.sr}"]`).focus(); });
      app.querySelectorAll('[name="sr-when"]').forEach(x => x.onchange = () => { AC.when = x.value; D.renderSettings(); document.querySelector(`[name="sr-when"][value="${x.value}"]`).focus(); });
      app.querySelectorAll('[data-op]').forEach(x => x.onclick = () => { AC.q = (AC.q.trim() + ' ' + x.dataset.op).trim() + (x.dataset.op.endsWith(':') ? '' : ' '); D.renderSettings(); const n = document.getElementById('sr-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); });
    }
  }
  D.openSwitchAccounts = function (ret) {
    const m = me();
    GW.dialog.open(`<div class="dialog-h"><h2>${t('dSwitchH')}</h2><button class="ibtn" type="button" data-x="close" aria-label="${t('close')}">${icon('close')}</button></div>
      <p class="field-label" style="margin-bottom:8px">${t('dSignedIn')}</p>
      <div class="member-row" style="padding:0 0 16px">${GW.avatar(m, 32)}<span class="who"><span>${esc(m.name)}</span><span class="sub" dir="ltr" style="text-align:start">team@gtmworks.app</span></span><span style="color:var(--ds-icon-success);display:inline-flex">${icon('check')}</span></div>
      <div class="od-stack"><button type="button" class="btn" data-x="add">${icon('userPlus')}${t('dAddAccount')}</button><button type="button" class="btn btn-subtle" data-x="out">${icon('logout')}${t('dLogoutAll')}</button></div>`, d => {
      d.querySelector('[data-x="close"]').onclick = () => GW.dialog.close();
      d.querySelector('[data-x="add"]').onclick = () => { GW.dialog.close(); GW.flag(t('dAddAccountFlag')); };
      d.querySelector('[data-x="out"]').onclick = () => { GW.dialog.close(); GW.flag(t('loggedOut')); };
    }, t('dSwitchH'), ret);
  };
})();
