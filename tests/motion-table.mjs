// Every part of the product that moves (#127), drawn on its own from the markup the product gives it (#271: no longer
// compared with the frozen design reference; a screen's match with the design is a delivery check, design/COMPARE.md).
// tests/components/motion.test.tsx holds each part still under reduced motion and, for a pressable part, at its scale
// while held; tests/frame.spec.ts lets a button on the shell move only when it is one of these parts.

/**
 * `built` is the part's selector in `file`. `html` is the part as the product draws it (its tag and the attributes rules
 * read) inside the ancestors `built` names, so the part is the one element `built` matches. `held` is the part's scale
 * while a person holds it down, 1 for a part that does not move (#128); a row without it is not pressed.
 * @typedef {{ built: string, file: string, html: string, held?: 0.96 | 0.985 | 0.94 | 1 }} MotionRow
 */

// The widths and languages each part is held still at under reduced motion.
export const languages = ['en', 'ar'];
export const widths = [1440, 390];

/** @type {MotionRow[]} */
export const motionTable = [
  // Every page beside the sidebar fades in when it opens (#135), as the reference's view does (setView); the sidebar does not.
  { built: '.gw .app-content.view-enter > :not(.convo-page)', file: 'app/shell.css', html: '<div class="gw"><div class="shell"><div class="app-content view-enter"><main class="log-page"></main></div></div></div>' },
  // On a chat page the chat fades and the details panel beside it does not (#135): the reference's #details sits outside the view.
  { built: '.gw .app-content.view-enter > .convo-page .convo > :not(.details, .dp-scrim)', file: 'app/shell.css', html: '<div class="gw"><div class="app-content view-enter"><main class="convo-page"><div class="convo"><div class="chat"></div><aside class="details"></aside></div></main></div></div>' },
  // The Conversation: message times show on hover; the drawer and the details panel slide.
  { built: '.gw .sender__time', file: 'app/shell.css', html: '<div class="gw"><time class="sender__time"></time></div>' },
  { built: '.gw .bubble__time', file: 'app/shell.css', html: '<div class="gw"><time class="bubble__time"></time></div>' },
  { built: '.gw .sidebar', file: 'app/shell.css', html: '<div class="gw"><aside class="sidebar"></aside></div>' },
  { built: '.gw .details', file: 'app/shell.css', html: '<div class="gw"><aside class="details"></aside></div>' },
  { built: '.gw .try-one__btn', file: 'app/shell.css', html: '<div class="gw"><button type="button" class="try-one__btn"></button></div>' },
  { built: '.gw .suggest button', file: 'app/shell.css', html: '<div class="gw"><div class="suggest"><button type="button"></button></div></div>' },
  // A card an Agent's reply carries rises in when it arrives while the Conversation is open (#136).
  { built: '.gw .reply-card.card-in', file: 'app/shell.css', html: '<div class="gw"><div class="reply-card card-in" role="group"></div></div>' },
  // A question's choice gives under a press and its letter lights up under the pointer; once answered on the open page,
  // the card settles and the check draws (#138). The chosen letter's pop also carries the letter's own colour change, so
  // tests/components/question-card.test.tsx reads it on the answered card.
  { built: '.gw .opt', file: 'app/shell.css', html: '<div class="gw"><div class="reply-card reply-card--question" role="group"><div class="qcard__opts"><button type="button" class="opt">Students</button></div></div></div>', held: 0.985 },
  { built: '.gw .opt__key', file: 'app/shell.css', html: '<div class="gw"><div class="reply-card reply-card--question" role="group"><div class="qcard__opts"><button type="button" class="opt"><span class="opt__key">A</span></button></div></div></div>' },
  { built: '.gw .reply-card.is-just', file: 'app/shell.css', html: '<div class="gw"><div class="reply-card reply-card--question is-resolved is-just" role="group"></div></div>' },
  { built: '.gw .reply-card.is-just .opt__check path', file: 'app/shell.css', html: '<div class="gw"><div class="reply-card reply-card--question is-resolved is-just" role="group"><div class="qcard__opts"><div class="opt is-chosen"><svg class="gw-icon opt__check"><path></path></svg></div></div></div></div>' },
  // A request to allow an action (#163): it rises in when it arrives while the chat is open, its buttons give under a
  // press, and once decided on the open page the card settles and the outcome's check draws.
  { built: '.gw .reply-card.card-in', file: 'app/shell.css', html: '<div class="gw"><div class="reply-card reply-card--permission card-in" role="group"></div></div>' },
  { built: '.gw .btn', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="reply-card reply-card--permission" role="group"><div class="card__actions"><button type="button" class="btn btn--secondary">Deny</button></div></div></div></div>', held: 0.96 },
  { built: '.gw .btn', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="reply-card reply-card--permission" role="group"><div class="card__actions"><button type="button" class="btn btn--primary">Allow once</button></div></div></div></div>', held: 0.96 },
  { built: '.gw .reply-card.is-just', file: 'app/shell.css', html: '<div class="gw"><div class="reply-card reply-card--permission is-resolved is-just" role="group"></div></div>' },
  { built: '.gw .reply-card.is-just .card__outcome .gw-icon path', file: 'app/shell.css', html: '<div class="gw"><div class="reply-card reply-card--permission is-resolved is-just" role="group"><div class="card__outcome"><svg class="gw-icon"><path></path></svg></div></div></div>' },
  // A reply's steps (#141): the toggle gives under a press and its chevron turns; opened, the steps rise one after another
  // and each check draws itself.
  { built: '.gw .steps__toggle', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="steps"><button type="button" class="steps__toggle" aria-expanded="false">Used 4 tools</button></div></div></div>', held: 0.985 },
  { built: '.gw .steps__toggle .chev', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="steps"><button type="button" class="steps__toggle" aria-expanded="true"><svg class="gw-icon chev"></svg></button></div></div></div>' },
  { built: '.gw .steps__list.is-just .step', file: 'app/shell.css', html: '<div class="gw"><div class="steps"><ol class="steps__list is-just"><li class="step step--done" style="--i:2"></li></ol></div></div>' },
  { built: '.gw .steps__list.is-just .step__ck path', file: 'app/shell.css', html: '<div class="gw"><div class="steps"><ol class="steps__list is-just"><li class="step step--done" style="--i:2"><span class="step__state"><svg class="gw-icon step__ck"><path></path></svg></span></li></ol></div></div>' },
  // The dialog (the ready-made gallery): its entrance, its leave and its search field.
  { built: '.gw.modal', file: 'app/shell.css', html: '<div role="dialog" class="gw modal" data-state="open"></div>' },
  { built: '.gw.modal[data-state="closed"]', file: 'app/shell.css', html: '<div role="dialog" class="gw modal" data-state="closed"></div>' },
  // The gallery keeps its scrim and waits for its leave before the page moves (#130).
  { built: '.gw.modal.is-closing', file: 'app/shell.css', html: '<div role="dialog" class="gw modal is-closing" data-state="open"></div>' },
  { built: '.gw .tpl-search input', file: 'app/shell.css', html: '<div class="gw"><label class="tpl-search"><input type="search"></label></div>' },
  // Fields: the reason an Owner gives for a no, the settings fields and the Activity log's filters.
  // A row that opens in place turns its chevron (#4465).
  { built: '.gw .row-open__chev > *', file: 'app/shell/details.css', html: '<main class="gw content sov-root"><div class="sov"><button type="button" class="row-open" aria-expanded="true"><span class="row-open__chev"><svg class="sov-icon"></svg></span></button></div></main>' },
  { built: '.gw .sov .set-input', file: 'app/settings.css', html: '<main class="gw content sov-root"><div class="sov"><input class="set-input" type="text"></div></main>' },
  { built: '.gw :is(.log-page, .numbers-page, .sheet) .set-input', file: 'app/log.css', html: '<div class="gw"><main class="log-page"><select class="set-input"></select></main></div>' },
  // The board: a column lights up under a carried card; an item waiting on the reader.
  { built: '.gw .board-view .col', file: 'app/board.css', html: '<div class="gw"><div class="board-view"><section class="col"></section></div></div>' },
  { built: '.gw .board-view .mcard', file: 'app/board.css', html: '<div class="gw"><div class="board-view"><a class="mcard" href="#"></a></div></div>' },
  // A chat's Card on the board (#144): the corner pill eases its colours and gives under a press.
  { built: '.gw .corner-pill', file: 'app/shell.css', html: '<div class="gw"><div class="chat__corner"><a class="corner-pill" href="#"></a></div></div>', held: 0.96 },
  // A Card that just started waiting on the reader shakes its badge once (#146). Its chat's pill shakes with the same
  // rule, which also carries the pill's own colours and press.
  { built: '.gw .kcard .badge--wait.is-new', file: 'app/board.css', html: '<div class="gw"><div class="board-view"><div class="kcard"><span class="badge badge--wait is-new">Waiting on you</span></div></div></div>' },
  // The board as built (#131): a Card eases its colours and lift and gives under a press; a bar slides when its figure
  // changes and grows in when the board opens; the sidebar's count pops when more waits on the reader. The carried
  // Card's lean, fly-back and landing are set from the page, and the bar's growth on open also carries the bar's own
  // transition, which a row drawn on its own cannot show: tests/board-motion.spec.ts reads them.
  { built: '.gw .board-view .kcard', file: 'app/board.css', html: '<div class="gw"><div class="board-view"><div class="kcard card"></div></div></div>', held: 0.985 },
  { built: '.gw .kcard .bar__fill', file: 'app/board.css', html: '<div class="gw"><div class="board-view"><div class="kcard card"><span class="bar"><span class="bar__fill"></span></span></div></div></div>' },
  { built: '.gw .sb-count.is-pop', file: 'app/shell.css', html: '<div class="gw"><aside class="sidebar"><div class="sb-row"><a class="sb-count is-pop" href="#"><span class="sb-count__n">2</span></a></div></aside></div>' },
  { built: '.gw .rail-badge.is-pop', file: 'app/shell/frame.css', html: '<div class="gw"><nav class="shell-rail"><a class="rail-item" href="#"><span class="rail-badge is-pop">2</span></a></nav></div>' },
  // Everything a person can press fades and gives under the finger (#128), wherever it is drawn. The sidebar:
  { built: '.gw .circle-btn', file: 'app/shell.css', html: '<div class="gw"><aside class="sidebar"><div class="sb-icons"><a class="circle-btn" href="#" aria-label="New chat"></a></div></aside></div>', held: 0.96 },
  { built: '.gw .sb-item', file: 'app/shell.css', html: '<div class="gw"><aside class="sidebar"><div class="sb-row"><a class="sb-item" href="#">Board</a></div></aside></div>', held: 0.985 },
  { built: '.gw .sb-item', file: 'app/shell.css', html: '<div class="gw"><aside class="sidebar"><div class="sb-foot"><button type="button" class="sb-item sb-apps" aria-disabled="true">Connect apps</button></div></aside></div>', held: 1 },
  { built: '.gw .agent-tile', file: 'app/shell.css', html: '<div class="gw"><aside class="sidebar"><ul class="agent-grid"><li><a class="agent-tile" href="#">Lead</a></li></ul></aside></div>', held: 0.96 },
  // A tile that arrives in the grid during a visit flashes a ring once (#134): tests/components/agent-grid.test.tsx.
  // The row and the tile that are current fade to their fill as any other row does (#135).
  { built: '.gw .sb-item', file: 'app/shell.css', html: '<div class="gw"><aside class="sidebar"><div class="sb-row"><a class="sb-item" href="#" aria-current="page">Board</a></div></aside></div>', held: 0.985 },
  { built: '.gw .agent-tile', file: 'app/shell.css', html: '<div class="gw"><aside class="sidebar"><ul class="agent-grid"><li><a class="agent-tile" href="#" aria-current="true">Lead</a></li></ul></aside></div>', held: 0.96 },
  { built: '.gw .sb-add', file: 'app/shell.css', html: '<div class="gw"><aside class="sidebar"><div class="sb-label-row"><button type="button" class="sb-add" aria-label="New channel"></button></div></aside></div>' },
  { built: '.gw .me', file: 'app/shell.css', html: '<div class="gw"><aside class="sidebar"><div class="sb-foot"><a class="me" href="#profile">Omar</a></div></aside></div>' },
  { built: '.gw .menu__item', file: 'app/shell.css', html: '<div class="gw"><aside class="sidebar"><nav class="sb-scroll"></nav><div class="sb-foot"><div class="menu" role="menu"><button type="button" class="menu__item" role="menuitemradio" aria-checked="false">Dark</button></div></div></aside></div>', held: 0.985 },
  { built: '.gw .menu__item', file: 'app/shell.css', html: '<div class="gw"><aside class="sidebar"><nav class="sb-scroll"></nav><div class="sb-foot"><div class="menu" role="menu"><button type="button" class="menu__item" role="menuitemradio" aria-checked="false" disabled>Dark</button></div></div></aside></div>', held: 1 },
  { built: '.gw .menu__item', file: 'app/shell.css', html: '<div class="gw"><aside class="sidebar"><nav class="sb-scroll"></nav><div class="sb-foot"><div class="menu" role="menu"><button type="button" class="menu__item" role="menuitem" aria-disabled="true">Connect apps</button></div></div></aside></div>', held: 1 },
  // The chat: its title pill, the composer's buttons (the microphone drawn "Soon" today), the send arrow, a reply's buttons and links.
  { built: '.gw .head-pill', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="chat__top"><button type="button" class="head-pill">Lead</button></div></div></div>', held: 0.96 },
  { built: '.gw .composer__btn', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="composer"><button type="button" class="composer__btn" aria-label="More"></button></div></div></div>', held: 0.96 },
  { built: '.gw .composer__btn', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="composer"><button type="button" class="composer__btn" aria-disabled="true" aria-label="More · Soon"></button></div></div></div>', held: 1 },
  // The "+" menu rises over the composer, and the "+" turns to a cross while it is open (#153).
  { built: '.gw .menu', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="composer"><div class="menu" role="menu" aria-label="More"></div></div></div></div>' },
  // The composer's border darkens as its field takes the focus (#129).
  { built: '.gw .composer', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="composer-area"><div class="composer"></div></div></div></div>' },
  { built: '.gw .composer__btn .gw-icon', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="composer"><button type="button" class="composer__btn" aria-expanded="true" aria-label="More"><svg class="gw-icon"></svg></button></div></div></div>' },
  { built: '.gw .composer__send', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="composer"><button type="button" class="composer__send" aria-label="Send"></button></div></div></div>', held: 0.94 },
  { built: '.gw .composer__send', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="composer"><button type="button" class="composer__send" aria-label="Send" disabled></button></div></div></div>', held: 1 },
  { built: '.gw .btn', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="ac-card"><div class="ac-actions"><button type="button" class="btn btn--primary">Yes</button></div></div></div></div>', held: 0.96 },
  { built: '.gw .link-btn', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="new-hint"><a class="link-btn new-hint__alt" href="#">Ready-made</a></div></div></div>', held: 0.985 },
  // The details panel: its round buttons, a row that opens a Card, a plain row, a text button; a channel's.
  { built: '.gw .circle-btn', file: 'app/shell.css', html: '<div class="gw"><aside class="details"><div class="dp-top"><button type="button" class="circle-btn" aria-label="Close"></button></div></aside></div>', held: 0.96 },
  { built: '.gw .panel-row', file: 'app/shell.css', html: '<div class="gw"><aside class="details"><ul class="panel-card"><a class="panel-row" href="#">A task</a></ul></aside></div>', held: 0.985 },
  { built: '.gw .panel-row', file: 'app/shell.css', html: '<div class="gw"><aside class="details"><ul class="panel-card"><li class="panel-row">A file</li></ul></aside></div>', held: 1 },
  { built: '.gw .link-btn', file: 'app/shell.css', html: '<div class="gw"><aside class="details"><div class="dp-label"><a class="link-btn" href="#">All</a></div></aside></div>', held: 0.985 },
  // The ready-made gallery.
  { built: '.gw .circle-btn', file: 'app/shell.css', html: '<div role="dialog" class="gw modal" data-state="open"><div class="modal__head"><button type="button" class="circle-btn" aria-label="Close"></button></div></div>', held: 0.96 },
  { built: '.gw .chip', file: 'app/shell.css', html: '<div role="dialog" class="gw modal" data-state="open"><div class="tpl-cats"><button type="button" class="chip" aria-pressed="false">Posts</button></div></div>', held: 0.96 },
  { built: '.gw .btn', file: 'app/shell.css', html: '<div role="dialog" class="gw modal" data-state="open"><div class="modal__foot"><button type="button" class="btn btn--secondary">Describe it</button></div></div>', held: 0.96 },
  // The board: its buttons, chips, the column pager (disabled at the first column) and the card detail's buttons.
  { built: '.gw .btn', file: 'app/board.css', html: '<div class="gw"><div class="board-view"><button class="btn btn--primary btn--sm">New card</button></div></div>', held: 0.96 },
  { built: '.gw .chip', file: 'app/board.css', html: '<div class="gw"><div class="board-view"><div class="od-rail"><button type="button" class="chip chip--plain" aria-pressed="true">All</button></div></div></div>', held: 0.96 },
  { built: '.gw .circle-btn', file: 'app/board.css', html: '<div class="gw"><div class="board-view"><div class="board-nav"><button type="button" class="circle-btn" aria-label="Next columns"></button></div></div></div>', held: 0.96 },
  { built: '.gw .circle-btn', file: 'app/board.css', html: '<div class="gw"><div class="board-view"><div class="board-nav"><button type="button" class="circle-btn" aria-label="Previous columns" disabled></button></div></div></div>', held: 1 },
  { built: '.gw .link-btn', file: 'app/board.css', html: '<div class="gw"><div class="card-detail"><div class="lg-meta"><button type="button" class="link-btn">Edit</button></div></div></div>', held: 0.985 },
  { built: '.gw .btn', file: 'app/board.css', html: '<div class="gw"><div class="card-detail"><div class="lg-edit"><button type="button" class="btn btn--primary">Save</button></div></div></div>', held: 0.96 },
  // The Settings page (#3812: a page of the frame).
  { built: '.gw .sb-item', file: 'app/settings.css', html: '<main class="gw content sov-root"><div class="sov"><nav class="sov-nav"><a class="sb-item sov-nav__i" href="#">Members</a></nav></div></main>', held: 0.985 },
  { built: '.gw .circle-btn', file: 'app/settings.css', html: '<main class="gw content sov-root"><div class="sov"><button type="button" class="circle-btn" aria-label="Remove"></button></div></main>', held: 0.96 },
  { built: '.gw .btn', file: 'app/settings.css', html: '<main class="gw content sov-root"><div class="sov"><button type="button" class="btn btn--secondary btn--sm">Change</button></div></main>', held: 0.96 },
  { built: '.gw .btn', file: 'app/settings.css', html: '<main class="gw content sov-root"><div class="sov"><button type="submit" class="btn btn--primary btn--sm" disabled>Save</button></div></main>', held: 1 },
  { built: '.gw .chip', file: 'app/settings.css', html: '<main class="gw content sov-root"><div class="sov"><div class="od-rail"><a class="chip" href="#">Voice</a></div></div></main>', held: 0.96 },
  { built: '.gw .link-btn', file: 'app/settings.css', html: '<main class="gw content sov-root"><div class="sov"><button type="button" class="link-btn rl-remove">Remove</button></div></main>', held: 0.985 },
  { built: '.gw .panel-row', file: 'app/settings.css', html: '<main class="gw content sov-root"><div class="sov"><ul class="panel-card"><a class="panel-row sov-ag" href="#">Lead</a></ul></div></main>', held: 0.985 },
  { built: '.gw .panel-row', file: 'app/settings.css', html: '<main class="gw content sov-root"><div class="sov"><ul class="panel-card"><button type="button" class="panel-row">Arabic</button></ul></div></main>', held: 0.985 },
  { built: '.gw .panel-row', file: 'app/settings.css', html: '<main class="gw content sov-root"><div class="sov"><ul class="panel-card"><li class="panel-row">Owner</li></ul></div></main>', held: 1 },
  // An Agent page's save bar rises in when the draft starts to differ, and flashes when a way out is tried (#161).
  { built: '.gw .sov .dp-savebar', file: 'app/settings.css', html: '<main class="gw content sov-root"><div class="sov"><div class="dp-savebar sov-savebar" role="region"></div></div></main>' },
  { built: '.gw .sov .dp-savebar.is-flash', file: 'app/settings.css', html: '<main class="gw content sov-root"><div class="sov"><div class="dp-savebar sov-savebar is-flash" role="region"></div></div></main>' },
  // The one search box (#1476): it rises in over its scrim, a full sheet on a phone, and a row is pressed.
  { built: '.gw.pal[open]', file: 'app/command-search.css', html: '<dialog class="gw pal" open aria-label="Search"></dialog>' },
  { built: '.gw.pal .pal__item', file: 'app/command-search.css', html: '<dialog class="gw pal" open aria-label="Search"><div role="listbox"><div role="option" aria-selected="false" class="pal__item">Home</div></div></dialog>', held: 0.985 },
  // First run.
  { built: '.gw .btn', file: 'app/first-run-choice.css', html: '<div class="gw"><div class="fr" role="dialog"><div class="fr__actions"><button type="submit" class="btn btn--primary">Open</button></div></div></div>', held: 0.96 },
  { built: '.gw .btn', file: 'app/first-run-choice.css', html: '<div class="gw"><div class="fr" role="dialog"><div class="fr__actions"><button type="submit" class="btn btn--primary" disabled>Open</button></div></div></div>', held: 1 },
  // The Activity log and Numbers (whose buttons are app/log.css's).
  { built: '.gw .btn', file: 'app/log.css', html: '<div class="gw"><main class="log-page"><a class="btn btn--secondary btn--sm" href="#">Older</a></main></div>', held: 0.96 },
  { built: '.gw .link-btn', file: 'app/log.css', html: '<div class="gw"><main class="log-page"><a class="link-btn lg-card" href="#">A card</a></main></div>', held: 0.985 },
  { built: '.gw .btn', file: 'app/log.css', html: '<div class="gw"><main class="numbers-page"><a class="btn btn--secondary btn--sm" href="#">Activity log</a></main></div>', held: 0.96 },
  { built: '.gw .panel-row', file: 'app/numbers.css', html: '<div class="gw"><main class="numbers-page"><div class="panel-card"><a class="panel-row" href="#">Lead</a></div></main></div>', held: 0.985 },
  // The toast rises in and leaves upward (#157).
  { built: '.gw .toast', file: 'app/toast.css', html: '<div class="gw toast-host" role="status"><div class="toast"></div></div>' },
  { built: '.gw .toast.is-leaving', file: 'app/toast.css', html: '<div class="gw toast-host" role="status"><div class="toast is-leaving"></div></div>' },
  // Update now's progress bar (#3098): a measured bar grows to its share, and one with no known total moves a band along it.
  { built: '.gw .update-bar__fill', file: 'app/update-progress.css', html: '<div class="gw"><div class="update-bar" role="progressbar"><span class="update-bar__fill"></span></div></div>' },
  { built: '.gw .update-bar.is-unknown .update-bar__fill', file: 'app/update-progress.css', html: '<div class="gw"><div class="update-bar is-unknown" role="progressbar"><span class="update-bar__fill"></span></div></div>' },
  // The product's one on/off switch (#3160, app/switch.css): its track fades and its thumb travels on the spring, in
  // Settings, the Team dialog, an Agent's details and card, the Apps sheet and the Skills page. The rows keep each
  // surface's own stylesheet, so a rule there cannot still the switch unseen. A row may name a part's ::before or ::after;
  // tests/components/motion.test.tsx reads that pseudo-element of the part.
  { built: '.gw .switch[role="switch"]', file: 'app/settings.css', html: '<div class="gw"><div class="sov" role="dialog"><button type="button" class="switch" role="switch" aria-checked="false"></button></div></div>' },
  { built: '.gw .switch[role="switch"]::after', file: 'app/settings.css', html: '<div class="gw"><div class="sov"><button type="button" class="switch" role="switch" aria-checked="false"></button></div></div>' },
  { built: '.gw .switch[role="switch"]', file: 'app/skills-page.css', html: '<div class="gw"><div class="sk-page"><button type="button" class="switch" role="switch" aria-checked="false"></button></div></div>' },
  { built: '.gw .switch[role="switch"]::after', file: 'app/skills-page.css', html: '<div class="gw"><div class="sk-page"><button type="button" class="switch" role="switch" aria-checked="true"></button></div></div>' },
  // The Skills page (#2039): an Agent chip fades its colour.
  { built: '.gw .sk-chip', file: 'app/skills-page.css', html: '<div class="gw"><div class="sk-page"><button type="button" class="sk-chip" aria-pressed="false"></button></div></div>' },
  // First run fades in and leaves once answered (#130), its column rises, its choices answer the pointer.
  { built: '.gw .fr', file: 'app/first-run-choice.css', html: '<div class="gw"><div class="fr" role="dialog"></div></div>' },
  { built: '.gw .fr.is-closing', file: 'app/first-run-choice.css', html: '<div class="gw"><div class="fr is-closing" role="dialog"></div></div>' },
  { built: '.gw .fr__col > *', file: 'app/first-run-choice.css', html: '<div class="gw"><form class="fr__col"><div class="fr__head"></div></form></div>' },
  { built: '.gw .cr-kind', file: 'app/first-run-choice.css', html: '<div class="gw"><label class="cr-kind fr-choice"></label></div>' },
  // An Agent's face, the orb (#697, app/face.css): it lifts on a tile's, the chat head's or the strip's hover, its posture eases between
  // states, it breathes as its temperament does, its glow, inner light, swirl and veil fade with its
  // expression, its highlight and eyes ease toward the pointer and its eyes open, close and smile. The dot of an Agent at
  // work sends a ring, a ::after.
  { built: '.gw .face', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis"></span></div>' },
  { built: '.gw .f-pose', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-temperament="calm" data-state="idle"><span class="f-pose"></span></span></div>' },
  { built: '.gw .f-breath', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-temperament="calm" data-state="idle"><span class="f-breath"></span></span></div>' },
  { built: '.gw .face[data-temperament="energetic"] .f-breath', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-temperament="energetic"><span class="f-breath"></span></span></div>' },
  { built: '.gw .f-glow', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-temperament="calm" data-state="idle"><i class="f-glow"></i></span></div>' },
  { built: '.gw .f-core', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-temperament="calm" data-state="idle"><i class="l f-core"></i></span></div>' },
  { built: '.gw .f-swirl', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-temperament="calm" data-state="idle"><i class="l f-swirl"></i></span></div>' },
  { built: '.gw .f-veil', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-temperament="calm" data-state="idle"><i class="l f-veil"></i></span></div>' },
  { built: '.gw .f-specs', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-temperament="calm" data-state="idle"><span class="f-specs"></span></span></div>' },
  { built: '.gw .f-eyes', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-temperament="calm" data-state="idle"><span class="f-eyes"></span></span></div>' },
  { built: '.gw .e-open', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-temperament="calm" data-state="idle"><span class="f-eye"><i class="e-open"></i></span></span></div>' },
  { built: '.gw .e-arc path', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-temperament="calm" data-state="idle"><span class="f-eye"><svg class="e-arc"><path class="e-happy"></path></svg></span></span></div>' },
  { built: '.gw .face[data-state="thinking"] .f-gaze', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-state="thinking"><span class="f-gaze"></span></span></div>' },
  { built: '.gw .face[data-state="working"] .f-glow', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-state="working"><i class="f-glow"></i></span></div>' },
  { built: '.gw .face[data-state="waiting"] .f-pose', file: 'app/face.css', html: '<div class="gw"><span class="face face--live is-vis" data-state="waiting"><span class="f-pose"></span></span></div>' },
  { built: '.gw .dot--working::after', file: 'app/face.css', html: '<div class="gw"><span class="fw"><span class="dot dot--working"></span></span></div>' },
  // The conversation (#132): a message or a line that arrives while the chat is open rises in, so does the card for an
  // Agent Lead just made; the working line's words breathe; on send the arrow's copy flies off, and the button's new
  // icon pops in when it turns between send and stop.
  // Moving inside a long Conversation (#1480): the kept prompt and Scroll to bottom rise in and give under a press, the
  // rail's card fades in and its marks grow, the phone's sheet of prompts rises with its rows giving under a press, and
  // the prompt a jump lands on rings once.
  { built: '.gw .kept', file: 'app/conversation.css', html: '<div class="gw"><div class="transcript-pane"><div class="kept-wrap"><button type="button" class="kept">You</button></div></div></div>', held: 0.96 },
  { built: '.gw .tobot', file: 'app/conversation.css', html: '<div class="gw"><div class="transcript-pane" style="height: 200px"><button type="button" class="tobot" aria-label="Scroll to bottom"></button></div></div>', held: 0.96 },
  { built: '.gw .rail__card', file: 'app/conversation.css', html: '<div class="gw"><div class="transcript-pane"><nav class="rail"><span class="rail__card"></span></nav></div></div>' },
  { built: '.gw .rail__m.is-cur .rail__tick', file: 'app/conversation.css', html: '<div class="gw"><nav class="rail"><ol class="rail__list"><li class="rail__i"><button type="button" class="rail__m is-cur"><span class="rail__tick"></span></button></li></ol></nav></div>' },
  { built: '.gw .psheet[open]', file: 'app/conversation.css', html: '<div class="gw"><dialog class="psheet" open></dialog></div>' },
  { built: '.gw .plist__b', file: 'app/conversation.css', html: '<div class="gw"><ol class="plist"><li><button type="button" class="plist__b">Prompt 1</button></li></ol></div>', held: 0.985 },
  { built: '.gw .turn[data-flash] .bubble', file: 'app/conversation.css', html: '<div class="gw"><ol class="turns"><li class="turn turn--user" data-flash=""><div class="bubble bubble--user">Prompt</div></li></ol></div>' },
  { built: '.gw .msg-in', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><ol class="turns"><li class="turn turn--user msg msg-in"></li></ol></div></div>' },
  { built: '.gw .ac-card.card-in', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="ac-card card-in" role="group"></div></div></div>' },
  { built: '.gw.send-fly', file: 'app/shell.css', html: '<span class="gw send-fly" aria-hidden="true"><svg class="gw-icon"></svg></span>' },
  // A reply's Copy and file link (#1474): their colour moves on hover, Copy is pressed in and its tick springs in.
  { built: '.gw :is(.copy, .flink)', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><button type="button" class="copy">Copy</button></div></div>', held: 0.96 },
  { built: '.gw :is(.copy, .flink)', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><a class="flink" href="#">report.md</a></div></div>', held: 1 },
  { built: '.gw .copy.is-done .gw-icon', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><button type="button" class="copy is-done"><svg class="gw-icon"></svg></button></div></div>' },
  // The cards a reply leaves (#1489): a card rises in, and an artifact's "Generating…" line breathes while it is written.
  { built: '.gw .tcard', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><section class="tcard"></section></div></div>' },
  { built: '.gw .tcard .gen', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><section class="tcard"><span class="gen">Generating</span></section></div></div>' },
  // A sub-agent's card (#1488): its Working dot breathes, each Step it relays rises in, and the newest one's caret blinks.
  { built: '.gw .tcard .dot--run', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><section class="tcard"><span class="tag"><span class="dot dot--run"></span>Working</span></section></div></div>' },
  { built: '.gw .relay li', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><section class="tcard"><ol class="relay"><li>read_file</li></ol></section></div></div>' },
  { built: '.gw .relay__caret', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><section class="tcard"><ol class="relay"><li class="is-now">read_file<span class="relay__caret"></span></li></ol></section></div></div>' },
  { built: '.gw .composer__send .gw-icon.is-morph', file: 'app/shell.css', html: '<div class="gw"><div class="chat"><div class="composer"><button type="button" class="composer__send" aria-label="Send"><svg class="gw-icon is-morph"></svg></button></div></div></div>' },
  // The shell (#3701, design-reference-layout): the rail's places and buttons, the top bar's buttons, the search box's
  // button, Lead's button and the dock's Private/Team switch change colour under the pointer on the fast motion token.
  // The Agent strip (#4168, app/shell/frame.css): each face and New agent fade their fill and the "+" colour, and give
  // under a press; a face lifts under the pointer on its own row above (#697).
  { built: '.gw .astrip .aface', file: 'app/shell/frame.css', html: '<div class="gw has-rail"><aside class="astrip" aria-label="Agents"><button type="button" class="aface" aria-label="Lead · Idle"><span class="face face--live is-vis"></span></button></aside></div>', held: 0.96 },
  { built: '.gw .astrip > a', file: 'app/shell/frame.css', html: '<div class="gw has-rail"><aside class="astrip" aria-label="Agents"><a href="#" aria-label="New agent"><svg class="gw-icon"></svg></a></aside></div>', held: 0.96 },
  { built: '.gw .rail-item', file: 'app/shell/frame.css', html: '<div class="gw has-rail"><nav class="shell-rail"><div class="rail-nav"><a class="rail-item" href="#"><span class="rail-well"></span><span class="rail-name">Chats</span></a></div></nav></div>' },
  { built: '.gw .rail-well', file: 'app/shell/frame.css', html: '<div class="gw has-rail"><nav class="shell-rail"><div class="rail-nav"><a class="rail-item" href="#"><span class="rail-well"></span></a></div></nav></div>' },
  { built: '.gw .top-btn', file: 'app/shell/frame.css', html: '<div class="gw has-rail"><header class="shell-top"><button type="button" class="top-btn" aria-label="Back"></button></header></div>' },
  { built: '.gw .top-search', file: 'app/shell/frame.css', html: '<div class="gw has-rail"><header class="shell-top"><div class="top-mid"><button type="button" class="top-search">Search</button></div></header></div>' },
  { built: '.gw .top-lead', file: 'app/shell/frame.css', html: '<div class="gw has-rail"><header class="shell-top"><div class="top-end"><button type="button" class="top-lead">Lead</button></div></header></div>' },
  { built: '.gw .lead-dock', file: 'app/shell/frame.css', html: '<div class="gw has-rail"><aside class="lead-dock"></aside></div>' },
  { built: '.gw .dock-seg button', file: 'app/shell/frame.css', html: '<div class="gw has-rail"><aside class="lead-dock"><div class="dock-head"><div class="dock-seg"><button type="button" aria-pressed="true">Private</button></div></div></aside></div>' },
  { built: '.gw .work-tab', file: 'app/shell/frame.css', html: '<div class="gw has-rail"><div class="frame-head"><nav class="work-tabs"><a class="work-tab" href="#">Kanban</a></nav></div></div>' },
];

