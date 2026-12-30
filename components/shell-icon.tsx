// The reference's line icons (design-reference/app.js, ICONS), drawn the same way: 24px box, 1.75 stroke.
const paths = {
 chat: <path d="M4 5.5h16v10.5H9l-5 4z"/>,
 board: <><rect x="3.5" y="4" width="5" height="16" rx="1.5"/><rect x="10.5" y="4" width="5" height="10" rx="1.5"/><rect x="17.5" y="4" width="3.5" height="13" rx="1.5"/></>,
 chart: <><path d="M4 20h17"/><path d="M6.5 16v-5"/><path d="M11.5 16V6"/><path d="M16.5 16v-8"/></>,
 repeat: <><path d="M17 3l3 3-3 3"/><path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H20"/><path d="M7 21l-3-3 3-3"/><path d="M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H4"/></>,
 history: <><path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4.5V9h4.5"/><path d="M12 8v4.5l3 2"/></>,
 search: <><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></>,
 compose: <><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6"/><path d="M17.5 3.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/></>,
 menu: <path d="M4 7h16M4 12h16M4 17h16"/>,
 sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6L6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4"/></>,
 moon: <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>,
 keyboard: <><rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M8.5 14h7"/></>,
 monitor: <><rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M9 20h6M12 16v4"/></>,
 up: <path d="M7 14l5-5 5 5"/>,
 chevronDown: <path d="M6 9l6 6 6-6"/>,
 // Scroll to bottom, and the phone's list of a Conversation's prompts (#1480; design-reference-conversation: arrowDown, prompts).
 arrowDown: <><path d="M12 5v14"/><path d="M6 13l6 6 6-6"/></>,
 prompts: <><path d="M5.5 4v16"/><path d="M9.5 7h10M9.5 12h7M9.5 17h9"/></>,
 // The reference's arrow, pointing to the start side; the left-to-right interface takes the other one (FLIP).
 arrow: <><path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/></>,
 arrowLtr: <><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></>,
 // A chevron that leads on (a folder that opens, a breadcrumb's separator, "All conversations"), drawn for right-to-left:
 // ShellIcon marks it `gw-fwd`, which app/shell/base.css turns in a left-to-right page, as the reference swaps it (FLIP, #1639).
 chevron: <path d="M15 6l-6 6 6 6"/>,
 download: <><path d="M12 4v11"/><path d="M7 10.5l5 5 5-5"/><path d="M5 20h14"/></>,
 trash: <><path d="M4.5 7h15"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l1 12.5h9l1-12.5"/></>,
 image: <><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="9.5" r="1.75"/><path d="M20.5 15.5l-5-5-9 9"/></>,
 // Chevrons point where reading goes: `back` the other way, `forward` the way on. English swaps them, as the
 // reference does (design-reference/app.js: FLIP).
 forward: <path d="M15 6l-6 6 6 6"/>,
 back: <path d="M9 6l6 6-6 6"/>,
 plus: <path d="M12 5v14M5 12h14"/>,
 slash: <path d="M15 4L9 20"/>,
 send: <><path d="M12 19V5"/><path d="M6 11l6-6 6 6"/></>,
 check: <path d="M5 12.5l4.5 4.5L19 7.5"/>,
 // The approved Copy under a message (design-reference-conversation/6-acting-on-a-message.html, ICONS.copy).
 copy: <><rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/></>,
 gear: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></>,
 eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></>,
 // A project hidden from the list (#1497; design-reference-conversation/9-projects-floating-box.html).
 eyeOff: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/></>,
 plug: <><path d="M9 3.5v4.5M15 3.5v4.5"/><path d="M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0z"/><path d="M12 17v3.5"/></>,
 x: <path d="M6 6l12 12M18 6L6 18"/>,
 clip: <path d="M20.5 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.2-8.2a3.3 3.3 0 0 1 4.7 4.7l-8.2 8.2a1.7 1.7 0 0 1-2.4-2.4l7.6-7.6"/>,
 // The waveform for live voice (design-reference-conversation/4-voice.html `live`, #1481).
 live: <path d="M4.5 10v4M8.25 7.5v9M12 4.5v15M15.75 7.5v9M19.5 10v4"/>,
 mic: <><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/></>,
 // A live voice conversation muted, and its thinking sound (design-reference-conversation/4-voice.html micOff, note; #1496).
 micOff: <><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/><path d="M4 4l16 16"/></>,
 // The wake word's ear in the Conversation's head, on and off, and its pause (design-reference-conversation/4-voice.html
 // ear, earOff, pause; #1506).
 ear: <><path d="M7 9.5a5 5 0 0 1 10 0c0 2.6-1.7 3.7-2.9 4.9-1 1-1.1 2.1-1.6 3.3a2.6 2.6 0 0 1-4.6.4"/><path d="M10 9.8a2 2 0 0 1 4 0c0 1-.7 1.5-1.4 2"/></>,
 earOff: <><path d="M7 9.5a5 5 0 0 1 10 0c0 2.6-1.7 3.7-2.9 4.9-1 1-1.1 2.1-1.6 3.3a2.6 2.6 0 0 1-4.6.4"/><path d="M10 9.8a2 2 0 0 1 4 0c0 1-.7 1.5-1.4 2"/><path d="M4 4l16 16"/></>,
 pause: <path d="M9 5.5v13M15 5.5v13"/>,
 note: <><path d="M9 17.5V6l10-2v11.5"/><circle cx="6.75" cy="17.5" r="2.25"/><circle cx="16.75" cy="15.5" r="2.25"/></>,
 stop: <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>,
 // Cite (#5034): the words of a reply a person answers.
 quote: <><path d="M10 7H6.5A1.5 1.5 0 0 0 5 8.5V12h5v1a4 4 0 0 1-3 3.9"/><path d="M10 7v6"/><path d="M19 7h-3.5A1.5 1.5 0 0 0 14 8.5V12h5v1a4 4 0 0 1-3 3.9"/><path d="M19 7v6"/></>,
 // Reply (#5083): the way back to the message one answers.
 reply: <><path d="M9 6.5 4.5 11 9 15.5"/><path d="M4.5 11H14a5.5 5.5 0 0 1 5.5 5.5v1"/></>,
 // Steer (#1499; design-reference-conversation/3-steer-queue-shelf.html: steer): a bend to the end side.
 steer: <><path d="M5 4.5v6a4 4 0 0 0 4 4h10"/><path d="M15 10.5l4 4-4 4"/></>,
 // Read aloud (#1482; design-reference-conversation/4-voice.html: speaker).
 speaker: <><path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6"/><path d="M18.2 6.5a7.8 7.8 0 0 1 0 11"/></>,
 folder: <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>,
 // A person's own coloured label on a Conversation (#3908).
 label: <><path d="M4 5.5h8.5l7.5 6.5-7.5 6.5H4z"/><circle cx="8" cy="12" r="1.25"/></>,
 // design-reference-card: ICONS.user, the board's Assignee filter (#837).
 user: <><circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/></>,
 file: <><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/></>,
 // An attachment's kind in the box, and the drop layer (#1494; design-reference-conversation: 1-box-draft-attachments, new in group 1).
 doc: <><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 12.5h6M10 15.5h6M10 18.5h3.5"/></>,
 pdf: <><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><rect x="9.75" y="12" width="6.5" height="6.5" rx="1"/></>,
 paste: <><rect x="5.5" y="4.5" width="13" height="16" rx="2"/><path d="M9 4.5V3.5h6v1"/><path d="M9 10h6M9 13.5h6M9 17h3.5"/></>,
 drop: <><path d="M12 4v10"/><path d="M8 10l4 4 4-4"/><path d="M4.5 15v3.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5V15"/></>,
 bulb: <><path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.1v.1h5v-.1c0-.8.4-1.6 1.1-2.1A6 6 0 0 0 12 3z"/></>,
 // The Agent's thinking (#1487; design-reference-conversation/5-reading-a-reply.html: thought).
 thought: <><path d="M12 3.5a6 6 0 0 0-3.5 10.9V17h7v-2.6A6 6 0 0 0 12 3.5z"/><path d="M9.5 20.5h5"/></>,
 book: <path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v14H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 8h6"/>,
 team: <><circle cx="9" cy="8.5" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="16.5" cy="9.5" r="2.5"/><path d="M16.2 14.6a4.5 4.5 0 0 1 4.3 4.4"/></>,
 shield: <path d="M12 3l7 3v5.5c0 4.5-3 8-7 9.5-4-1.5-7-5-7-9.5V6z"/>,
 review: <><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 14.5l2 2 3.5-4"/></>,
 pencil: <><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></>,
 // Regenerate, and the editor's line (#1504; design-reference-conversation/6-acting-on-a-message.html: regen, new in group 6).
 regen: <><path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4"/><path d="M19.5 4v4h-4"/></>,
 cpu: <><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M10 2.5v3M14 2.5v3M10 18.5v3M14 18.5v3M2.5 10h3M2.5 14h3M18.5 10h3M18.5 14h3"/></>,
 home: <><path d="M4 10.5L12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/></>,
 clock: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></>,
 userPlus: <><circle cx="10" cy="8.5" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0M18.5 8v6M15.5 11h6"/></>,
 hand: <><path d="M8 11.5V6a1.5 1.5 0 0 1 3 0v5"/><path d="M11 10.5V4.5a1.5 1.5 0 0 1 3 0v6"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v5.5"/><path d="M17 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.6a6 6 0 0 1-4.7-2.3l-3.3-4.2a1.6 1.6 0 0 1 2.4-2.1L8 13.8"/></>,
 spark: <><path d="M11 3.5l1.9 5.1 5.1 1.9-5.1 1.9L11 17.5l-1.9-5.1L4 10.5l5.1-1.9z"/><path d="M18.5 15v5M16 17.5h5"/></>,
 at: <><circle cx="12" cy="12" r="3.5"/><path d="M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.3 6.7"/></>,
 lock: <><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></>,
 // design-reference-card/app.js ICONS (archive, restore, dots, link): a Card archived and brought back (#670).
 archive: <><rect x="3.5" y="4.5" width="17" height="4" rx="1"/><path d="M5 8.5v10a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-10"/><path d="M10 12.5h4"/></>,
 // design-reference-conversation (1-box-draft-attachments, ICONS.restore): an unsent message brought back (#1478).
 unsent: <><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4v4h4"/><path d="M12 8.5V12l2.5 1.5"/></>,
 restore: <><rect x="3.5" y="4.5" width="17" height="4" rx="1"/><path d="M5 8.5v10a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-10"/><path d="M12 17.5v-6"/><path d="M9.5 14l2.5-2.5 2.5 2.5"/></>,
 dots: <path d="M5.5 12h.01M12 12h.01M18.5 12h.01" strokeWidth="3"/>,
 branch: <><circle cx="6.5" cy="5.5" r="2"/><circle cx="6.5" cy="18.5" r="2"/><circle cx="17.5" cy="7.5" r="2"/><path d="M6.5 7.5v9"/><path d="M17.5 9.5c0 4.5-11 3-11 7"/></>,
 link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></>,
 // design-reference-card/app.js ICONS.multiSel: the board's "Select several cards" (#672).
 multiSel: <><path d="M8 8V5.5A1.5 1.5 0 0 1 9.5 4h9A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H16"/><rect x="4" y="8" width="12" height="12" rx="1.5"/><path d="M7 14l2 2 3.5-3.5"/></>,
 // design-reference-card/app.js ICONS: a board Card's state symbols (spec #831, #834).
 ask: <><path d="M4 5.5h16v10.5H9l-5 4z"/><path d="M10.2 9.1a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.3"/><path d="M12 14.1v.01"/></>,
 needsReview: <><path d="M11 21H6V3h7l5 5v3"/><path d="M13 3v5h5"/><circle cx="15" cy="16" r="3"/><path d="M17.2 18.2L20 21"/></>,
 alert: <><path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.5v.01"/></>,
 bolt: <path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>,
 hourglass: <><path d="M7 3.5h10M7 20.5h10"/><path d="M8 3.5c0 4.5 8 4.5 8 8.5s-8 4-8 8.5"/><path d="M16 3.5c0 4.5-8 4.5-8 8.5s8 4 8 8.5"/></>,
 // A Card's Runs (design-reference-card: ICONS.play).
 play: <path d="M8 5.5v13l10.5-6.5z"/>,
 // The Plan board's sidebar entry (lib/addons.mjs).
 calendar: <><rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/></>,
 // A review's outcome (#839; design-reference-card: ICONS.approved, sendBack): the tick reads Passed, and the curved arrow
 // Sent back, drawn for right-to-left; the left-to-right interface takes the other one (FLIP).
 passed: <><circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8"/></>,
 sendBack: <><path d="M15 14l4-4-4-4"/><path d="M19 10h-9a5 5 0 0 0 0 10h2"/></>,
 sendBackLtr: <><path d="M9 14l-4-4 4-4"/><path d="M5 10h9a5 5 0 0 1 0 10h-2"/></>,
 open: <><path d="M14 4h6v6"/><path d="M20 4l-8.5 8.5"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></>,
 // The reading of a reply (#1474; design-reference-conversation/5-reading-a-reply.html, PROPOSALS round 2 group 5);
 // its Copy is the `copy` above.
 table: <><rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 10h17M10 10v9"/></>,
 code: <path d="M9 8l-4 4 4 4M15 8l4 4-4 4"/>,
 terminal: <><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M7.5 9.5l3 2.5-3 2.5M12.5 15h4"/></>,
 expand: <path d="M8 9l4-4 4 4M8 15l4 4 4-4"/>,
 collapse: <path d="M8 5l4 4 4-4M8 19l4-4 4 4"/>,
 // The Conversations list's pin and unread marks (#1479; design-reference-conversation/7-conversations-list.html).
 pin: <><path d="M9 4h6l-1 5.5 3 2.5v1.5H7V12l3-2.5z"/><path d="M12 13.5V20"/></>,
 unpin: <><path d="M9 4h6l-1 5.5 3 2.5v1.5H7V12l3-2.5z"/><path d="M12 13.5V20"/><path d="M4.5 4.5l15 15"/></>,
 unread: <><path d="M13.5 5.5H4v14.5l5-4h11v-5"/><circle cx="18.5" cy="6" r="2.5"/></>,
 markRead: <><path d="M4 5.5h16v10.5H9l-5 4z"/><path d="M9 10.5l2 2 4-4"/></>,
 readAll: <><path d="M3 12.5l4 4 8.5-8.5"/><path d="M12.5 15.5l1 1 8-8.5"/></>,
 // The cards a reply leaves (#1489; design-reference-conversation/5-reading-a-reply.html's set).
 external: <><path d="M14 4.5h5.5V10"/><path d="M19.5 4.5L11 13"/><path d="M17 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1H10"/></>,
 diagram: <><rect x="3.5" y="4" width="7" height="5" rx="1.5"/><rect x="13.5" y="15" width="7" height="5" rx="1.5"/><path d="M7 9v4.5a1.5 1.5 0 0 0 1.5 1.5h5"/></>,
 video: <><rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M10.5 9.5v5l4-2.5z"/></>,
 globe: <><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z"/></>,
 page: <><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 8.5h17"/><path d="M7 12.5h6M7 15.5h10"/></>,
 // The files a Turn changed (#1488; design-reference-conversation/5-reading-a-reply.html's set).
 diff: <><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 13.5h6M13 10.5v6"/></>,
 // design-reference-conversation/7-conversations-list.html: the Conversations list's Filter and its order (#1495).
 filter: <path d="M4 5.5h16l-6.5 7.5v5.5l-3 1.5v-7z"/>,
 // The floating box (#1507; design-reference-conversation/9-projects-floating-box.html): its bar's grip, and Dock.
 dock: <><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M7 15.5h10"/></>,
 grip: <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" strokeWidth="3"/>,
 sort: <><path d="M7.5 4.5v15"/><path d="M4.5 16.5l3 3 3-3"/><path d="M13.5 6.5h6.5M13.5 11.5h4.5M13.5 16.5h2.5"/></>,
 // Reactions on a message (#1492; design-reference-conversation/6-acting-on-a-message.html, ICONS react, good, notRight
 // and love): React in the row, and the marks of three of the six (Done is `passed`, Looking `eye`, Idea `bulb`).
 react: <><path d="M20.5 12.5A8.5 8.5 0 1 1 11.5 3.5"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 10h.01M15 10h.01" strokeWidth="2.5"/><path d="M19 2.5v6M16 5.5h6"/></>,
 good: <><path d="M7.5 10.5V20h-3a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1z"/><path d="M7.5 10.5L11 3.6a2.1 2.1 0 0 1 2.6 2.3L13 9.5h5.4a2 2 0 0 1 2 2.3l-1.1 6.5a2 2 0 0 1-2 1.7H7.5"/></>,
 notRight: <g transform="matrix(1 0 0 -1 0 24)"><path d="M7.5 10.5V20h-3a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1z"/><path d="M7.5 10.5L11 3.6a2.1 2.1 0 0 1 2.6 2.3L13 9.5h5.4a2 2 0 0 1 2 2.3l-1.1 6.5a2 2 0 0 1-2 1.7H7.5"/></g>,
 love: <path d="M12 19.5s-7.5-4.4-7.5-9.8A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.4c0 5.4-7.5 9.8-7.5 9.8z"/>,
 // The queue above the box (#1500; design-reference-conversation/3-steer-queue-shelf.html, ICONS queue and sendNext).
 queue: <><path d="M9.5 6.5h10M9.5 12h10M9.5 17.5h10"/><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" strokeWidth="2.5"/></>,
 sendNext: <><path d="M5 4.5h14"/><path d="M12 20V9"/><path d="M7.5 13.5L12 9l4.5 4.5"/></>,
 // The shelf's to-do list (#1508; the same file's ICONS checklist, todoNow and todo): the row, a to-do in progress, one next.
 checklist: <><path d="M4 6.5l1.5 1.5L8.5 5M4 13l1.5 1.5 3-3"/><path d="M11.5 6.5H20M11.5 13H20M11.5 19H20"/><path d="M5.5 19h.01" strokeWidth="2.5"/></>,
 todoNow: <><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none"/></>,
 todo: <circle cx="12" cy="12" r="8"/>,
 // The rail's own (design-reference-layout/system/shell.js): Inbox, Help, the side panel's toggle and More's grid.
 // The top bar's bell (#3706; design-reference-layout/system/shell.js ICONS.bell).
 bell: <><path d="M6 8.5a6 6 0 1 1 12 0c0 6.5 2.5 8.5 2.5 8.5h-17S6 15 6 8.5z"/><path d="M10.2 20.5a2 2 0 0 0 3.6 0"/></>,
 inbox: <><path d="M3 13h5l1.5 3h5l1.5-3h5"/><path d="M5.5 5h13L21 13v6H3v-6z"/></>,
 help: <><circle cx="12" cy="12" r="9"/><path d="M9.2 9a3 3 0 0 1 5.8 1c0 2-3 2.6-3 4.2"/><path d="M12 17.5h.01"/></>,
 panel: <><rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M10 4v16"/></>,
 // Two pages beside each other, and the two changing places (#5172).
 beside: <><rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M12 5v14"/></>,
 swap: <><path d="M4 8.5h15"/><path d="M15.5 5l3.5 3.5L15.5 12"/><path d="M20 15.5H5"/><path d="M8.5 12L5 15.5 8.5 19"/></>,
 grid: <><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></>,
};
export type ShellIconName = keyof typeof paths;
export function ShellIcon({name,className=''}:{name:ShellIconName,className?:string}) {
 return <svg className={`gw-icon${name==='chevron'?' gw-fwd':''} ${className}`} data-icon={name} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
