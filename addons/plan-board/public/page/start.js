import { areas } from './areas.js';

// The Plan board's page script (#1366, #1368): the Company's boards and making one, a board's lists and Plan cards, every
// write of them through the Add-on's API (behind gtmworks's gate like every request of the Add-on), its live socket and
// its keyboard shortcut. Each area of the page is a module of its own here (#1701); ../../README.md says which area lives
// where: read it before you change the page.
//
// Every change anyone makes reaches everyone on the board as it happens (#1369): the board's socket carries each one once
// it is saved and in the board's activity, and the page puts it on the board. The page reads the board beside its socket
// (#3081), whose hello says the board's newest change once it watched it: a read that holds it takes every later one from
// the socket, and one that holds less is read again, once. A socket that drops is opened again and the board read again, so nothing made meanwhile is missed; one the gate closed because the person's
// Role, membership or session ended stays closed, as the gate refuses another or tells another Role.
//
// The board, as a person uses it (spec #1365, lines 25, 26, 30, 31): a list is added at the end, renamed in place,
// dragged by its head into a new order, archived from its menu and restored from Archived items; a Plan card is added at
// the end of a list or, from the list's menu, at its top, Enter adding it and keeping the composer open for the next;
// a card is dragged within its list or to another, and lands at the position between its new neighbours; the board
// scrolls sideways with Shift and the wheel, and by dragging its background.
//
// A list's menu (#1380, spec #1365 stories 27 and 28) acts on the whole list: add card, copy it, move it on its board or
// to another, move all its cards, sort them, archive all or the completed ones, watch it, pin it (pinned lists come
// first and stay in view while the board scrolls), collapse it to a strip, give it a colour and set a card limit, past
// which the list warns.
//
// A board's page (#1701, #1829): its areas, each a module of this folder that says when it starts (`starts`), read in
// that order by ./areas.js, which the Add-on writes (../../areas.mjs pageAreasModule), so the ones that add their
// board-menu panel as they are read add it in that order; then each one's listeners and first drawing are set going in
// the same order, the live socket last, which reads the board as it opens it. A new area is its own module and no
// line here.
for (const area of areas) area.start?.();
