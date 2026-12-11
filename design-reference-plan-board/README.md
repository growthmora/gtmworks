# The Plan board as an exact copy of Trello: approved designs

Approved by Omar on 2026-12-09 («تمام كويس», then «موافق»; vault decision 0158), first round in Open Design, project "gtmworks Plan board: Trello exact copy (v1)": four parts and one fix round (`REVIEW-1.md`). It is the reference for the build tickets of the spec "The Plan board looks exactly like Trello". Colours: Trello's, first; gtmworks's own palette comes later as an improvement.

Open it: `python3 -m http.server -d design-reference-plan-board 8801`, then `http://127.0.0.1:8801/index.html`. Every page is a working screen: what opens something in the product opens it here. Nobody edits these files; `(cd design-reference-plan-board && sha256sum -c SHA256SUMS)` proves them unchanged.

| Folder | Pages | What it is the reference for |
| --- | --- | --- |
| `a/` | `board`, `list-menu`, `composer`, `filter`, `header-menus`, `board-menu` | The board: top bar, board header, lists, card fronts, bottom bar, the list menu, adding a card, the quick card editor, the filter, the header's menus, the board menu and its panels |
| `b/` | `card`, `card-popovers`, `card-actions` | The open card, every popover it opens, its actions menu and their panels |
| `c/` | `views`, `table`, `calendar`, `timeline`, `dashboard`, `map`, `inbox-planner` | The view switcher, the five views, Inbox, Planner and Switch boards |
| `d/` | `boards-home`, `workspace`, `automation`, `power-ups`, `account` | The boards home, the workspace pages, Automation, Power-Ups, the account pages and the shortcuts dialog |

`MEASURE.md` holds the numbers the drawing follows: every visible element of Trello's live page measured on 2026-12-09 (box, padding, radius, colour, font size, weight, line height, shadow), screen by screen, at 1440 × 741 in the light theme, and Trello's design tokens. Those numbers are the acceptance values; a built screen is measured against them, never matched by eye. The screenshots it names were kept out of this repository (ADR 0045: no Trello image enters it) and stay in the design workspace beside the frozen archive (`approved-2026-12-09.tgz`, sha256 `4a26769d25ba4d86f75315d533450b5c1c329a02e11a618c17d036a7252c9d75`). `BRIEF.md` is the designer's brief, kept so each departure below has its source.

## Where this copy is not the rule

The files are kept exactly as approved. The spec decides wherever it differs, and a built screen does not copy these:

- **The three switches** in each page's corner (Trello's or gtmworks's colours, English or Arabic, light or dark) were for Omar's judgement. The product ships Trello's colours; its language and theme follow what the person picked in gtmworks.
- **The sample data** is RS Academy's real board on 2026-12-09 and a few made-up members. The product draws its own data.
- **The word "Trello"** appears in the drawing's code (the palette's name and comments) only. The product never shows it: gtmworks's name and logo stand in its place, and the icons are our own.
- **Values live in `DESIGN.md`** (#808): the build reads `MEASURE.md`'s numbers into `DESIGN.md`'s front matter, never from these files' stylesheets.
