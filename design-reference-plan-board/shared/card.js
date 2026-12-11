/* gtmworks Plan board · Part B · the open card (card back).
   Data for the card, the dialog over the dimmed board, the editors (title, description, comments with @mentions),
   checklists, attachments, custom fields, the activity feed and the bottom card bar.
   Popovers and action panels live in card-panels.js. Loaded after board.js; ADDS to GW, changes nothing Part A drew. */
(function () {
  const GW = window.GW, t = GW.t, esc = GW.esc, icon = GW.icon, P = GW.panels, Pop = GW.Pop, D = GW.data, Board = GW.Board, I = window.GWIcons;

  /* ───────── extra line icons (16 box, 1.5 stroke; own drawings) ───────── */
  const addIcons = o => { for (const k in o) if (!(k in I.paths)) I.paths[k] = o[k]; };
  addIcons({
    smilePlus: '<path d="M13.6 8.6A5.75 5.75 0 1 1 7.4 2.4"/><path d="M5.5 9.75c.6.9 1.5 1.35 2.5 1.35s1.9-.45 2.5-1.35"/><path d="M6 6.5v.1M10 6.5v.1"/><path d="M12.5 1.75v3.5M10.75 3.5h3.5"/>',
    smile: '<circle cx="8" cy="8" r="5.75"/><path d="M5.5 9.5c.6.9 1.5 1.35 2.5 1.35s1.9-.45 2.5-1.35"/><path d="M6 6.5v.1M10 6.5v.1"/>',
    bold: '<path d="M4.75 2.75h4a2.6 2.6 0 0 1 0 5.2h-4zM4.75 7.95h4.75a2.65 2.65 0 0 1 0 5.3H4.75z"/>',
    italic: '<path d="M7 2.75h5M4 13.25h5M9.5 2.75l-3 10.5"/>',
    listBullet: '<path d="M6.5 4h7M6.5 8h7M6.5 12h7"/><circle cx="3" cy="4" r=".6" fill="currentColor"/><circle cx="3" cy="8" r=".6" fill="currentColor"/><circle cx="3" cy="12" r=".6" fill="currentColor"/>',
    listNumber: '<path d="M6.5 4h7M6.5 8h7M6.5 12h7"/><path d="M2.5 2.75h1v2.5M2.25 7.25h1.5l-1.5 1.75h1.5M2.25 11h1.5v2h-1.5M2.5 12h1.25"/>',
    at: '<circle cx="8" cy="8" r="2.4"/><path d="M10.4 8v.9a1.7 1.7 0 0 0 3.35.35A5.75 5.75 0 1 0 11.4 12.6"/>',
    userMinus: '<circle cx="6.5" cy="5.5" r="2.5"/><path d="M2 13a4.5 4.5 0 0 1 8.5-2"/><path d="M10.5 11h4"/>',
    undo: '<path d="M5.5 3 2.75 5.75 5.5 8.5"/><path d="M2.75 5.75h6.5a3.75 3.75 0 0 1 0 7.5H6"/>',
    code: '<path d="m5.5 4.5-3.25 3.5 3.25 3.5M10.5 4.5l3.25 3.5-3.25 3.5"/>',
    quote: '<path d="M3 4.5v7"/><path d="M6 5.5h7M6 8h7M6 10.5h4.5"/>',
    minus: '<path d="M3 8h10"/>',
    chevsLeft: '<path d="M8.25 4.5 4.75 8l3.5 3.5M12 4.5 8.5 8l3.5 3.5"/>',
    chevsRight: '<path d="M7.75 4.5 11.25 8l-3.5 3.5M4 4.5 7.5 8 4 11.5"/>',
    searchQ: '<circle cx="7" cy="7" r="4.25"/><path d="M10.25 10.25 13.5 13.5"/><path d="M5.9 5.9a1.2 1.2 0 0 1 2.2.5c0 .8-1.1.9-1.1 1.6M7 9.3v.1"/>',
    fileDoc: '<path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3M6 8.5h4M6 11h4"/>',
    heading: '<path d="M3.5 3v10M10.5 3v10M3.5 8h7"/><path d="M12.5 9.5l1.25-1v4.5"/>',
    calendarPlus: '<rect x="2.5" y="3.5" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3M8 8.5v3M6.5 10h3"/>'
  });

  /* ───────── date helpers ───────── */
  const isAr = GW.isAr;
  const MON = () => (isAr() ? window.GWStrings.MONTHS.ar : window.GWStrings.MONTHS.en);
  function hm(d) { let h = d.getHours(); const m = String(d.getMinutes()).padStart(2, '0'); const pm = h >= 12; h = h % 12 || 12; return `${h}:${m} ${isAr() ? (pm ? 'م' : 'ص') : (pm ? 'PM' : 'AM')}`; }
  /* Trello card-back formats: "Dec 10, 7:00 PM", "Dec 8, 2026, 9:26 PM" */
  function fmtShort(d, time) { const m = MON()[d.getMonth()]; const s = isAr() ? `${d.getDate()} ${m}` : `${m} ${d.getDate()}`; return time ? s + (isAr() ? '، ' : ', ') + hm(d) : s; }
  function fmtFull(d) { const m = MON()[d.getMonth()]; return isAr() ? `${d.getDate()} ${m} ${d.getFullYear()}، ${hm(d)}` : `${m} ${d.getDate()}, ${d.getFullYear()}, ${hm(d)}`; }
  function fmtAt(d) { return isAr() ? `${fmtShort(d)} الساعة ${hm(d)}` : `${fmtShort(d)} at ${hm(d)}`; }
  const whenText = at => (at === 'now' ? t('justNow') : fmtFull(new Date(at)));

  /* ───────── poster art: a code-drawn stand-in for the team's creative (no photo downloaded or generated) ───────── */
  function poster(v) {
    v = v || 'base';
    const bg = { base: '#0B2A6B', side: '#0C3F8F', cal: '#06205A' }[v] || '#0B2A6B';
    const cal = v !== 'side';
    const chairX = v === 'side' ? 150 : 96;
    const chair = `<g transform="translate(${chairX} 0)">
      <rect x="40" y="150" width="104" height="150" rx="26" fill="#1A2130"/><rect x="50" y="160" width="84" height="128" rx="20" fill="#252E40"/>
      <path d="M62 178h60M62 200h60M62 222h60M62 244h60M62 266h60" stroke="#2F3A50" stroke-width="3" stroke-linecap="round"/>
      <rect x="20" y="236" width="18" height="60" rx="8" fill="#141A26"/><rect x="146" y="236" width="18" height="60" rx="8" fill="#141A26"/>
      <rect x="26" y="292" width="132" height="34" rx="14" fill="#1A2130"/><rect x="34" y="296" width="116" height="20" rx="10" fill="#252E40"/>
      <rect x="86" y="326" width="12" height="44" fill="#9AA3B5"/><rect x="82" y="320" width="20" height="10" rx="3" fill="#1A2130"/>
      <path d="M92 370 34 392M92 370 150 392M92 370 60 404M92 370 124 404M92 370 92 408" stroke="#1A2130" stroke-width="9" stroke-linecap="round"/>
      <circle cx="34" cy="396" r="8" fill="#0E131C"/><circle cx="150" cy="396" r="8" fill="#0E131C"/><circle cx="60" cy="408" r="8" fill="#0E131C"/><circle cx="124" cy="408" r="8" fill="#0E131C"/><circle cx="92" cy="412" r="8" fill="#0E131C"/>
    </g>`;
    const calendar = cal ? `<g transform="rotate(-6 318 246)"><rect x="262" y="196" width="112" height="104" rx="10" fill="#FFFFFF"/><rect x="262" y="196" width="112" height="28" rx="10" fill="#E5484D"/><rect x="262" y="212" width="112" height="12" fill="#E5484D"/>
      <text x="318" y="216" text-anchor="middle" font-family="IBM Plex Sans Arabic, sans-serif" font-size="15" font-weight="700" fill="#FFFFFF">ديسمبر</text>
      <text x="318" y="284" text-anchor="middle" font-family="InterVariable, sans-serif" font-size="56" font-weight="800" fill="${bg}">31</text></g>` : '';
    return `<svg viewBox="0 0 400 500" preserveAspectRatio="xMidYMid meet" style="direction:ltr" aria-hidden="true" focusable="false">
      <rect width="400" height="500" fill="${bg}"/><circle cx="200" cy="300" r="170" fill="#FFFFFF" opacity=".05"/><circle cx="200" cy="300" r="110" fill="#FFFFFF" opacity=".05"/>
      <text x="370" y="46" direction="rtl" text-anchor="start" font-family="IBM Plex Sans Arabic, sans-serif" font-size="13" font-weight="500" fill="#FFFFFF" opacity=".72">المحاسب الشامل · ورشة عملية</text>
      <text x="370" y="92" direction="rtl" text-anchor="start" font-family="IBM Plex Sans Arabic, sans-serif" font-size="32" font-weight="700" fill="#FFFFFF">الفرق بينك وبين</text>
      <text x="370" y="134" direction="rtl" text-anchor="start" font-family="IBM Plex Sans Arabic, sans-serif" font-size="32" font-weight="700" fill="#FFFFFF">رئيس الحسابات</text>
      ${chair}${calendar}
      <rect x="40" y="420" width="320" height="46" rx="8" fill="#FFFFFF"/>
      <text x="200" y="451" text-anchor="middle" direction="rtl" font-family="IBM Plex Sans Arabic, sans-serif" font-size="24" font-weight="700" fill="${bg}">بيبان آخر السنة.</text>
      <text x="200" y="488" text-anchor="middle" direction="rtl" font-family="IBM Plex Sans Arabic, sans-serif" font-size="11" fill="#FFFFFF" opacity=".75">احجز مكانك قبل 31 ديسمبر</text>
    </svg>`;
  }
  const svgURL = s => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s.replace(/<svg /, '<svg xmlns="http://www.w3.org/2000/svg" '));
  GW.poster = poster;

  /* ───────── the real card (10-card-back.png): «المحاسب الشامل: الفرق في آخر السنة» ───────── */
  const RICH = 'c1-4';
  const DESC_RICH = `<p><strong>النشر:</strong> الخميس 10 ديسمبر، 7 مساءً</p>
<p><strong>فين:</strong> الصفحة وإعلان · <strong>الشكل:</strong> صورة 1080×1350 للصفحة و1080×1080 للإعلان · <strong>الهدف:</strong> تسجيلات المحاسب الشامل</p>
<p><strong>المرحلة:</strong> الكوبي اتراجع، التصميم مستني موافقة عمر</p>
<h2>البريف</h2>
<p>الفكرة إن الفرق بين محاسب عادي ورئيس حسابات بيبان في آخر السنة: وقت القفل والميزانية والجرد. اللي فاهم الشغل بيقفل السنة في أيام، واللي مش فاهم بيقعد أسابيع يدوّر على الفرق.</p>
<ul><li>الجمهور: محاسبين عندهم من سنة لأربع سنين خبرة وعايزين يترقّوا.</li><li>الإحساس: هادي وواثق، من غير تخويف.</li><li>المطلوب: يحجز مكانه في المحاسب الشامل قبل 31 ديسمبر.</li></ul>
<h2>الهوك</h2>
<p>«الفرق بينك وبين رئيس الحسابات بيبان آخر السنة.»</p>
<h2>الكلام اللي على الصورة</h2>
<ol><li>العنوان: الفرق بينك وبين رئيس الحسابات</li><li>الشريط تحت: بيبان آخر السنة.</li><li>السطر الصغير: احجز مكانك قبل 31 ديسمبر</li></ol>
<h2>الكابشن</h2>
<p>آخر السنة مش وقت تتعلّم فيه، ده وقت بيبان فيه مين فاهم. في المحاسب الشامل بنشتغل على القفل والتسويات والقوايم من أول يوم، على ملفات شركات حقيقية. الأماكن محدودة، والحجز من اللينك.</p>`;

  function seedRich(c) {
    D.labels.push(
      { id: 'compacc', name: 'Comprehensive Accountant', color: 'green' },
      { id: 'adl', name: 'Ad', color: 'green-dark' },
      { id: 'contentl', name: 'Content', color: 'yellow-light' },
      { id: 'gtml', name: 'gtmworks', color: 'black' }
    );
    const st = D.labels.find(l => l.id === 'static'); if (st) st.color = 'purple-light'; /* measured colour of "Static" on the real card */
    c.labels = ['compacc', 'adl', 'contentl', 'static', 'gtml'];
    c.due = { at: '2026-12-10T19:00', done: false };
    c.x = {
      seeded: true, desc: DESC_RICH, start: null, recurring: 'never', reminder: 'day1', cf: { cfPlatform: 'Facebook', cfPublishDate: '2026-12-10T19:00' },
      cover: { att: 'f1' }, coverSize: 'normal',
      atts: [
        { id: 'l1', kind: 'link', name: 'مسودة صفحة الهبوط: المحاسب الشامل', url: 'https://gtmworks.app/l/rs-comprehensive', at: '2026-12-08T16:40', by: 'oa' },
        { id: 'f1', kind: 'file', name: 'image.png', art: 'base', thumb: '#0C224D', at: '2026-12-08T17:57', by: 'g' },
        { id: 'f2', kind: 'file', name: 'أوبشن ١: الكرسي على الجنب', art: 'side', thumb: '#0C4293', at: '2026-12-08T18:05', by: 'st' },
        { id: 'f3', kind: 'file', name: 'أوبشن ٢: الكرسي ونتيجة 31 ديسمبر (نسخة 3)', art: 'cal', thumb: '#041D51', at: '2026-12-08T18:29', by: 'st' }
      ],
      checklists: [
        { id: 'cl1', title: 'البريف + الكابشن', hide: false, items: [
          { id: 'i1', text: 'البريف', done: true },
          { id: 'i2', text: 'الكابشن للصفحة', done: false },
          { id: 'i3', text: 'الكابشن للإعلان', done: false, assign: 'oa' }
        ] },
        { id: 'cl2', title: 'موافقة التصميم', hide: false, items: [
          { id: 'i4', text: 'عمر يوافق على أوبشن ٢', done: false, assign: 'oa', due: '2026-12-10T12:00' }
        ] }
      ],
      feed: [
        { id: 'k4', type: 'comment', who: 'g', at: '2026-12-08T21:26', html: '<p>جاهز للمراجعة.</p>', reactions: { '👍': ['oa'] } },
        { id: 'k3', type: 'comment', who: 'st', at: '2026-12-08T18:33', html: `<p><span class="mention" data-user="omarabdelrahman">@omarabdelrahman</span> ردّ على سؤالك:</p>
<p>بعمل التكوين بالكود، مش بـ <span class="ltr">gpt image</span> للصورة كلها. الخطوات:</p>
<ol><li><strong>الكرسي بس</strong> هو اللي بيتولّد بالـ <span class="ltr">AI (gpt image</span> عن طريق <span class="ltr">Higgsfield)</span> كصورة منتج لوحدها، وبعدين بشيل الخلفية فيطلع <span class="ltr">PNG</span> شفاف.</li>
<li><strong>باقي التصميم بيتبني بـ <span class="ltr">HTML</span> و<span class="ltr">CSS</span></strong> في صفحة <span class="ltr">1080×1350</span>: الخلفية الزرقا، الإضاءة، النتيجة (التقويم و31)، العنوان، اللوجو، والشريط الأبيض.</li>
<li>الصفحة بتتصوّر <span class="ltr">screenshot</span> بالمقاس بالظبط، فالخط العربي بيطلع مظبوط ومن غير حروف بايظة.</li>
<li>لو عايز تغيّر كلمة في العنوان أو الشريط، بغيّرها في ثانية من غير ما أولّد الصورة تاني.</li></ol>
<p>كده الكرسي بس هو اللي ممكن يختلف من نسخة للتانية، والباقي ثابت على الهوية.</p>`, reactions: {} },
        { id: 'k2', type: 'comment', who: 'st', at: '2026-12-08T18:30', html: `<p><span class="mention" data-user="omarabdelrahman">@omarabdelrahman</span> أوبشن ٢ نسخة 3:</p>
<p>الكرسي اتعمل من جديد على الجنب شوية عشان النتيجة تبان، والنتيجة بقت 31 ديسمبر بالأحمر زي ما قلت.</p>`, media: 'cal', reactions: { '🔥': ['g'] } },
        { id: 'k1', type: 'comment', who: 'oa', at: '2026-12-08T16:52', html: `<p><span class="mention" data-user="st">@st</span> عايزين الكرسي يبان أكبر، والنتيجة تبقى 31 ديسمبر واضحة من بعيد.</p>`, reactions: {} },
        { id: 'a11', type: 'action', who: 'g', at: '2026-12-08T21:25', key: 'actChecklistAdded', vars: { x: 'موافقة التصميم' } },
        { id: 'a10', type: 'action', who: 'g', at: '2026-12-08T21:24', key: 'actItemDone', vars: { x: 'البريف' } },
        { id: 'a9', type: 'action', who: 'g', at: '2026-12-08T21:21', key: 'actCF', vars: { x: { k: 'cfPlatform' } } },
        { id: 'a8', type: 'action', who: 'g', at: '2026-12-08T21:20', key: 'actDue', vars: { x: { date: '2026-12-10T19:00' } } },
        { id: 'a7', type: 'action', who: 'st', at: '2026-12-08T18:29', key: 'actAttached', vars: { x: { att: 'f3' } }, reply: true },
        { id: 'a6', type: 'action', who: 'st', at: '2026-12-08T18:05', key: 'actAttached', vars: { x: { att: 'f2' } }, reply: true },
        { id: 'a5', type: 'action', who: 'g', at: '2026-12-08T17:57', key: 'actAttached', vars: { x: { att: 'f1' } }, reply: true },
        { id: 'a4', type: 'action', who: 'oa', at: '2026-12-08T16:40', key: 'actAttached', vars: { x: { att: 'l1' } }, reply: true },
        { id: 'a3', type: 'action', who: 'oa', at: '2026-12-07T15:41', key: 'actJoined', vars: {} },
        { id: 'a2', type: 'action', who: 'g', at: '2026-12-07T15:40', key: 'actMoved', vars: { a: 'Ideas', b: 'Brief & Copy' } },
        { id: 'a1', type: 'action', who: 'g', at: '2026-12-07T13:12', key: 'actAdded', vars: { x: 'Ideas' } }
      ],
      buttons: [], cardNo: 31, created: '2026-12-07T13:12', shortLink: 'Kc7mQ2rA'
    };
    c.cover = { upload: svgURL(poster('base')) };
  }

  /* any other card: an honest, plainer card back built from what its front shows */
  const STEP_POOL = ['البريف', 'الكوبي', 'التصميم', 'مراجعة عمر', 'التعديلات', 'الجدولة', 'النشر', 'قراية النتايج'];
  const COMMENT_POOL = [
    { who: 'st', html: '<p>النسخة الأولى على الدرايف، بصّوا عليها.</p>' },
    { who: 'aa', html: '<p>تمام، هراجع الكوبي النهارده بالليل.</p>' },
    { who: 'oa', html: '<p>محتاجين الهوك يبقى أقصر شوية.</p>' },
    { who: 'ne', html: '<p>خلصت الجزء بتاعي، مستني الصور.</p>' }
  ];
  function seedPlain(c, list) {
    let n = 0; const id = () => 'g' + (n++);
    const x = { seeded: true, desc: c.desc ? `<p><strong>البريف:</strong> ${esc(c.name)}</p><p><strong>فين:</strong> الصفحة · <strong>المرحلة:</strong> ${esc(list ? list.name : '')}</p>` : '',
      start: null, recurring: 'never', reminder: 'day1', cf: {}, cover: null, coverSize: 'normal', atts: [], checklists: [], feed: [], buttons: [], cardNo: 10 + (c.created || 0), created: '2026-12-01T10:00', shortLink: 'p' + String(c.id).replace(/\W/g, '') };
    if (c.check) {
      x.checklists.push({ id: id(), title: 'Checklist', hide: false, items: Array.from({ length: c.check[1] }, (_, i) => ({ id: id(), text: STEP_POOL[i % STEP_POOL.length], done: i < c.check[0] })) });
    }
    if (c.attach) for (let i = 0; i < c.attach; i++) x.atts.push({ id: id(), kind: 'file', name: i ? `image (${i}).png` : 'image.png', art: ['base', 'side', 'cal'][i % 3], thumb: '#0C224D', at: '2026-12-07T12:0' + i, by: 'g' });
    if (c.comments) for (let i = 0; i < c.comments; i++) { const p = COMMENT_POOL[i % COMMENT_POOL.length]; x.feed.push({ id: id(), type: 'comment', who: p.who, at: `2026-12-0${8 - (i % 5)}T1${i % 10}:15`, html: p.html, reactions: {} }); }
    x.feed.push({ id: id(), type: 'action', who: 'g', at: '2026-12-01T10:00', key: 'actAdded', vars: { x: list ? list.name : '' } });
    if (c.cover && c.cover.color) x.cover = { color: c.cover.color };
    else if (c.cover && c.cover.image === 'poster') x.cover = { poster: true };
    else if (c.cover && c.cover.upload) x.cover = { upload: c.cover.upload };
    c.x = x;
  }

  /* ───────── look-ups across lists and the archive ───────── */
  function locate(id) {
    const f = Board.findCard(id); if (f) return { card: f.card, list: f.list, index: f.index, archived: false };
    const k = D.archivedCards.findIndex(a => a.card.id === id);
    if (k >= 0) { const a = D.archivedCards[k]; return { card: a.card, list: D.lists.find(l => l.id === a.listId) || null, index: a.index, archived: true, k }; }
    return null;
  }
  const listById = id => D.lists.find(l => l.id === id);

  /* ───────── state ───────── */
  const CB = (GW.Card = {
    id: null,
    ui: { pane: true, details: false, descEdit: false, descDraft: '', descOpen: false, composing: false, commentDraft: '', editComment: null, editDraft: '',
      itemEdit: null, itemDraft: '', addItem: null, addDraft: '', addAssign: null, addDue: null, titleEditCl: null, highlight: null, sticky: false }
  });
  const ui = CB.ui;
  CB.locate = locate; CB.fmtShort = fmtShort; CB.fmtFull = fmtFull; CB.fmtAt = fmtAt; CB.hm = hm; CB.poster = poster; CB.svgURL = svgURL;
  CB.card = () => { const l = locate(CB.id); return l ? l.card : null; };
  CB.where = () => locate(CB.id);
  CB.ensure = function (c) { if (!c.x) { const f = locate(c.id); seedPlain(c, f && f.list); } return c.x; };
  let uid = 1; CB.uid = p => (p || 'n') + Date.now().toString(36) + (uid++);

  /* activity log */
  CB.log = function (c, key, vars, extra) {
    CB.ensure(c);
    c.x.feed.unshift(Object.assign({ id: CB.uid('a'), type: 'action', who: 'g', at: 'now', key, vars: vars || {} }, extra || {}));
  };

  /* keep the card front on the board in step with the back */
  CB.sync = function (c) {
    const x = c.x; if (!x) return;
    const items = x.checklists.flatMap(cl => cl.items);
    if (items.length) c.check = [items.filter(i => i.done).length, items.length]; else delete c.check;
    const nc = x.feed.filter(f => f.type === 'comment').length; if (nc) c.comments = nc; else delete c.comments;
    if (x.atts.length) c.attach = x.atts.length; else delete c.attach;
    c.desc = !!(x.desc && x.desc.replace(/<[^>]+>/g, '').trim());
    const cv = x.cover;
    if (!cv) delete c.cover;
    else if (cv.color) c.cover = { color: cv.color };
    else if (cv.poster) c.cover = { image: 'poster' };
    else if (cv.upload) c.cover = { upload: cv.upload };
    else if (cv.att) { const a = x.atts.find(z => z.id === cv.att); if (a) c.cover = { upload: a.src || svgURL(poster(a.art)) }; else { x.cover = null; delete c.cover; } }
    else if (cv.photo) { const p = photoById(cv.photo); c.cover = { upload: svgURL(`<svg viewBox="0 0 256 64"><rect width="256" height="64" fill="${p ? p.base : '#2B2F3A'}"/></svg>`) }; }
    if (c.cover) c.cover.full = x.coverSize === 'full';
  };
  CB.changed = function (opts) { const c = CB.card(); if (!c) return; CB.sync(c); Board.render(); CB.render(opts); };

  const PHOTOS = () => [...GW.BG.PHOTO_PATTERNS.map(p => Object.assign({ base: p.top, words: { 'p-dunes': 'desert sand dunes صحرا رمل', 'p-sea': 'sea water ocean بحر مية', 'p-hills': 'green hills nature جبال طبيعة خضرا', 'p-city': 'city night buildings مدينة ليل مباني' }[p.id] }, p)),
    ...GW.BG.BG_GRADIENTS.slice(0, 2).map(p => Object.assign({ base: p.top, words: p.id === 'g-ocean' ? 'blue ocean sky أزرق سما' : 'night dusk purple ليل بنفسجي' }, p))];
  const photoById = id => PHOTOS().find(p => p.id === id);
  CB.PHOTOS = PHOTOS;

  /* ───────── rendering ───────── */
  const me = () => GW.member('g');
  function dueStateOf(c) {
    if (!c.due) return null;
    if (c.due.done) return 'done';
    const diff = new Date(c.due.at) - GW.NOW;
    if (diff < 0) return 'over';
    if (diff <= 24 * 3600e3) return 'soon';
    return 'plain';
  }
  CB.dueStateOf = dueStateOf;
  function dueText(c) {
    const d = new Date(c.due.at); const s = c.x && c.x.start ? new Date(c.x.start) : null;
    return s ? `${fmtShort(s)} - ${fmtShort(d, true)}` : fmtShort(d, true);
  }
  function lozenge(state) {
    if (state === 'soon') return `<span class="cb-loz soon">${t('dueSoonLoz')}</span>`;
    if (state === 'over') return `<span class="cb-loz over">${t('overdueLoz')}</span>`;
    if (state === 'done') return `<span class="cb-loz done">${t('completeLoz')}</span>`;
    return '';
  }
  function coverInfo(c) {
    const cv = c.x.cover; if (!cv) return null;
    if (cv.color) return { kind: 'color', color: cv.color };
    if (cv.poster) return { kind: 'image', html: Board.posterSVG(), bg: '#0B3F9C' };
    if (cv.upload) return { kind: 'image', html: `<img src="${cv.upload}" alt="">`, bg: 'var(--cb-cover-navy)' };
    if (cv.photo) { const p = photoById(cv.photo); return p ? { kind: 'photo', css: p.css } : null; }
    if (cv.att) {
      const a = c.x.atts.find(z => z.id === cv.att); if (!a) return null;
      return { kind: 'image', html: a.src ? `<img src="${a.src}" alt="">` : poster(a.art), bg: a.thumb || 'var(--cb-cover-navy)' };
    }
    return null;
  }
  function attArt(a) { return a.src ? `<img src="${a.src}" alt="" style="height:100%;width:auto;display:block">` : a.art ? poster(a.art) : icon('fileDoc', 24); }

  function headerHTML(c, where) {
    const cv = coverInfo(c);
    const list = where.list;
    const cls = !cv ? 'is-none' : cv.kind === 'color' ? 'is-color' : 'is-image';
    const style = !cv ? '' : cv.kind === 'color' ? `style="--cb-cover:var(--acc-${cv.color}-2)"` : cv.kind === 'photo' ? `style="--cb-cover:${cv.css};background-size:cover"` : `style="--cb-cover:${cv.bg}"`;
    const art = cv && cv.kind === 'image' ? `<div class="art" role="img" aria-label="${esc(c.name)}">${cv.html}</div>` : '';
    return `<header class="cb-cover ${cls}" ${style}>${art}
      <button type="button" class="cb-chip" data-a="chip" data-k="chip" aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(t('cbMoveChip', { x: list ? list.name : '' }))}"><span class="od-truncate">${esc(list ? list.name : t('archived'))}</span>${icon('chevDown')}</button>
      <div class="cb-tools">
        <button type="button" class="cb-tool" data-a="cover" data-k="cover" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('coverBtn')}" title="${t('coverBtn')}">${icon('image')}</button>
        ${c.watch ? `<button type="button" class="cb-tool" data-a="watch" data-k="watch-tool" aria-label="${t('watchingTool')}" title="${t('watchingTool')}">${icon('eye')}</button>` : ''}
        <button type="button" class="cb-tool" data-a="actions" data-k="actions" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('actionsBtn')}" title="${t('actionsBtn')}">${icon('more')}</button>
        <button type="button" class="cb-tool" data-a="close" data-k="close" aria-label="${t('closeDialog')}" title="${t('closeDialog')}">${icon('close')}</button>
      </div></header>`;
  }

  function doneBtn(c, small) {
    return `<button type="button" class="cb-done${c.done ? ' is-done' : ''}" data-a="done" data-k="${small ? 'done-s' : 'done'}" aria-pressed="${!!c.done}" aria-label="${esc((c.done ? t('markIncomplete') : t('markComplete')) + ' (' + c.name + ')')}">${icon(c.done ? 'checkCircle' : 'circle')}</button>`;
  }

  function dataHTML(c) {
    const mem = c.members.map(GW.member).filter(Boolean);
    const membersItem = `<div class="cb-item"><div class="cb-item-h">${t('members')}</div><div class="cb-item-b">
      ${mem.map(m => `<button type="button" class="cb-face" data-a="member" data-id="${m.id}" data-k="mem-${m.id}" aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(m.name)}">${GW.avatar(m, 32)}</button>`).join('')}
      <button type="button" class="cb-btn is-round" data-a="members" data-k="mem-add" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('addMembersA')}">${icon('plus')}</button></div></div>`;
    const labels = c.labels.map(GW.labelById).filter(Boolean);
    const labelsItem = `<div class="cb-item"><div class="cb-item-h">${t('labels')}</div><div class="cb-item-b">
      ${labels.map(l => `<button type="button" class="cb-lb lb-${l.color || 'none'}" data-a="labels" data-k="lab-${l.id}" aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(t('labelColor', { x: GW.colorName(l.color), y: l.name || t('noTitle') }))}">${esc(l.name || '')}</button>`).join('')}
      <button type="button" class="cb-btn is-icon" data-a="labels" data-k="lab-add" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('addLabelsA')}">${icon('plus')}</button></div></div>`;
    let datesItem = '';
    if (c.due) {
      const st = dueStateOf(c);
      datesItem = `<div class="cb-data-row"><div class="cb-item"><div class="cb-item-h">${c.x.start ? t('datesH') : t('dueDate')}</div><div class="cb-due">
        <input type="checkbox" class="cbx" data-a="due-done" data-k="due-done" ${c.due.done ? 'checked' : ''} aria-label="${t('markDueComplete')}">
        <button type="button" class="cb-btn cb-due-btn" data-a="dates" data-k="dates" aria-haspopup="dialog" aria-expanded="false"><span>${dueText(c)}</span>${lozenge(st)}${icon('chevDown')}</button></div></div></div>`;
    }
    return `<div class="cb-data"><div class="cb-data-row">${mem.length ? membersItem : ''}${labels.length ? labelsItem : ''}</div>${datesItem}</div>`;
  }

  /* toolbar + contenteditable used by the description and every comment editor */
  function editorHTML(kind, html, ph, short) {
    const b = (cmd, ic, label, extra) => `<button type="button" data-cmd="${cmd}" data-k="tb-${kind}-${cmd}" aria-label="${label}" title="${label}" ${extra || ''}>${ic}</button>`;
    return `<div class="cb-editor" data-ed="${kind}">
      <div class="cb-tb" role="toolbar" aria-label="${t('textStyles')}">
        ${b('styles', `<span class="tt">Tt</span>${icon('chevDown', 12)}`, t('textStyles'), 'aria-haspopup="menu" aria-expanded="false"')}
        ${b('bold', icon('bold'), t('boldF'), 'aria-pressed="false"')}${b('italic', icon('italic'), t('italicF'), 'aria-pressed="false"')}
        ${b('more', icon('more'), t('moreFmt'), 'aria-haspopup="menu" aria-expanded="false"')}<span class="sep"></span>
        ${b('ul', icon('listBullet'), t('bulletList'))}${b('ol', icon('listNumber'), t('numberList'))}<span class="sep"></span>
        ${b('link', icon('link'), t('linkF'), 'aria-haspopup="dialog" aria-expanded="false"')}${b('image', icon('image'), t('imageF'))}
        ${b('insert', `${icon('plus')}${icon('chevDown', 12)}`, t('insertF'), 'aria-haspopup="menu" aria-expanded="false"')}
        <span class="grow"></span>${b('mention', icon('at'), t('mentionF'))}${b('emoji', icon('smile'), t('emojiF'), 'aria-haspopup="dialog" aria-expanded="false"')}
        <input type="file" accept="image/*" class="sr-only" data-img-input tabindex="-1" aria-hidden="true">
      </div>
      <div class="cb-ce cb-rich${short ? ' is-short' : ''}" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${esc(ph)}" data-ph="${esc(ph)}" data-ce="${kind}" data-k="ce-${kind}" dir="auto">${html || ''}</div>
    </div>`;
  }

  function descHTML(c) {
    const x = c.x; const has = !!(x.desc && x.desc.replace(/<[^>]+>/g, '').trim());
    let body;
    if (ui.descEdit) {
      body = `${editorHTML('desc', ui.descDraft, t('descEmpty'), false)}
        <div class="cb-ed-foot"><button type="button" class="cb-btn is-primary" data-a="desc-save" data-k="desc-save">${t('save')}</button><button type="button" class="cb-btn is-subtle" data-a="desc-cancel" data-k="desc-cancel">${t('cancel')}</button><span class="grow"></span><button type="button" class="help" data-a="fmt-help" data-k="fmt-help-desc" aria-haspopup="dialog" aria-expanded="false">${t('formattingHelp')}</button></div>`;
    } else if (has) {
      body = `<div class="cb-rich cb-desc-view${ui.descOpen ? '' : ' is-clippable'}" data-a="desc-edit" data-k="desc-view" dir="auto">${x.desc}</div><button type="button" class="cb-btn is-fill more" data-a="desc-more" data-k="desc-more" hidden>${ui.descOpen ? t('showLess') : t('showMore')}</button>`;
    } else {
      body = `<button type="button" class="cb-desc-empty" data-a="desc-edit" data-k="desc-empty">${t('descEmpty')}</button>`;
    }
    return `<section class="cb-sec" aria-labelledby="cb-desc-h"><div class="cb-sec-h">${icon('desc', 20)}<h3 id="cb-desc-h">${t('description')}</h3><div class="tools">${has && !ui.descEdit ? `<button type="button" class="cb-btn" data-a="desc-edit" data-k="desc-editbtn">${t('edit')}</button>` : ''}</div></div><div class="cb-sec-b">${body}</div></section>`;
  }

  const CF_OPTIONS = { cfPlatform: ['Facebook', 'Instagram', 'TikTok', 'LinkedIn', 'YouTube'], cfPriority: ['Highest', 'High', 'Medium', 'Low', 'Lowest'], cfStatus: ['Not started', 'In progress', 'Done'], cfRisk: ['High', 'Medium', 'Low'], cfEffort: ['XL', 'L', 'M', 'S', 'XS'] };
  CB.CF_OPTIONS = CF_OPTIONS;
  const cfKey = f => f.key || f.name;
  const cfName = f => (f.key ? t(f.key) : f.name);
  CB.cfName = cfName; CB.cfKey = cfKey;
  function cfHTML(c) {
    const fields = D.customFields; if (!fields.length) return '';
    const ic = { dropdown: 'dropdown', date: 'calendar', text: 'textField', number: 'hash', checkbox: 'checkboxField' };
    const cells = fields.map((f, i) => {
      const k = cfKey(f); const v = c.x.cf[k];
      let ctl;
      if (f.type === 'dropdown') { const opts = f.options || CF_OPTIONS[f.key] || ['1', '2', '3']; ctl = `<select class="select" data-cf="${i}" data-k="cf-${i}" aria-label="${esc(cfName(f))}"><option value="">${t('cfSelect')}</option>${opts.map(o => `<option ${v === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`; }
      else if (f.type === 'date') ctl = `<button type="button" class="cb-cf-date${v ? '' : ' is-empty'}" data-a="cf-date" data-i="${i}" data-k="cf-${i}" aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(cfName(f))}">${v ? fmtAt(new Date(v)) : t('cfAddDate')}</button>`;
      else if (f.type === 'checkbox') ctl = `<label class="check" style="padding:6px 0;min-height:36px"><input type="checkbox" data-cf="${i}" data-k="cf-${i}" ${v ? 'checked' : ''}><span>${esc(cfName(f))}</span></label>`;
      else ctl = `<input class="input" data-cf="${i}" data-k="cf-${i}" ${f.type === 'number' ? 'type="number" inputmode="decimal"' : ''} value="${esc(v || '')}" placeholder="${f.type === 'number' ? t('cfAddNumber') : t('cfAddText')}" aria-label="${esc(cfName(f))}">`;
      return `<div class="cb-cf-f"><div class="cb-cf-l">${icon(ic[f.type] || 'textField')}<span class="od-truncate">${esc(cfName(f))}</span></div>${ctl}</div>`;
    }).join('');
    return `<section class="cb-sec" aria-labelledby="cb-cf-h"><div class="cb-sec-h">${icon('textField', 20)}<h3 id="cb-cf-h">${t('customFields')}</h3><div class="tools"><button type="button" class="cb-btn" data-a="cf-edit" data-k="cf-edit" aria-haspopup="dialog" aria-expanded="false">${t('edit')}</button></div></div><div class="cb-sec-b"><div class="cb-cf">${cells}</div></div></section>`;
  }

  function attHTML(c) {
    const x = c.x; if (!x.atts.length) return '';
    const links = x.atts.filter(a => a.kind === 'link'), files = x.atts.filter(a => a.kind === 'file');
    const coverId = x.cover && x.cover.att;
    const linkRows = links.map(a => `<div class="cb-link-row">${icon('link')}<a href="${esc(a.url)}" target="_blank" rel="noopener" dir="auto" data-a="att-link" data-id="${a.id}">${esc(a.name || a.url)}</a><button type="button" class="cb-btn is-icon" data-a="att-menu" data-id="${a.id}" data-k="att-${a.id}" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('attActions')}">${icon('more')}</button></div>`).join('');
    const fileRows = files.map(a => `<div class="cb-file">
        <button type="button" class="cb-thumb" data-a="att-view" data-id="${a.id}" style="--thumb-bg:${a.thumb || 'var(--cb-cover-navy)'}" aria-label="${esc(a.name)}">${attArt(a)}</button>
        <div class="cb-file-txt"><button type="button" class="cb-file-name" data-a="att-view" data-id="${a.id}" dir="auto">${esc(a.name)}</button>
          <div class="cb-file-meta"><span>${t('addedOn', { x: a.at === 'now' ? t('justNow') : fmtFull(new Date(a.at)) })}</span>${coverId === a.id ? `<span aria-hidden="true">•</span><span class="cov">${icon('cover', 12)}${t('coverTag')}</span>` : ''}</div></div>
        <div class="cb-file-tools"><button type="button" class="ibtn ext" data-a="att-view" data-id="${a.id}" aria-label="${t('openAtt')}" title="${t('openAtt')}">${icon('external')}</button>
          <button type="button" class="cb-btn is-icon" data-a="att-menu" data-id="${a.id}" data-k="att-${a.id}" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('attActions')}">${icon('more')}</button></div></div>`).join('');
    return `<section class="cb-sec" aria-labelledby="cb-att-h"><div class="cb-sec-h">${icon('clip', 20)}<h3 id="cb-att-h">${t('attachmentsH')}</h3><div class="tools"><button type="button" class="cb-btn" data-a="attach" data-k="att-add" aria-haspopup="dialog" aria-expanded="false">${t('add')}</button></div></div>
      <div class="cb-sec-b">${links.length ? `<div class="cb-att-group"><div class="cb-sub-h">${t('links')}</div><div class="cb-att-list">${linkRows}</div></div>` : ''}${files.length ? `<div class="cb-att-group"><div class="cb-sub-h">${t('files')}</div><div class="cb-att-list">${fileRows}</div></div>` : ''}</div></section>`;
  }

  function itemMeta(it) {
    let h = '';
    if (it.due) { const d = new Date(it.due); const diff = d - GW.NOW; const cls = it.done ? '' : diff < 0 ? ' over' : diff <= 864e5 ? ' soon' : ''; h += `<span class="cb-chipdue${cls}">${icon('clock')}${fmtShort(d)}</span>`; }
    if (it.assign) { const m = GW.member(it.assign); if (m) h += GW.avatar(m); }
    return h;
  }
  function checklistHTML(c, cl) {
    const total = cl.items.length, done = cl.items.filter(i => i.done).length;
    const pct = total ? Math.round(done / total * 100) : 0;
    const visible = cl.hide ? cl.items.filter(i => !i.done) : cl.items;
    const editingTitle = ui.titleEditCl === cl.id;
    const items = visible.map(it => {
      if (ui.itemEdit && ui.itemEdit.cl === cl.id && ui.itemEdit.id === it.id) {
        const m = it.assign ? GW.member(it.assign) : null;
        return `<li class="cb-ci-edit" data-ci="${it.id}"><label class="chk"><input type="checkbox" class="cbx" data-a="ci-toggle" data-cl="${cl.id}" data-id="${it.id}" ${it.done ? 'checked' : ''} aria-label="${esc(t(it.done ? 'unmarkItemX' : 'markItemX', { x: it.text }))}"></label>
          <div><textarea data-ci-text data-k="ci-text" rows="1" dir="auto" aria-label="${t('addItem')}">${esc(ui.itemDraft)}</textarea>
          <div class="cb-ci-tools"><button type="button" class="cb-btn is-primary" data-a="ci-save">${t('save')}</button><button type="button" class="cb-btn is-subtle" data-a="ci-cancel">${t('cancel')}</button><span class="grow"></span>
            <button type="button" class="lnk" data-a="ci-assign" data-cl="${cl.id}" data-id="${it.id}" data-k="ci-assign-e" aria-haspopup="dialog" aria-expanded="false">${m ? GW.avatar(m) + esc(m.name) : icon('userPlus') + t('assign')}</button>
            <button type="button" class="lnk" data-a="ci-due" data-cl="${cl.id}" data-id="${it.id}" data-k="ci-due-e" aria-haspopup="dialog" aria-expanded="false">${icon('clock')}${it.due ? fmtShort(new Date(it.due)) : t('dueDate')}</button>
            <button type="button" class="ibtn" data-a="ci-more" data-cl="${cl.id}" data-id="${it.id}" data-k="ci-more-e" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('itemActions')}">${icon('more')}</button></div></div></li>`;
      }
      return `<li class="cb-ci${it.done ? ' is-done' : ''}" data-ci="${it.id}"><label class="chk"><input type="checkbox" class="cbx" data-a="ci-toggle" data-cl="${cl.id}" data-id="${it.id}" data-k="ci-t-${it.id}" ${it.done ? 'checked' : ''} aria-label="${esc(t(it.done ? 'unmarkItemX' : 'markItemX', { x: it.text }))}"></label>
        <div class="txt-row"><button type="button" class="txt" data-a="ci-edit" data-cl="${cl.id}" data-id="${it.id}" data-k="ci-e-${it.id}" dir="auto">${esc(it.text)}</button><span class="meta">${itemMeta(it)}</span>
          <span class="hov"><button type="button" class="ibtn" data-a="ci-assign" data-cl="${cl.id}" data-id="${it.id}" data-k="ci-a-${it.id}" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('assign')}" title="${t('assign')}">${icon('userPlus')}</button>
          <button type="button" class="ibtn" data-a="ci-due" data-cl="${cl.id}" data-id="${it.id}" data-k="ci-d-${it.id}" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('dueDate')}" title="${t('dueDate')}">${icon('clock')}</button>
          <button type="button" class="ibtn" data-a="ci-more" data-cl="${cl.id}" data-id="${it.id}" data-k="ci-m-${it.id}" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('itemActions')}" title="${t('itemActions')}">${icon('more')}</button></span></div></li>`;
    }).join('');
    const adding = ui.addItem === cl.id;
    const am = ui.addAssign ? GW.member(ui.addAssign) : null;
    const addBlock = adding
      ? `<div class="cb-ci-edit" style="grid-column:1 / -1"><span></span><div><textarea data-add-text data-k="add-text" rows="1" dir="auto" placeholder="${t('addItem')}" aria-label="${t('addItem')}">${esc(ui.addDraft)}</textarea>
          <div class="cb-ci-tools"><button type="button" class="cb-btn is-primary" data-a="ci-add" data-cl="${cl.id}">${t('add')}</button><button type="button" class="cb-btn is-subtle" data-a="ci-add-cancel">${t('cancel')}</button><span class="grow"></span>
          <button type="button" class="lnk" data-a="ci-assign" data-cl="${cl.id}" data-id="" data-k="ci-assign-n" aria-haspopup="dialog" aria-expanded="false">${am ? GW.avatar(am) + esc(am.name) : icon('userPlus') + t('assign')}</button>
          <button type="button" class="lnk" data-a="ci-due" data-cl="${cl.id}" data-id="" data-k="ci-due-n" aria-haspopup="dialog" aria-expanded="false">${icon('clock')}${ui.addDue ? fmtShort(new Date(ui.addDue)) : t('dueDate')}</button></div></div></div>`
      : `<button type="button" class="cb-btn is-fill cb-additem" data-a="ci-add-open" data-cl="${cl.id}" data-k="ci-add-${cl.id}">${t('addItem')}</button>`;
    return `<section class="cb-sec cb-cl" data-cl="${cl.id}" aria-label="${esc(cl.title)}">
      <div class="cb-sec-h cb-cl-h">${icon('checkSq', 20)}${editingTitle
        ? `<div style="grid-column:2 / -1"><input class="input" data-cl-title data-k="cl-title-in" value="${esc(cl.title)}" aria-label="${t('editTitleOfChecklist')}"><div class="cb-ci-tools"><button type="button" class="cb-btn is-primary" data-a="cl-title-save" data-cl="${cl.id}">${t('save')}</button><button type="button" class="cb-btn is-subtle" data-a="cl-title-cancel">${t('cancel')}</button></div></div>`
        : `<h3><button type="button" class="cb-cl-title" data-a="cl-title" data-cl="${cl.id}" data-k="cl-t-${cl.id}" dir="auto">${esc(cl.title)}</button></h3>
        <div class="tools">${done ? `<button type="button" class="cb-btn" data-a="cl-hide" data-cl="${cl.id}" data-k="cl-h-${cl.id}">${cl.hide ? t('showChecked', { n: done }) : t('hideChecked')}</button>` : ''}<button type="button" class="cb-btn" data-a="cl-del" data-cl="${cl.id}" data-k="cl-d-${cl.id}" aria-haspopup="dialog" aria-expanded="false">${t('del')}</button></div>`}</div>
      <div class="cb-progress"><span class="pct">${pct}%</span><div class="cb-bar${pct === 100 ? ' is-done' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(cl.title)}"><span style="width:${pct}%"></span></div></div>
      <ul class="cb-items">${items}</ul>
      ${cl.hide && total && done === total ? `<p class="cb-cl-empty-hidden">${t('allChecked')}</p>` : ''}
      ${addBlock}</section>`;
  }

  function verbHTML(c, f) {
    const v = f.vars || {};
    const att = id => { const a = c.x.atts.find(z => z.id === id); return a ? `<a href="#" data-a="${a.kind === 'link' ? 'att-link' : 'att-view'}" data-id="${a.id}" dir="auto">${esc(a.name)}</a>` : `<span dir="auto">${t('attachmentBtn')}</span>`; };
    const vars = {};
    for (const k in v) {
      const val = v[k];
      if (val && typeof val === 'object') {
        if (val.att) vars[k] = att(val.att);
        else if (val.date) vars[k] = esc(fmtAt(new Date(val.date)));
        else if (val.k) vars[k] = esc(t(val.k));
        else if (val.member) { const m = GW.member(val.member); vars[k] = `<strong>${esc(m ? m.name : '')}</strong>`; }
      } else vars[k] = `<span dir="auto">${esc(val)}</span>`;
    }
    return t(f.key, vars);
  }
  function feedHTML(c) {
    const feed = c.x.feed.filter(f => f.type === 'comment' || ui.details);
    if (!feed.length) return '';
    return feed.map(f => {
      const m = GW.member(f.who) || me();
      if (f.type === 'action') {
        return `<div class="cb-act" data-feed="${f.id}">${GW.avatar(m, 32)}<div class="cb-act-c"><div class="cb-act-top"><span class="who">${esc(m.name)}</span> ${verbHTML(c, f)}</div>
          <div><button type="button" class="cb-when" style="margin:0" data-a="feed-link" data-id="${f.id}">${whenText(f.at)}</button></div>${f.reply ? `<div class="cb-meta"><button type="button" class="u" data-a="reply" data-who="${m.id}">${t('reply')}</button></div>` : ''}</div></div>`;
      }
      const mine = f.who === 'g';
      const editing = ui.editComment === f.id;
      const reacts = Object.keys(f.reactions || {}).filter(e => f.reactions[e].length).map(e => `<button type="button" class="cb-reaction${f.reactions[e].includes('g') ? ' is-mine' : ''}" data-a="react-toggle" data-id="${f.id}" data-e="${e}" aria-pressed="${f.reactions[e].includes('g')}" aria-label="${e} ${f.reactions[e].length}"><span class="e">${e}</span>${f.reactions[e].length}</button>`).join('');
      const media = f.media ? `<div class="cb-media" role="img" aria-label="${t('attachmentBtn')}">${poster(f.media)}</div>` : '';
      return `<div class="cb-act${ui.highlight === f.id ? ' is-highlight' : ''}" data-feed="${f.id}" id="comment-${f.id}">${GW.avatar(m, 32)}<div class="cb-act-c">
        <div class="cb-act-top"><span class="who">${esc(m.name)}</span><button type="button" class="cb-when" data-a="feed-link" data-id="${f.id}">${whenText(f.at)}</button>${f.edited ? ` <span class="helper">${t('edited')}</span>` : ''}</div>
        ${editing
          ? `${editorHTML('edit', ui.editDraft, t('writeComment'), true)}<div class="cb-ed-foot"><button type="button" class="cb-btn is-primary" data-a="edit-save" data-id="${f.id}">${t('save')}</button><button type="button" class="cb-btn is-subtle" data-a="edit-cancel">${t('discard')}</button></div>`
          : `<div class="cb-bubble cb-rich" dir="auto">${f.html}${media}</div>`}
        ${editing ? '' : `<div class="cb-meta">${reacts}<button type="button" class="react" data-a="react" data-id="${f.id}" data-k="react-${f.id}" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('addReaction')}" title="${t('addReaction')}">${icon('smilePlus')}</button>
          ${mine ? `<span aria-hidden="true">•</span><button type="button" class="u" data-a="edit" data-id="${f.id}">${t('edit')}</button>` : ''}<span aria-hidden="true">•</span><button type="button" class="u" data-a="del-comment" data-id="${f.id}" data-k="del-${f.id}" aria-haspopup="dialog" aria-expanded="false">${t('del')}</button></div>`}
      </div></div>`;
    }).join('');
  }

  function sideHTML(c) {
    const compose = ui.composing
      ? `<div class="cb-compose">${editorHTML('comment', ui.commentDraft, t('writeComment'), true)}<div class="cb-ed-foot"><button type="button" class="cb-btn is-primary" data-a="comment-save" data-k="comment-save" ${ui.commentDraft.replace(/<[^>]+>/g, '').trim() || /class="mention"/.test(ui.commentDraft) ? '' : 'disabled'}>${t('save')}</button><span class="grow"></span><button type="button" class="help" data-a="fmt-help" data-k="fmt-help-c" aria-haspopup="dialog" aria-expanded="false">${t('formattingHelp')}</button></div></div>`
      : `<button type="button" class="cb-write" data-a="compose" data-k="compose">${t('writeComment')}</button>`;
    return `<div class="cb-side-h">${icon('comment', 20)}<h3 id="cb-side-h">${t('commentsActivity')}</h3><button type="button" class="cb-btn" data-a="details" data-k="details" aria-pressed="${ui.details}">${ui.details ? t('hideDetails') : t('showDetails')}</button></div>
      ${compose}<div class="cb-feed" aria-labelledby="cb-side-h">${feedHTML(c)}</div>`;
  }

  function mainHTML(c, where) {
    const x = c.x;
    const banner = where.archived
      ? `<div class="cb-banner" role="status">${icon('archive', 20)}<span class="grow">${t('archivedBanner')}</span><button type="button" class="cb-btn" data-a="send-board" data-k="send-board">${icon('undo')}${t('sendToBoard')}</button><button type="button" class="cb-btn is-danger" data-a="delete-card" data-k="delete-card" aria-haspopup="dialog" aria-expanded="false">${icon('trash')}${t('del')}</button></div>`
      : c.template ? `<div class="cb-banner is-template" role="status">${icon('template', 20)}<span class="grow">${t('templateBanner')}</span><button type="button" class="cb-btn is-primary" data-a="from-tpl" data-k="from-tpl" aria-haspopup="dialog" aria-expanded="false">${t('createFromTpl')}</button></div>` : '';
    return `<div class="cb-sticky-wrap"><div class="cb-sticky${ui.sticky ? ' is-on' : ''}" id="cb-sticky" aria-hidden="${!ui.sticky}">${doneBtn(c, true)}<span class="ttl od-truncate" dir="auto">${esc(c.name)}</span><button type="button" class="cb-btn" data-a="add" data-k="add-s" aria-haspopup="dialog" aria-expanded="false" tabindex="${ui.sticky ? 0 : -1}">${icon('plus')}${t('add')}</button></div></div>
      ${banner}
      <section class="cb-header" id="cb-header">${doneBtn(c)}<textarea class="cb-title" id="cb-title" data-k="title" rows="1" dir="auto" aria-label="${t('title')}" spellcheck="false">${esc(c.name)}</textarea></section>
      <div class="cb-actrow">
        <button type="button" class="cb-btn" data-a="add" data-k="add" aria-haspopup="dialog" aria-expanded="false">${icon('plus')}${t('add')}</button>
        <button type="button" class="cb-btn" data-a="checklist" data-k="checklist" aria-haspopup="dialog" aria-expanded="false">${icon('checkSq')}${t('checklistBtn')}</button>
        <button type="button" class="cb-btn" data-a="members" data-k="members" aria-haspopup="dialog" aria-expanded="false">${icon('userPlus')}${t('membersBtn')}</button>
        <button type="button" class="cb-btn" data-a="attach" data-k="attach" aria-haspopup="dialog" aria-expanded="false">${icon('clip')}${t('attachmentBtn')}</button>
      </div>
      ${dataHTML(c)}${descHTML(c)}${cfHTML(c)}${attHTML(c)}${x.checklists.map(cl => checklistHTML(c, cl)).join('')}`;
  }

  function navHTML() {
    return `<button type="button" data-a="nav-pu" data-k="nav-pu" aria-haspopup="dialog" aria-expanded="false">${icon('plug')}<span class="lbl">${t('cbPowerUps')}</span></button>
      <button type="button" data-a="nav-auto" data-k="nav-auto" aria-haspopup="dialog" aria-expanded="false">${icon('bolt')}<span class="lbl">${t('cbAutomations')}</span></button>
      <span class="vsep" aria-hidden="true"></span>
      <button type="button" data-a="nav-comments" data-k="nav-comments" aria-pressed="${ui.pane}">${icon('comment')}<span class="lbl">${t('comments')}</span></button>`;
  }

  /* full render, keeping scroll, focus and an open popover's anchor */
  CB.render = function (opts) {
    opts = opts || {};
    const root = document.getElementById('cb-root'); if (!root) return;
    const where = locate(CB.id); if (!where) return CB.close();
    const c = where.card; CB.ensure(c);
    const main = root.querySelector('.cb-main'), side = root.querySelector('.cb-side'), dlg = root.querySelector('.cb-dialog');
    const sMain = main ? main.scrollTop : 0, sSide = side ? side.scrollTop : 0, sDlg = dlg ? dlg.scrollTop : 0;
    const act = document.activeElement; const fk = opts.focus || (act && root.contains(act) && act.dataset ? act.dataset.k : null);
    const popKey = Pop.cur && Pop.cur.opts && Pop.cur.opts.k;
    root.innerHTML = `<div class="cb-dialog${ui.pane ? '' : ' no-pane'}" role="dialog" aria-modal="true" aria-labelledby="cb-title" tabindex="-1">
        ${headerHTML(c, where)}
        <div class="cb-body"><div class="cb-main" data-scroll="main">${mainHTML(c, where)}</div><aside class="cb-side" data-scroll="side" aria-label="${t('commentsActivity')}">${sideHTML(c)}</aside></div>
      </div>
      <nav class="panel-nav cb-nav" aria-label="${t('actionsBtn')}">${navHTML()}</nav>`;
    const nm = root.querySelector('.cb-main'), ns = root.querySelector('.cb-side'), nd = root.querySelector('.cb-dialog');
    nm.scrollTop = sMain; ns.scrollTop = sSide; nd.scrollTop = sDlg;
    autosize(root.querySelector('#cb-title'));
    root.querySelectorAll('[data-ci-text],[data-add-text]').forEach(autosize);
    clipDesc(root);
    if (popKey && Pop.cur) { const a = root.querySelector(`[data-k="${popKey}"]`); if (a) { Pop.cur.anchor = a; a.setAttribute('aria-expanded', 'true'); } }
    if (fk) { const f = root.querySelector(`[data-k="${fk}"]`); if (f) { f.focus({ preventScroll: true }); if (opts.caretEnd) caretEnd(f); } }
    else if (opts.focusDialog) nd.focus({ preventScroll: true });
    onMainScroll();
    document.title = `${c.name} · ${D.board.name}`;
  };
  function clipDesc(root) {
    const v = root.querySelector('.cb-desc-view'); const more = root.querySelector('[data-a="desc-more"]'); if (!v || !more) return;
    if (v.scrollHeight > 420) { more.hidden = false; if (!ui.descOpen) v.classList.add('cb-desc-clip'); }
  }
  function autosize(ta) { if (!ta) return; ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }
  function caretEnd(el) {
    if (el.setSelectionRange && el.value != null) { const n = el.value.length; el.setSelectionRange(n, n); return; }
    const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  CB.autosize = autosize;

  function onMainScroll() {
    const root = document.getElementById('cb-root'); if (!root) return;
    const main = root.querySelector('.cb-main'), head = root.querySelector('#cb-header'), st = root.querySelector('#cb-sticky');
    if (!main || !head || !st) return;
    const on = head.getBoundingClientRect().bottom - 24 < main.getBoundingClientRect().top;
    if (on !== ui.sticky) { ui.sticky = on; st.classList.toggle('is-on', on); st.setAttribute('aria-hidden', String(!on)); const b = st.querySelector('[data-a="add"]'); if (b) b.tabIndex = on ? 0 : -1; }
  }

  /* ───────── open / close ───────── */
  CB.open = function (id, opts) {
    opts = opts || {};
    const where = locate(id); if (!where) return;
    CB.id = id; Object.assign(ui, { details: false, descEdit: false, descOpen: false, composing: false, commentDraft: '', editComment: null, itemEdit: null, addItem: null, titleEditCl: null, highlight: null, sticky: false });
    CB.ensure(where.card);
    let root = document.getElementById('cb-root');
    if (!root) { root = document.createElement('div'); root.id = 'cb-root'; root.className = 'cb-blanket'; document.getElementById('app').appendChild(root); bindRoot(root); }
    CB.render({ focusDialog: true });
    try { const u = new URL(location.href); u.searchParams.set('card', id); history.replaceState(null, '', u.href); } catch (e) { /* sandboxed preview: keep going */ }
  };
  CB.isOpen = () => !!document.getElementById('cb-root');
  CB.close = function () {
    const root = document.getElementById('cb-root'); if (!root) return;
    Pop.close(true); hideMentions(); closeViewer();
    const id = CB.id; root.remove(); CB.id = null;
    document.title = `${D.board.name} · gtmworks`;
    const a = document.querySelector(`[data-card="${id}"] .card-name`); if (a) { a.focus({ preventScroll: false }); }
  };

  /* ───────── popovers anchored in the card (opened by key so re-renders keep them attached) ───────── */
  CB.pop = function (el, panel, opts) {
    opts = Object.assign({}, opts || {}); opts.k = el && el.dataset ? el.dataset.k : null;
    Pop.open(el, panel, opts);
  };
  /* popovers above the bottom bar */
  const basePlace = Pop.place;
  Pop.place = function () {
    basePlace.call(this);
    const c = this.cur; if (!c || !c.opts.above || !c.anchor || !document.contains(c.anchor)) return;
    const r = c.anchor.getBoundingClientRect(); const h = c.el.offsetHeight;
    c.el.style.top = Math.max(4, r.top - 8 - h) + 'px';
  };
  /* re-render after a popover that edits board-level data closes (custom fields, labels) */
  const baseClose = Pop.close;
  Pop.close = function (silent) {
    const had = !!this.cur; baseClose.call(this, silent);
    if (had && CB.isOpen() && CB._boardSig && CB._boardSig !== boardSig()) { CB._boardSig = null; CB.changed(); }
  };
  const boardSig = () => JSON.stringify([D.customFields, D.labels]);
  CB.markBoard = () => { CB._boardSig = boardSig(); };

  /* ───────── mentions ───────── */
  let M = null; /* { el, ce, list, active, query, range } */
  function mentionCandidates(q) {
    q = (q || '').toLowerCase();
    const c = CB.card();
    const rows = [];
    if (!q || 'card'.startsWith(q)) rows.push({ special: 'card', user: 'card', name: '@card', sub: t('mentionCard') });
    if (!q || 'board'.startsWith(q)) rows.push({ special: 'board', user: 'board', name: '@board', sub: t('mentionBoard') });
    const ms = D.boardMembers.map(GW.member).filter(m => !q || m.name.toLowerCase().includes(q) || m.user.toLowerCase().includes(q));
    ms.sort((a, b) => (c && c.members.includes(b.id) ? 1 : 0) - (c && c.members.includes(a.id) ? 1 : 0));
    return { special: rows, members: ms };
  }
  function showMentions(ce, q, range) {
    const cand = mentionCandidates(q);
    const all = [...cand.special, ...cand.members.map(m => ({ member: m, user: m.user, name: m.name, sub: '@' + m.user }))];
    if (!all.length) { hideMentions(); return; }
    if (!M) { const el = document.createElement('div'); el.className = 'cb-mentions'; el.setAttribute('role', 'listbox'); el.id = 'cb-mentions'; document.body.appendChild(el); M = { el, active: 0 }; }
    M.ce = ce; M.list = all; M.query = q; M.range = range; M.active = Math.min(M.active, all.length - 1);
    M.el.innerHTML = all.map((r, i) => {
      const head = i === 0 && r.special ? '' : (i === cand.special.length && r.member ? `<div class="grp">${t('members')}</div>` : '');
      return `${head}<button type="button" class="row${i === M.active ? ' is-active' : ''}" role="option" aria-selected="${i === M.active}" data-i="${i}">${r.member ? GW.avatar(r.member, 32) : `<span class="ico">${icon('people')}</span>`}<span class="stack"><span>${esc(r.name)}</span><span class="sub">${esc(r.sub)}</span></span></button>`;
    }).join('');
    M.el.querySelectorAll('[data-i]').forEach(b => {
      b.addEventListener('mousedown', e => e.preventDefault());
      b.addEventListener('click', () => pickMention(+b.dataset.i));
    });
    const rect = range.getBoundingClientRect(); const cr = rect.width || rect.height ? rect : ce.getBoundingClientRect();
    const w = M.el.offsetWidth, h = M.el.offsetHeight, vw = document.documentElement.clientWidth, vh = innerHeight;
    let left = GW.isRTL() ? cr.right - w : cr.left; left = Math.min(Math.max(8, left), vw - w - 8);
    let top = cr.bottom + 6; if (top + h > vh - 8) top = Math.max(8, cr.top - h - 6);
    M.el.style.left = left + 'px'; M.el.style.top = top + 'px';
    ce.setAttribute('aria-controls', 'cb-mentions'); ce.setAttribute('aria-expanded', 'true');
  }
  function hideMentions() { if (M) { if (M.ce) M.ce.setAttribute('aria-expanded', 'false'); M.el.remove(); M = null; } }
  CB.hideMentions = hideMentions;
  function pickMention(i) {
    if (!M) return; const r = M.list[i]; const ce = M.ce;
    const sel = getSelection(); if (!sel.rangeCount) return hideMentions();
    const range = sel.getRangeAt(0); const node = range.startContainer;
    if (node.nodeType === 3) {
      const before = node.data.slice(0, range.startOffset); const at = before.lastIndexOf('@');
      if (at >= 0) {
        const after = node.data.slice(range.startOffset);
        node.data = before.slice(0, at);
        const chip = document.createElement('span'); chip.className = 'mention' + (r.user === me().user ? ' is-me' : ''); chip.contentEditable = 'false'; chip.dataset.user = r.user; chip.textContent = '@' + r.user;
        const rest = document.createTextNode('\u00A0' + after);
        node.after(chip); chip.after(rest);
        const nr = document.createRange(); nr.setStart(rest, 1); nr.collapse(true); sel.removeAllRanges(); sel.addRange(nr);
      }
    }
    hideMentions(); ce.dispatchEvent(new Event('input', { bubbles: true })); ce.focus();
  }
  function checkMention(ce) {
    const sel = getSelection(); if (!sel.rangeCount || !sel.isCollapsed) return hideMentions();
    const range = sel.getRangeAt(0); const node = range.startContainer;
    if (node.nodeType !== 3 || !ce.contains(node)) return hideMentions();
    const before = node.data.slice(0, range.startOffset);
    const m = before.match(/(^|[\s\u00A0(])@([\w.\-\u0600-\u06FF]*)$/);
    if (!m) return hideMentions();
    showMentions(ce, m[2], range);
  }
  CB.startMention = function (ce) {
    ce.focus(); const sel = getSelection(); if (!sel.rangeCount) caretEnd(ce);
    document.execCommand('insertText', false, (ce.textContent && !/\s$/.test(ce.textContent) ? ' ' : '') + '@');
    checkMention(ce);
  };

  /* ───────── editor commands ───────── */
  let savedRange = null;
  function saveRange(ce) { const s = getSelection(); if (s.rangeCount && ce.contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange(); else savedRange = null; }
  function restoreRange(ce) { ce.focus(); if (savedRange) { const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange); } else caretEnd(ce); }
  CB.exec = function (ce, cmd, val) { restoreRange(ce); document.execCommand(cmd, false, val); ce.dispatchEvent(new Event('input', { bubbles: true })); updateTB(ce); };
  CB.insertHTML = function (ce, html) { CB.exec(ce, 'insertHTML', html); };
  function updateTB(ce) {
    const ed = ce.closest('.cb-editor'); if (!ed) return;
    const st = k => { try { return document.queryCommandState(k); } catch (e) { return false; } };
    const b = ed.querySelector('[data-cmd="bold"]'), i = ed.querySelector('[data-cmd="italic"]');
    if (b) b.setAttribute('aria-pressed', String(st('bold'))); if (i) i.setAttribute('aria-pressed', String(st('italic')));
  }
  function toolbar(btn) {
    const ed = btn.closest('.cb-editor'); const ce = ed.querySelector('.cb-ce'); const cmd = btn.dataset.cmd;
    saveRange(ce);
    const k = btn.dataset.k;
    switch (cmd) {
      case 'bold': return CB.exec(ce, 'bold');
      case 'italic': return CB.exec(ce, 'italic');
      case 'ul': return CB.exec(ce, 'insertUnorderedList');
      case 'ol': return CB.exec(ce, 'insertOrderedList');
      case 'mention': restoreRange(ce); return CB.startMention(ce);
      case 'image': { const inp = ed.querySelector('[data-img-input]'); inp.onchange = () => { const f = inp.files && inp.files[0]; if (!f) return; CB.exec(ce, 'insertImage', URL.createObjectURL(f)); inp.value = ''; }; inp.click(); return; }
      case 'styles': return CB.pop(btn, P.cbTextStyles(ce));
      case 'more': return CB.pop(btn, P.cbMoreFormat(ce));
      case 'insert': return CB.pop(btn, P.cbInsert(ce));
      case 'link': return CB.pop(btn, P.cbLink(ce));
      case 'emoji': return CB.pop(btn, P.cbEmoji(ce, e => { CB.exec(ce, 'insertText', e); }));
    }
    void k;
  }

  /* ───────── actions ───────── */
  function rootAction(el, e) {
    const a = el.dataset.a; const c = CB.card(); if (!c) return;
    const x = c.x; const id = el.dataset.id;
    switch (a) {
      case 'close': return CB.close();
      case 'chip': return CB.pop(el, P.cbMove(c));
      case 'cover': return CB.pop(el, P.cbCover(c));
      case 'actions': return CB.pop(el, P.cbActions(c), { cls: 'pop-headless', width: 232 });
      case 'watch': c.watch = !c.watch; GW.flag(t(c.watch ? 'watchOn' : 'watchOff')); return CB.changed({ focus: 'actions' });
      case 'done': c.done = !c.done; if (c.due) c.due.done = c.done; CB.log(c, c.done ? 'actCompleted' : 'actIncomplete'); return CB.changed();
      case 'due-done': c.due.done = el.checked; c.done = el.checked; CB.log(c, c.done ? 'actCompleted' : 'actIncomplete'); return CB.changed();
      case 'add': return CB.pop(el, P.cbAdd(c));
      case 'checklist': return CB.pop(el, P.cbChecklistAdd(c));
      case 'members': return CB.pop(el, P.cbMembers(c));
      case 'member': return CB.pop(el, P.cbMember(c, id));
      case 'attach': return CB.pop(el, P.cbAttach(c));
      case 'labels': CB.markBoard(); return CB.pop(el, P.labelsManage({ card: c, width: 304, onChange: () => CB.changed() }));
      case 'dates': return CB.pop(el, P.cbDates(c, { mode: 'card' }));
      case 'cf-edit': CB.markBoard(); return CB.pop(el, Object.assign(P.customFields(), { width: 304 }));
      case 'cf-date': { const f = D.customFields[+el.dataset.i]; return CB.pop(el, P.cbDates(c, { mode: 'cf', field: f })); }
      case 'desc-edit':
        if (e && e.target.closest('a')) return;
        ui.descEdit = true; ui.descDraft = x.desc || ''; CB.render({ focus: 'ce-desc', caretEnd: true }); return;
      case 'desc-more': ui.descOpen = !ui.descOpen; return CB.render({ focus: 'desc-more' });
      case 'desc-save': { const ce = document.querySelector('[data-ce="desc"]'); x.desc = cleanHTML(ce.innerHTML); ui.descEdit = false; return CB.changed({ focus: 'desc-view' }); }
      case 'desc-cancel': ui.descEdit = false; return CB.render({ focus: x.desc ? 'desc-editbtn' : 'desc-empty' });
      case 'fmt-help': return CB.pop(el, P.cbFmtHelp());
      case 'compose': ui.composing = true; return CB.render({ focus: 'ce-comment', caretEnd: true });
      case 'comment-save': return saveComment(c);
      case 'details': ui.details = !ui.details; return CB.render({ focus: 'details' });
      case 'feed-link': {
        ui.highlight = id; GW.copyText(new URL(`?card=${c.id}#comment-${id}`, location.href).href); GW.flag(t('commentLinkCopied'));
        return CB.render();
      }
      case 'reply': { const m = GW.member(el.dataset.who); ui.composing = true; ui.commentDraft = `<span class="mention${m.id === 'g' ? ' is-me' : ''}" contenteditable="false" data-user="${esc(m.user)}">@${esc(m.user)}</span>&nbsp;`; return CB.render({ focus: 'ce-comment', caretEnd: true }); }
      case 'react': return CB.pop(el, P.cbReactions(c, id));
      case 'react-toggle': { const f = x.feed.find(z => z.id === id); const arr = f.reactions[el.dataset.e] || (f.reactions[el.dataset.e] = []); const i = arr.indexOf('g'); if (i >= 0) arr.splice(i, 1); else arr.push('g'); return CB.render(); }
      case 'edit': { const f = x.feed.find(z => z.id === id); ui.editComment = id; ui.editDraft = f.html; return CB.render({ focus: 'ce-edit', caretEnd: true }); }
      case 'edit-save': { const f = x.feed.find(z => z.id === id); const ce = document.querySelector('[data-ce="edit"]'); const h = cleanHTML(ce.innerHTML); if (h.replace(/<[^>]+>/g, '').trim()) { f.html = h; f.edited = true; } ui.editComment = null; return CB.render(); }
      case 'edit-cancel': ui.editComment = null; return CB.render();
      case 'del-comment': return CB.pop(el, P.cbConfirm(t('deleteCommentQ'), t('deleteCommentSub'), t('deleteCommentB'), () => { x.feed = x.feed.filter(z => z.id !== id); CB.changed({ focus: 'compose' }); }));
      case 'att-view': if (e) e.preventDefault(); return openViewer(c, id);
      case 'att-link': return; /* real link: opens in a new tab */
      case 'att-menu': return CB.pop(el, P.cbAttMenu(c, id));
      case 'ci-toggle': return toggleItem(c, el.dataset.cl, id, el.checked);
      case 'ci-edit': { const it = findItem(c, el.dataset.cl, id); ui.itemEdit = { cl: el.dataset.cl, id }; ui.itemDraft = it.text; ui.addItem = null; return CB.render({ focus: 'ci-text', caretEnd: true }); }
      case 'ci-save': return saveItemEdit(c);
      case 'ci-cancel': { const k = ui.itemEdit; ui.itemEdit = null; return CB.render({ focus: k ? 'ci-e-' + k.id : null }); }
      case 'ci-assign': return CB.pop(el, P.cbAssign(c, el.dataset.cl, id || null));
      case 'ci-due': return CB.pop(el, P.cbDates(c, { mode: 'item', cl: el.dataset.cl, item: id || null }));
      case 'ci-more': return CB.pop(el, P.cbItemMenu(c, el.dataset.cl, id));
      case 'ci-add-open': ui.addItem = el.dataset.cl; ui.addDraft = ''; ui.addAssign = null; ui.addDue = null; ui.itemEdit = null; return CB.render({ focus: 'add-text' });
      case 'ci-add': return addItem(c, el.dataset.cl);
      case 'ci-add-cancel': { const cl = ui.addItem; ui.addItem = null; return CB.render({ focus: 'ci-add-' + cl }); }
      case 'cl-hide': { const cl = x.checklists.find(z => z.id === el.dataset.cl); cl.hide = !cl.hide; return CB.render({ focus: 'cl-h-' + cl.id }); }
      case 'cl-del': { const cl = x.checklists.find(z => z.id === el.dataset.cl); return CB.pop(el, P.cbConfirm(t('deleteChecklistQ', { x: cl.title }), t('deleteChecklistSub'), t('deleteChecklistB'), () => { x.checklists = x.checklists.filter(z => z !== cl); CB.log(c, 'actChecklistDel', { x: cl.title }); CB.changed({ focus: 'checklist' }); })); }
      case 'cl-title': ui.titleEditCl = el.dataset.cl; return CB.render({ focus: 'cl-title-in' });
      case 'cl-title-save': { const cl = x.checklists.find(z => z.id === el.dataset.cl); const v = document.querySelector('[data-cl-title]').value.trim(); if (v) cl.title = v; ui.titleEditCl = null; return CB.render({ focus: 'cl-t-' + cl.id }); }
      case 'cl-title-cancel': { const k = ui.titleEditCl; ui.titleEditCl = null; return CB.render({ focus: 'cl-t-' + k }); }
      case 'send-board': return P.cbSendToBoard(c);
      case 'delete-card': return CB.pop(el, P.cbDeleteCard(c));
      case 'from-tpl': return CB.pop(el, P.cbCopy(c, { fromTemplate: true }));
      case 'nav-pu': return CB.pop(el, P.cbPowerUps(c), { above: true, cls: 'pop-headless' });
      case 'nav-auto': return CB.pop(el, P.cbAutomation(c), { above: true, cls: 'pop-headless' });
      case 'nav-comments': ui.pane = !ui.pane; return CB.render({ focus: 'nav-comments' });
    }
  }
  CB.action = rootAction;

  function cleanHTML(h) { return String(h).replace(/<br\s*\/?>\s*$/i, '').replace(/^(\s|&nbsp;|<br\s*\/?>)+|(\s|&nbsp;|<br\s*\/?>)+$/g, '').replace(/ contenteditable="false"/g, ''); }
  function saveComment(c) {
    const ce = document.querySelector('[data-ce="comment"]'); const h = cleanHTML(ce ? ce.innerHTML : ui.commentDraft);
    if (!h.replace(/<[^>]+>/g, '').trim()) return;
    c.x.feed.unshift({ id: CB.uid('k'), type: 'comment', who: 'g', at: 'now', html: /^<(p|ol|ul|h\d|div)/.test(h) ? h : `<p>${h}</p>`, reactions: {} });
    ui.composing = false; ui.commentDraft = ''; hideMentions();
    CB.changed({ focus: 'compose' });
  }
  const findItem = (c, clId, id) => { const cl = c.x.checklists.find(z => z.id === clId); return cl && cl.items.find(i => i.id === id); };
  CB.findItem = findItem;
  function toggleItem(c, clId, id, val) {
    const it = findItem(c, clId, id); if (!it) return; it.done = val;
    CB.log(c, val ? 'actItemDone' : 'actItemUndone', { x: it.text });
    CB.changed({ focus: 'ci-t-' + id });
  }
  function saveItemEdit(c) {
    const k = ui.itemEdit; if (!k) return; const it = findItem(c, k.cl, k.id);
    const ta = document.querySelector('[data-ci-text]'); const v = (ta ? ta.value : ui.itemDraft).trim();
    if (v) it.text = v.replace(/\s*\n\s*/g, ' ');
    ui.itemEdit = null; CB.changed({ focus: 'ci-e-' + k.id });
  }
  function addItem(c, clId) {
    const ta = document.querySelector('[data-add-text]'); const v = (ta ? ta.value : ui.addDraft).trim();
    if (!v) { if (ta) ta.focus(); return; }
    const cl = c.x.checklists.find(z => z.id === clId);
    v.split(/\n+/).map(s => s.trim()).filter(Boolean).forEach(s => cl.items.push({ id: CB.uid('i'), text: s, done: false, assign: ui.addAssign || undefined, due: ui.addDue || undefined }));
    ui.addDraft = ''; ui.addAssign = null; ui.addDue = null;
    CB.changed({ focus: 'add-text' });
  }

  /* ───────── attachment viewer ───────── */
  let VW = null;
  function openViewer(c, id) {
    const a = c.x.atts.find(z => z.id === id); if (!a) return;
    if (a.kind === 'link') { window.open(a.url, '_blank', 'noopener'); return; }
    closeViewer();
    const el = document.createElement('div'); el.className = 'cb-viewer'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', t('viewerTitle'));
    const isCover = c.x.cover && c.x.cover.att === a.id;
    el.innerHTML = `<div class="cb-viewer-h"><span class="name" dir="auto">${esc(a.name)}</span><button type="button" data-v="dl">${icon('download')}${t('download')}</button><button type="button" data-v="close" aria-label="${t('close')}">${icon('close')}</button></div>
      <div class="cb-viewer-b">${a.src ? `<img src="${a.src}" alt="${esc(a.name)}" style="max-height:100%;max-width:100%">` : a.art ? poster(a.art) : `<div style="display:grid;place-items:center;gap:8px">${icon('fileDoc', 48)}<span dir="auto">${esc(a.name)}</span></div>`}</div>
      <div class="cb-viewer-f"><button type="button" data-v="cover">${icon('cover')}${isCover ? t('removeCover') : t('makeCover')}</button><button type="button" data-v="del">${icon('trash')}${t('del')}</button></div>`;
    document.body.appendChild(el); VW = { el, ret: document.activeElement };
    el.querySelector('[data-v="close"]').onclick = closeViewer;
    el.querySelector('[data-v="dl"]').onclick = () => GW.flag(t('exported', { x: a.name }));
    el.querySelector('[data-v="cover"]').onclick = () => { c.x.cover = isCover ? null : { att: a.id }; closeViewer(); CB.changed(); };
    el.querySelector('[data-v="del"]').onclick = () => { closeViewer(); c.x.atts = c.x.atts.filter(z => z !== a); if (c.x.cover && c.x.cover.att === a.id) c.x.cover = null; CB.changed(); };
    el.addEventListener('mousedown', e => { if (e.target === el || e.target.classList.contains('cb-viewer-b')) closeViewer(); });
    el.querySelector('[data-v="close"]').focus();
  }
  function closeViewer() { if (!VW) return; const r = VW.ret; VW.el.remove(); VW = null; if (r && document.contains(r)) r.focus(); }
  CB.openViewer = openViewer;

  /* ───────── event wiring on the card root ───────── */
  function bindRoot(root) {
    root.addEventListener('click', e => {
      const tb = e.target.closest('.cb-tb [data-cmd]'); if (tb) { toolbar(tb); return; }
      const el = e.target.closest('[data-a]'); if (!el || !root.contains(el)) return;
      if (el.matches('input[type="checkbox"]')) return; /* handled on change */
      if (el.tagName === 'A' && el.dataset.a === 'att-link') return;
      if (el.tagName === 'A') e.preventDefault();
      rootAction(el, e);
    });
    root.addEventListener('change', e => {
      const el = e.target;
      if (el.matches('input[type="checkbox"][data-a]')) { rootAction(el, e); return; }
      if (el.matches('[data-cf]')) {
        const c = CB.card(); const f = D.customFields[+el.dataset.cf]; const k = cfKey(f);
        c.x.cf[k] = el.type === 'checkbox' ? el.checked : el.value;
        CB.log(c, 'actCF', { x: f.key ? { k: f.key } : f.name }); CB.changed({ focus: el.dataset.k });
      }
    });
    root.addEventListener('mousedown', e => {
      if (e.target.closest('.cb-tb [data-cmd]')) e.preventDefault(); /* keep the caret in the editor */
      if (e.target === root) { if (performance.now() - Pop.closedAt < 80 || Pop.cur) return; CB.close(); }
    });
    root.addEventListener('pointerdown', e => {
      /* clicking outside an open, empty comment editor folds it back to "Write a comment…" */
      if (ui.composing && !e.target.closest('.cb-compose') && !e.target.closest('.pop') && !e.target.closest('.cb-mentions')) {
        const ce = root.querySelector('[data-ce="comment"]'); const txt = ce ? ce.textContent.trim() : '';
        if (!txt) { ui.composing = false; ui.commentDraft = ''; hideMentions(); setTimeout(() => CB.render(), 0); }
      }
    });
    root.addEventListener('input', e => {
      const el = e.target;
      if (el.id === 'cb-title') { autosize(el); return; }
      if (el.matches('[data-ci-text]')) { ui.itemDraft = el.value; autosize(el); return; }
      if (el.matches('[data-add-text]')) { ui.addDraft = el.value; autosize(el); return; }
      if (el.matches('.cb-ce')) {
        const kind = el.dataset.ce;
        if (kind === 'desc') ui.descDraft = el.innerHTML; else if (kind === 'comment') ui.commentDraft = el.innerHTML; else if (kind === 'edit') ui.editDraft = el.innerHTML;
        if (kind === 'comment') { const b = root.querySelector('[data-a="comment-save"]'); if (b) b.disabled = !(el.textContent.trim()); }
        checkMention(el); updateTB(el);
      }
    });
    root.addEventListener('keyup', e => { if (e.target.matches('.cb-ce') && /Arrow|Home|End/.test(e.key)) { updateTB(e.target); checkMention(e.target); } });
    root.addEventListener('mouseup', e => { if (e.target.closest && e.target.closest('.cb-ce')) updateTB(e.target.closest('.cb-ce')); });
    root.addEventListener('focusout', e => {
      const el = e.target;
      if (el.id === 'cb-title') {
        const c = CB.card(); if (!c) return; const v = el.value.trim().replace(/\s*\n\s*/g, ' ');
        if (v && v !== c.name) { c.name = v; Board.render(); const s = root.querySelector('#cb-sticky .ttl'); if (s) s.textContent = v; document.title = `${v} · ${D.board.name}`; }
        else el.value = c.name;
      }
    });
    root.addEventListener('keydown', e => {
      const el = e.target;
      if (el.id === 'cb-title') {
        if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const c = CB.card(); el.value = c.name; el.blur(); }
        return;
      }
      if (M && el === M.ce) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); M.active = (M.active + (e.key === 'ArrowDown' ? 1 : -1) + M.list.length) % M.list.length; const r = getSelection().rangeCount ? getSelection().getRangeAt(0) : M.range; showMentions(el, M.query, r); return; }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(M.active); return; }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideMentions(); return; }
      }
      if (el.matches('.cb-ce')) {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); const k = el.dataset.ce; const b = root.querySelector(k === 'desc' ? '[data-a="desc-save"]' : k === 'comment' ? '[data-a="comment-save"]' : '[data-a="edit-save"]'); if (b && !b.disabled) b.click(); return; }
        if ((e.ctrlKey || e.metaKey) && (e.key === 'b' || e.key === 'i')) { e.preventDefault(); saveRange(el); CB.exec(el, e.key === 'b' ? 'bold' : 'italic'); return; }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const k = el.dataset.ce;
          if (k === 'desc') rootAction(root.querySelector('[data-a="desc-cancel"]'));
          else if (k === 'edit') rootAction(root.querySelector('[data-a="edit-cancel"]'));
          else if (!el.textContent.trim()) { ui.composing = false; ui.commentDraft = ''; CB.render({ focus: 'compose' }); }
          else el.blur();
        }
        return;
      }
      if (el.matches('[data-ci-text]')) {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveItemEdit(CB.card()); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); rootAction(root.querySelector('[data-a="ci-cancel"]')); }
        return;
      }
      if (el.matches('[data-add-text]')) {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addItem(CB.card(), ui.addItem); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); rootAction(root.querySelector('[data-a="ci-add-cancel"]')); }
        return;
      }
      if (el.matches('[data-cl-title]')) {
        if (e.key === 'Enter') { e.preventDefault(); root.querySelector('[data-a="cl-title-save"]').click(); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); root.querySelector('[data-a="cl-title-cancel"]').click(); }
        return;
      }
      /* keep Tab inside the open card */
      if (e.key === 'Tab') {
        const f = [...root.querySelectorAll('button, input, select, textarea, a[href], [contenteditable="true"], [tabindex="0"]')].filter(z => !z.disabled && z.offsetParent && z.tabIndex >= 0);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    });
    root.addEventListener('scroll', e => { if (e.target.classList && e.target.classList.contains('cb-main')) onMainScroll(); hideMentions(); }, true);
  }

  /* Escape: viewer → mentions → card (popovers and dialogs are closed first by the shell) */
  const prevEsc = GW.onEscape;
  GW.onEscape = function () {
    if (VW) { closeViewer(); return true; }
    if (M) { hideMentions(); return true; }
    if (CB.isOpen()) { CB.close(); return true; }
    return prevEsc ? prevEsc() : false;
  };
  /* card-back shortcuts; the board's own shortcuts stay off while the card is open */
  document.addEventListener('keydown', e => {
    if (!CB.isOpen() || e.key === 'Escape' || e.key === 'Tab') return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (Pop.cur || GW.dialog.cur || VW || (e.target.closest && e.target.closest('.pop, .blanket, .cb-viewer'))) return;
    e.stopImmediatePropagation(); /* the board's own shortcuts stay off behind the open card */
    const root = document.getElementById('cb-root'); const q = s => root.querySelector(s);
    const k = e.key.toLowerCase();
    if (k === 'm') { e.preventDefault(); const b = q('[data-a="members"][data-k="members"]'); b && b.click(); }
    else if (k === 'l') { e.preventDefault(); const b = q('[data-k="lab-add"]') || q('[data-k="add"]'); if (b) { if (b.dataset.k === 'add') { b.click(); } else b.click(); } }
    else if (k === 'd') { e.preventDefault(); const b = q('[data-k="dates"]'); if (b) b.click(); else { const c = CB.card(); CB.pop(q('[data-k="add"]'), P.cbDates(c, { mode: 'card' })); } }
    else if (k === 'w') { e.preventDefault(); const c = CB.card(); c.watch = !c.watch; GW.flag(t(c.watch ? 'watchOn' : 'watchOff')); CB.changed(); }
    else if (k === 'c') { e.preventDefault(); P.cbArchive(CB.card()); }
  }, true);

  /* ───────── board on the card pages: cards open the card back in place ───────── */
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('#lists a.card-name, .search-drop a.sr, .nf-card');
    if (!a || !a.href || !/[?&]card=/.test(a.href)) return;
    const id = new URL(a.href, location.href).searchParams.get('card');
    if (!locate(id)) return;
    e.preventDefault(); GW.Pop.close(true); CB.open(id);
  });

  /* ───────── boot for b/ pages ───────── */
  CB.boot = function (opts) {
    opts = opts || {};
    const params = new URLSearchParams(location.search);
    const id = params.get('card') || RICH;
    GW.boot({
      setup: function () {
        const m = GW.member('st'); if (m && m.name === 'ST') { m.name = 'Said Tantawy'; m.user = 'saidtantawy'; }
        const rich = Board.findCard(RICH); if (rich) { seedRich(rich.card); CB.sync(rich.card); }
        const pre = location.hash.replace('#', '');
        if (pre === 'narrow') document.documentElement.classList.add('force-narrow');
        if (opts.setup) opts.setup(GW, CB);
        Board.render();
      },
      routes: Object.assign({}, opts.routes || {}, {}),
      open: ''
    });
    /* the card opens before the route runs (routes are deferred 60 ms by GW.boot) */
    setTimeout(() => {
      CB.open(locate(id) ? id : RICH);
      const route = location.hash.replace('#', '');
      if (opts.cardRoutes && opts.cardRoutes[route]) opts.cardRoutes[route](GW, CB);
      else if (opts.cardRoutes && opts.cardRoutes['']) opts.cardRoutes[''](GW, CB);
    }, 0);
  };
  /* language switch re-renders the card too */
  const baseRerender = GW.rerenderAll;
  GW.rerenderAll = function () { baseRerender(); if (CB.isOpen()) CB.render(); };
  GW.renderSwitches && 0;
})();
