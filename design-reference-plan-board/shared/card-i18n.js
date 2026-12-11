/* gtmworks Plan board · Part B strings (the open card). English = Trello's wording; Arabic = Egyptian, as the team says it.
   ADDS keys to GWStrings.S; never overwrites a key an earlier part wrote. */
(function () {
  const S = window.GWStrings.S;
  const add = o => { for (const k in o) if (!(k in S)) S[k] = o[k]; };
  add({
    /* card back: header + tools */
    cbMoveChip: ['{x}: move this card to another list', '{x}: انقل الكارت للستة تانية'],
    coverBtn: ['Cover', 'الكفر'], actionsBtn: ['Actions', 'الأوامر'], closeDialog: ['Close dialog', 'اقفل'],
    watchingTool: ['You are watching this card. Click to stop watching.', 'إنت متابع الكارت ده. دوس عشان توقف المتابعة.'],
    inListX: ['in list {x}', 'في لستة {x}'],

    /* action row + data items */
    checklistBtn: ['Checklist', 'الـ checklist'], membersBtn: ['Members', 'الأعضاء'], attachmentBtn: ['Attachment', 'مرفق'],
    addMembersA: ['Add members', 'ضيف أعضاء'], addLabelsA: ['Add labels', 'ضيف ليبلز'],
    dueSoonLoz: ['Due soon', 'قرّب'], overdueLoz: ['Overdue', 'فات ميعاده'], completeLoz: ['Complete', 'خلص'],
    markDueComplete: ['Mark due date complete', 'علّم الميعاد إنه خلص'],

    /* description */
    descEmpty: ['Add a more detailed description…', 'ضيف وصف بتفاصيل أكتر…'], showMore: ['Show more', 'اعرض أكتر'], showLess: ['Show less', 'اعرض أقل'],
    formattingHelp: ['Formatting help', 'مساعدة التنسيق'], discard: ['Discard changes', 'تجاهل التعديلات'],
    textStyles: ['Text styles', 'شكل النص'], normalText: ['Normal text', 'نص عادي'], heading1: ['Heading 1', 'عنوان 1'], heading2: ['Heading 2', 'عنوان 2'], heading3: ['Heading 3', 'عنوان 3'],
    boldF: ['Bold', 'عريض'], italicF: ['Italic', 'مايل'], moreFmt: ['More formatting', 'تنسيق أكتر'], strikeF: ['Strikethrough', 'عليه خط'], codeF: ['Code', 'كود'],
    clearFmt: ['Clear formatting', 'شيل التنسيق'], bulletList: ['Bullet list', 'لستة نقط'], numberList: ['Numbered list', 'لستة مترقّمة'], linkF: ['Link', 'لينك'],
    imageF: ['Image', 'صورة'], insertF: ['Insert elements', 'ضيف عناصر'], mentionF: ['Mention', 'منشن'], emojiF: ['Emoji', 'إيموجي'], quoteF: ['Quote', 'اقتباس'],
    dividerF: ['Divider', 'خط فاصل'], codeBlockF: ['Code snippet', 'كود'], linkUrlQ: ['Paste or type a link', 'حط اللينك'], fmtHelpBody: ['Use **bold**, _italic_, - lists and @ to mention someone.', 'استخدم **عريض** و_مايل_ و- للستات و@ عشان تعمل منشن.'],

    /* custom fields on the card */
    cfSelect: ['Select…', 'اختار…'], cfAddDate: ['Add date…', 'ضيف تاريخ…'], cfAddText: ['Add text…', 'اكتب…'], cfAddNumber: ['Add number…', 'اكتب رقم…'],

    /* attachments */
    links: ['Links', 'اللينكات'], files: ['Files', 'الملفات'], addedOn: ['Added {x}', 'اتضاف {x}'], coverTag: ['Cover', 'الكفر'],
    openAtt: ['Open attachment (opens new tab)', 'افتح المرفق (في تابة جديدة)'], attActions: ['Attachment actions', 'أوامر المرفق'],
    makeCover: ['Make cover', 'خلّيه كفر'], editAtt: ['Edit', 'عدّل'], commentAtt: ['Comment', 'علّق'], removeLink: ['Remove', 'شيل'],
    deleteAttQ: ['Delete attachment?', 'تمسح المرفق؟'], deleteAttSub: ['Deleting an attachment is permanent. There is no undo.', 'مسح المرفق نهائي. مفيش تراجع.'],
    removeLinkQ: ['Remove link?', 'تشيل اللينك؟'], removeLinkSub: ['Remove this link from the card. There is no undo.', 'اللينك هيتشال من الكارت. مفيش تراجع.'],
    editAttH: ['Edit attachment', 'عدّل المرفق'], editLinkH: ['Edit link', 'عدّل اللينك'], fileNameL: ['File name', 'اسم الملف'], linkL: ['Link', 'اللينك'], linkNameL: ['Link name', 'اسم اللينك'],
    openInTab: ['Open in new tab', 'افتح في تابة جديدة'],

    /* checklist */
    hideChecked: ['Hide checked items', 'اخفي اللي اتعمل'], showChecked: ['Show checked items ({n})', 'اعرض اللي اتعمل ({n})'], addItem: ['Add an item', 'ضيف بند'],
    assign: ['Assign', 'عيّن'], itemActions: ['Item actions', 'أوامر البند'], convertToCard: ['Convert to card', 'حوّله لكارت'],
    deleteChecklistQ: ['Delete {x}?', 'تمسح {x}؟'], deleteChecklistSub: ['Deleting a checklist is permanent and there is no way to get it back.', 'مسح الـ checklist نهائي ومفيش طريقة ترجّعه.'],
    deleteChecklistB: ['Delete checklist', 'امسح الـ checklist'], allChecked: ['Everything in this checklist is complete!', 'كل بنود الـ checklist خلصت!'],
    markItemX: ['Mark “{x}” complete', 'علّم «{x}» إنه خلص'], unmarkItemX: ['Mark “{x}” incomplete', 'رجّع «{x}» لسه ما خلصش'], removeAssignee: ['Remove member', 'شيل العضو'],
    itemConverted: ['“{x}” is now a card in {y}', '«{x}» بقى كارت في {y}'], editTitleOfChecklist: ['Edit checklist title', 'عدّل اسم الـ checklist'],

    /* comments and activity */
    commentsActivity: ['Comments and activity', 'التعليقات والنشاط'], showDetails: ['Show details', 'اعرض التفاصيل'], hideDetails: ['Hide details', 'اخفي التفاصيل'],
    writeComment: ['Write a comment…', 'اكتب تعليق…'], addReaction: ['Add reaction', 'ضيف رياكشن'], edited: ['(edited)', '(متعدّل)'], reply: ['Reply', 'رد'],
    deleteCommentQ: ['Delete comment?', 'تمسح التعليق؟'], deleteCommentSub: ['Deleting a comment is forever. There is no undo.', 'مسح التعليق نهائي. مفيش تراجع.'],
    deleteCommentB: ['Delete comment', 'امسح التعليق'], justNow: ['just now', 'دلوقتي'], commentLinkCopied: ['Link to this comment copied', 'لينك التعليق اتنسخ'],
    mentionCard: ['Mention all card members', 'منشن لكل أعضاء الكارت'], mentionBoard: ['Mention all board members', 'منشن لكل أعضاء البورد'],
    reactionsH: ['Reactions', 'الرياكشنز'], quickReactions: ['Quick reactions', 'رياكشنز سريعة'], allEmoji: ['Emoji', 'إيموجي'],
    actAdded: ['added this card to {x}', 'ضاف الكارت ده على {x}'], actJoined: ['joined this card', 'دخل على الكارت ده'], actLeft: ['left this card', 'خرج من الكارت ده'],
    actAttached: ['attached {x} to this card', 'رفع {x} على الكارت ده'], actDue: ['set this card to be due {x}', 'حدد ميعاد الكارت {x}'],
    actDueRemoved: ['removed the due date from this card', 'شال ميعاد الكارت'], actCompleted: ['marked this card as complete', 'علّم الكارت إنه خلص'],
    actIncomplete: ['marked this card as incomplete', 'شال علامة الإنجاز من الكارت'], actItemDone: ['completed {x} on this card', 'خلّص «{x}» في الكارت ده'],
    actItemUndone: ['marked {x} incomplete on this card', 'رجّع «{x}» لسه ما خلصش في الكارت ده'], actChecklistAdded: ['added {x} to this card', 'ضاف {x} على الكارت ده'],
    actChecklistDel: ['removed {x} from this card', 'شال {x} من الكارت ده'], actMoved: ['moved this card from {a} to {b}', 'نقل الكارت ده من {a} لـ {b}'],
    actCF: ['updated the value for the {x} custom field on this card', 'غيّر قيمة حقل «{x}» في الكارت ده'], actArchived: ['archived this card', 'ودّى الكارت ده الأرشيف'],
    actSent: ['sent this card to the board', 'رجّع الكارت ده للبورد'], actAddedMember: ['added {x} to this card', 'ضاف {x} على الكارت ده'],
    actRemovedMember: ['removed {x} from this card', 'شال {x} من الكارت ده'], actTemplate: ['made this card a template', 'خلّى الكارت ده تمبليت'],

    /* bottom card bar */
    cbPowerUps: ['Power-ups', 'Power-Ups'], cbAutomations: ['Automations', 'الأتمتة'], addPowerUps: ['Add Power-Ups', 'ضيف Power-Ups'], automationH: ['Automation', 'الأتمتة'],
    addButton: ['Add button', 'ضيف زرار'], automationInfo: ['Card buttons run a set of actions on this card in one click.', 'زراير الكارت بتنفّذ مجموعة أوامر على الكارت بضغطة واحدة.'],
    newCardButton: ['Create a card button', 'اعمل زرار للكارت'], buttonTitle: ['Button title', 'اسم الزرار'], buttonAction: ['Action', 'الأمر'], moveToX: ['Move card to {x}', 'انقل الكارت لـ {x}'],
    markCompleteAct: ['Mark card as complete', 'علّم الكارت إنه خلص'], joinCardAct: ['Join the card', 'ضيفني على الكارت'], addLabelAct: ['Add the {x} label', 'ضيف ليبل {x}'],
    saveButton: ['Save', 'احفظ'], buttonRan: ['{x}: done', '{x}: اتنفّذ'], aboutAutomation: ['About automation', 'عن الأتمتة'], buttonTitleReq: ['Give the button a title', 'اكتب اسم للزرار'],

    /* add-to-card menu */
    addToCard: ['Add to card', 'ضيف على الكارت'], labelsSub: ['Organize, categorize, and prioritize', 'نظّم وصنّف ورتّب الأولويات'],
    datesSub: ['Start dates, due dates, and reminders', 'ميعاد البداية والتسليم والتذكير'], checklistSub: ['Add subtasks', 'ضيف مهام صغيرة'],
    membersSub: ['Assign members', 'عيّن أعضاء'], attachmentSub: ['Add links, pages, work items, and more', 'ضيف لينكات وصفحات وحاجات تانية'],
    customFieldsSub: ['Create your own fields', 'اعمل حقول على مزاجك'],

    /* checklist add */
    addChecklistH: ['Add checklist', 'ضيف checklist'], copyItemsFrom: ['Copy items from…', 'انسخ البنود من…'], noneParen: ['(none)', '(ولا حاجة)'],
    generateChecklist: ['Generate checklist', 'طلّع checklist'], checklistDefault: ['Checklist', 'Checklist'],
    genItems: ['Write the brief|Write the copy|Design the visuals|Send for review|Schedule the post', 'اكتب البريف|اكتب الكوبي|صمّم الشغل|ابعته للمراجعة|حدد ميعاد النشر'],

    /* attach popover */
    attachH: ['Attach', 'أرفق'], attachFile: ['Attach a file from your computer', 'أرفق ملف من جهازك'], dragDrop: ['You can also drag and drop files to upload them.', 'تقدر كمان تسحب الملفات وتسيبها هنا عشان تترفع.'],
    chooseFile: ['Choose a file', 'اختار ملف'], searchLink: ['Search or paste a link', 'دوّر أو حط لينك'], findLinkPh: ['Find recent links or paste a new link', 'دوّر في اللينكات أو حط لينك جديد'],
    displayText: ['Display text (optional)', 'النص اللي هيظهر (اختياري)'], textToDisplay: ['Text to display', 'النص اللي هيظهر'], linkHelper: ['Give this link a title or description', 'اكتب عنوان أو وصف للينك'],
    recentlyViewed: ['Recently viewed', 'فتحتها قريب'], viewedX: ['Viewed {x}', 'اتفتحت {x}'], noMatchLink: ['We couldn’t find anything matching your search.', 'مالقيناش حاجة بالكلام ده.'],
    tryAgain: ['Try again with a different term.', 'جرّب كلمة تانية.'], insert: ['Insert', 'حط'], uploadedX: ['{x} uploaded', '{x} اترفع'], hours18: ['18 hours ago', 'من 18 ساعة'], yesterdayW: ['yesterday', 'امبارح'],
    linkRequired: ['Enter a link to insert', 'حط لينك الأول'],

    /* cover popover */
    createCoverImage: ['Create a cover image', 'اعمل صورة كفر'], photosH: ['Photos', 'الصور'], searchPhotos: ['Search for photos', 'دوّر على صور'], searchPhotosPh: ['Search photos', 'دوّر في الصور'],
    sizeNormal: ['Title under the cover', 'العنوان تحت الكفر'], sizeFull: ['Title on the cover', 'العنوان على الكفر'], noPhotos: ['No photos match “{x}”', 'مفيش صور فيها «{x}»'],

    /* members on the card */
    removeFromCard: ['Remove from card', 'شيله من الكارت'],

    /* actions menu */
    join: ['Join', 'انضم'], leave: ['Leave', 'اخرج'], convertTpl: ['Convert to card', 'رجّعه كارت عادي'],
    templateBanner: ['This is a template card.', 'الكارت ده تمبليت.'], createFromTpl: ['Create card from template', 'اعمل كارت من التمبليت'],
    shareMore: ['Share and more…', 'شارك وأكتر…'], printDots: ['Print…', 'اطبع…'], exportJsonS: ['Export JSON', 'صدّر JSON'], linkToCard: ['Link to this card', 'لينك الكارت'],
    showQrCode: ['Show QR Code', 'اعرض كود الـ QR'], hideQrCode: ['Hide QR Code', 'اخفي كود الـ QR'], embedCard: ['Embed this card', 'حط الكارت في صفحة'],
    emailCard: ['Email for this card', 'إيميل الكارت'], emailCardNote: ['Emails sent to this address will appear as a comment by you on the card', 'الإيميلات اللي تتبعت للعنوان ده هتظهر تعليق منك على الكارت'],
    cardNumber: ['Card #{n}', 'كارت رقم {n}'], addedWhen: ['Added {x}', 'اتضاف {x}'], qrCardNote: ['Scan to open this card on your phone.', 'امسحه عشان تفتح الكارت من موبايلك.'],
    archivedBanner: ['This card is archived.', 'الكارت ده في الأرشيف.'], sendToBoard: ['Send to board', 'رجّعه للبورد'], cardDeleted: ['Card deleted', 'الكارت اتمسح'],
    cardSentBack: ['Card sent back to the board', 'الكارت رجع للبورد'], cardMovedInbox: ['Card moved to your Inbox', 'الكارت اتنقل للوارد بتاعك'], moveToInbox: ['Move to Inbox', 'انقله للوارد'],
    watchOn: ['You are now watching this card', 'إنت دلوقتي متابع الكارت'], watchOff: ['You stopped watching this card', 'وقفت متابعة الكارت'],
    tplOn: ['This card is now a template', 'الكارت بقى تمبليت'], tplOff: ['This card is a regular card again', 'الكارت رجع كارت عادي'],
    openCopy: ['Open', 'افتحه'], cardCreatedX: ['Card created in {x}', 'الكارت اتعمل في {x}'],

    /* dates popover */
    prevYear: ['Previous year', 'السنة اللي فاتت'], prevMonth: ['Previous month', 'الشهر اللي فات'], nextMonth: ['Next month', 'الشهر الجاي'], nextYear: ['Next year', 'السنة الجاية'],
    min10: ['10 Minutes before', 'قبلها بـ 10 دقايق'], min15: ['15 Minutes before', 'قبلها بربع ساعة'], hour2: ['2 Hours before', 'قبلها بساعتين'],
    dateFmtHint: ['M/D/YYYY', 'يوم/شهر/سنة'], badDate: ['Enter a valid date', 'اكتب تاريخ صح'],

    /* page notes */
    viewerTitle: ['Attachment preview', 'معاينة المرفق'],
    archiveA: ['Archive', 'أرشف']
  });
  /* weekday names as Trello's calendar prints them (Sun … Sat) */
  window.GWStrings.DOW_CAL = { en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], ar: ['حد', 'اتنين', 'تلات', 'أربع', 'خميس', 'جمعة', 'سبت'] };
})();
