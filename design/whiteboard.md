---
name: gtmworks whiteboard part
colors:
  wb-blue: '#6EA8FE'
  wb-green: '#5CC689'
  wb-orange: '#F2994A'
  wb-pink: '#F27BAF'
  wb-teal: '#3EC6C0'
  wb-purple: '#A98CF5'
  wb-yellow: '#E8C547'
  wb-red: '#F0716B'
  wb-ink: '#121212'
spacing:
  wb-line: 2px
  wb-line-main: 3px
  wb-node-w: 260px
  wb-main-w: 280px
  wb-root-w: 340px
  wb-gap-root-across: 72px
  wb-gap-across: 44px
  wb-gap-root-down: 28px
  wb-gap-down: 12px
---
# Whiteboard part

The mind map of a whiteboard (#5050, ADR 0091, ADR 0054). It reads the shared tokens of DESIGN.md for its bars, menus and
words; what is the map's own is here, named `wb-`, and written into `design/whiteboard.css` by
`node scripts/whiteboard-tokens.mjs write`.

- **A colour per main branch.** The eight colours are given to the main branches in the order of `lib/whiteboards/colors.mjs`,
  one each before any comes again. A branch and its lines keep the colour of its main branch, or the one a person picked.
- **Three sizes of node.** The central topic is the one light, round node, the largest on the board. A main branch is filled
  with its colour, its words in `wb-ink`. What is under it is tinted with the same colour, its words in the shell's own. A
  node's words wrap at `wb-node-w`, `wb-main-w` or `wb-root-w`.
- **Lines** are smooth curves in the branch's colour, `wb-line-main` from the central topic and `wb-line` after it.
- **Room.** A main branch stands `wb-gap-root-across` from the central topic and `wb-gap-root-down` from the next; deeper
  nodes `wb-gap-across` and `wb-gap-down`. `lib/whiteboards/layout.mjs` (`gaps`) holds the same numbers.
- **Movement** is `gw-dur` (180 ms), nodes and lines together, and none with reduced motion. What a person is writing in
  stays where it is on the screen.
- **What is placed anywhere** (#5052) is filled with one of the same eight colours: a sticky note whole, in `wb-ink`; a shape
  tinted and lined with it, its words in the shell's own. A frame is a line and a title, never a fill, and lies under
  everything. Words wrap in their box and shrink from 18 px to 12 px, then scroll. An arrow is one light line, whatever it joins.
- **Tools** stand at the start side, one button a kind, all the shapes behind one. A tool in the hand is said in words at the
  top, with how to put it back.
- **The right-click menu** (#5148, ADR 0053) is the app's own menu, with the bars' icons and words, the key of each act at its
  end and a line between two groups. A panel opened from it is the bar's own, just under what it is about.
- **A joined node** (#5053) says its work under its title: a mark for a Task or a card, the status in words, the name of
  whoever has it and how many more do. The status is never a colour alone.
- **Turn into Tasks** (#5149) is New Task's own dialog, wider, with a row for each node set in by its depth: a tick, the title, the
  Agent, and two buttons that move it. What a row waits for, or why it is not made, is said in words under its title. On a phone
  the Agent goes under the title and everything pressed is 44 px.
- **An open node** (#5207) stands beside the map at its end, as wide as a card's side peek (`--gw-peek-w`) and never more than
  half the board and a little; the map keeps the rest and its bars. On a board under 800 px, one beside a chat among them, it
  covers the map, and on a phone the whole screen above the tab bar, as a Task's window does. From the top: the nodes over it, its title, details, link, work, what is under it,
  and who added it. Details look as a card's description does. It slides in, but not with reduced motion.
- **A node that has details** says so by a mark after its title, a button that opens it. On a phone it is
  44 px tall and no wider than the room beside the title: a tap on a title, however short, chooses the node. Its
  words are not drawn on the map, except the summary of a node with a level.
- **A node with a level** (#5239) is a card, 16 px round where a node without one keeps its own shape: the level's word on
  one line with the node's marks at its end, the title under it in semibold, then the summary, three lines of it at most. No
  details, or details that begin with a heading, and the card ends under its title. The level is a word, never a
  colour: the card keeps its branch's. Its icon is for the bar, the menu and the panel: 300 of them on the map cost frames. Under 60% the summary is not drawn and its room stays, so no node moves; a picture always shows it.
  In the panel the four levels and "No level" are one row under the title, and what is still missing is a row of headings to
  press after the details, plain words for a reader.
- **Whether a node is agreed to** (#5241, ADR 0095) is a word beside the level's on the card, never a colour or an icon alone: Proposed in
  regular weight, Agreed in semibold, Needs a look in semibold with a line round it. Stopped is drawn quietly: no fill, a broken
  line round the card and quieter words, still at the contrast of the shell's second text; its branch keeps its place and its look.
  In the panel it stands before the details: the word, who and when, what a person may answer, the owner and the day, and every time
  somebody answered. The one answer expected of the person is the primary button. "Needs a look" stands first in the bar over the map while there is one,
  its number alone where the bar has no words.
- **A reply put on a board** (#5242) starts in the reply's ⋯ menu, "Put on a whiteboard", which opens a small window: which board, the
  likeliest one ready, and one optional line. Its one primary button is ready as it opens, so for most it is one press. The board's
  card under the Agent's answer says after whose board it is how many nodes wait for a yes, whole and never cut, and its Open goes
  to the first of them.
- **What came back** (#5243, ADR 0096) is on the Work and on the Decision, and the card shows none of its words: there the Decision's own
  "Needs a look" is enough. A Decision's panel says why it needs one ("2 Tasks came back") with its state, then lists the finished work under it before the
  details, the latest first: its title in semibold, a press that opens its node; "New" when it came back since the Decision was last agreed to, who did it and when in the
  shell's second text; and three lines of it at most. What is still going is under that with its status, five of each before "Show all".
  A Work's panel draws the first 600 letters as a Task's description is drawn, folded at twelve lines, and "Open the Task" where there is more. When the
  work cannot be read the board says so in the bar's place for messages, under an Agent's, with "Try again".
- **Walked through** (#5244), the board covers the whole window, a page at a time between a head with its name and a foot with Back, the
  dots with "2 of 4", and Next. A page is 1200 px wide at most: the level and the state in words, the title, the summary at 16 px, "Open the details",
  then its parts beside each other, one under another on a phone. A state is the same word as on the card, beside every name. Nothing on a page is
  folded or cut: it scrolls, and the next page begins at its top. What is not written is said in a sentence, in the shell's second text. A page slides 48 px from the side it
  comes from, and not with reduced motion. The walk is read the way most of its Goals' and Strategies' titles are written: on a board in Arabic it is laid out from
  right to left, Next is at the left and the left arrow goes on. It is the one
  place laid out so, for its pages are what people wrote, which keeps its own direction; the interface stays English and left to right (ADR 0070).
- **An Agent at the board** (#5051) is its face and its name at the top, and after it the one button that takes its turn back.
- **Under 1180 px** the bars are the icons alone and the overview map waits behind its button; on a phone every button is
  44 px, the node's tools lie along the bottom, and what is put on the board stands under the bar over the map, never beside it: with
  everything in it that bar is as wide as a 360 px screen.
