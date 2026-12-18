# Round 3: fix round 2, close every gap in the card and board menus, then build Automation and Power-Ups

BRIEF.md and ROUND-2.md still hold. Work on the same `app/` and `system/`; keep what works.

## A. Fix everything in critique/round-2.md
All 7 Fix items, all 5 Quick wins, and every one of the 18 "Missing options" (make each work at the depth of the rest; where a real service is needed, show its honest states, all of them, as listed). After fixing the phone touch targets, measure them and write the real numbers in NOTES.md: never claim a size you did not measure.

## B. Fix these, found by looking at round 2
1. Opening a popover anchored low in the card (a checklist item's Due date) scrolls the whole document: the app slides up and leaves a blank page under it. Lock the shell (the page never scrolls; only its regions do), keep every popover inside the window by flipping or clamping it, and focus with `preventScroll`.
2. In that popover the time box is clipped ("12:0").
3. Board ⋯ › Settings: option names end in "…" ("Anyone signed in who can see the…", "Show complete status on card fro…"). A setting's name never truncates: it wraps.
4. Switches: on and off look almost the same. On is a filled track; off is a quiet outline. Check every switch in the app.
5. Phone: an open card sits under the Work tabs and the board header (about 190 px). On a phone the card takes the whole screen with a Back arrow; the tab bar stays.

## C. A "View as" switch in the screen strip
Administrator (Omar) / Manager (Mona) / Member (Karim) / Observer (a board observer). Each role sees only what it may do, and the read-only and refused states show: "Only a board Admin can change these settings.", "No description yet.", Email-to-board off for people who can't comment, AI acts "Ask an Administrator…", votes hidden until you vote, Automation rows read-only for non-admins.

## D. Build Automation
Everything in PLAN-BOARD-OPTIONS.md section 2 "Automation", reachable from the board header's Automation button, the board ⋯ menu and the card's Automation popover: side menu (Rules, Scheduled, Due date, Card buttons, Board buttons, View apps, Suggestions, Reports, Activity, Send feedback), the empty page with examples, rule rows (on/off, the rule as a sentence, runs as, last ran, Edit, Run now, Copy, Log, Delete, stopped states), the rule editor (Select trigger › Select action, up to 10 › Review, name defaulting to its trigger) with every trigger kind and every card event, every schedule form, the due-date trigger, list triggers, button triggers, every action kind, sort with a second key, buttons with 12 icons and the ready-made ones, Reports, Suggestions, Activity with levels and filter, app automations empty state, feedback. From TRELLO-GAPS.md: reports can also be emailed (daily, weekly, monthly; to me or all board members). Design it to be easy, not a wall of forms: a person should build "when a card moves to Done, mark it complete and tell Lead" in under a minute, and Lead should be able to suggest or write a rule from a sentence.

## E. Build Power-Ups
Everything in PLAN-BOARD-OPTIONS.md section 2 "Power-Ups": the board header button's popover (what is on, each with Settings; Add Power-Ups), the directory (Featured, Made by gtmworks, Enabled with count, Custom; 11 categories; search; detail page with Overview and Back; Add / Remove), each built-in Power-Up's settings (Card aging Fade/Wear, Voting with who may vote and hide counts, List Limits, Custom Fields, Calendar sync, Map) with Disable, and the 13 outside services going to gtmworks Connect. Turning one on or off changes the board and the card at once (Map shows Location, Voting shows Votes, Card aging fades old cards, List Limits shows limits).

## F. Before finishing
Click through every new screen, panel and popover at 1440×900 and 390×844, as each role in C. Nothing overlaps, clips, leaves the window or scrolls the page; Esc and focus return work; motion follows motion.css. Update NOTES.md with a "Round 3" section and the "Where everything went" screen.
