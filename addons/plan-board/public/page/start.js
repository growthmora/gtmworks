import { start as card } from './card.js';
import { start as cardKeys } from './card-keys.js';
import { start as comments } from './comments.js';
import { start as drag } from './drag.js';
import { start as sharing } from './sharing.js';
import { start as boardMenu } from './board-menu.js';
import { start as background } from './board-background.js';
import { start as boardExport } from './board-export.js';
import { start as templates } from './templates.js';
import './collections.js';
import './calendar.js';
import { start as features } from './features.js';
import { start as customFields } from './custom-fields.js';
import { start as live } from './live.js';
import { start as bulk } from './bulk.js';
import { start as acts } from './acts.js';
import { start as shortcuts } from './shortcuts.js';
import { start as filter } from './filter.js';
import { start as views } from './views.js';

// The Plan board's page script (#1366, #1368): the Company's boards and making one, a board's lists and Plan cards, every
// write of them through the Add-on's API (behind gtmworks's gate like every request of the Add-on), its live socket and
// its keyboard shortcut. Each area of the page is a module of its own here (#1701); ../../README.md says which area lives
// where: read it before you change the page.
//
// Every change anyone makes reaches everyone on the board as it happens (#1369): the board's socket carries each one once
// it is saved and in the board's activity, and the page puts it on the board. The page reads the board after its socket
// says hello, so it holds the board up to a change and takes every later one from the socket. A socket that drops is
// opened again and the board read again, so nothing made meanwhile is missed; one the gate closed because the person's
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
// A board's page (#1701): every area of the board read, then each one's listeners and first drawing set going, in the
// order the page has always set them going; the live socket last, which reads the board once it says hello.
card();
cardKeys();
// The board's other keyboard shortcuts, after the card keys, which take theirs first (#1391).
shortcuts();
comments();
drag();
sharing();
// A board's background and its Print and export panel (#1382) add theirs to the board menu before it is first drawn.
background();
boardExport();
// Board features and Custom Fields (#1386) add theirs too.
features();
customFields();
boardMenu();
// The board's filter (#1390): its button first in the board's tools, its banner under the board's head.
filter();
bulk();
// A board's views (#1387): the switcher after the board's tools, before the board is first read.
views();
// Board templates, collections and the calendar link (#1383) add their panels to the board menu as they are read.
templates();
// The person's own AI acts on the board (#1385), read once and while one works.
acts();
live();
