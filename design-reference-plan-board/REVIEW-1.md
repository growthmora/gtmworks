# Review 1: fixes after parts A to D

Parts A to D are approved as drawn: positions match Trello (list at x 12, y 116, 272 × 538; card 246 wide; header 48). Fix only the five defects below and change nothing else.

1. **A click anywhere on a card front opens the card**, as in Trello. Today only the title link opens it: a click on the card's badge row (bottom right of the second card in "Ideas") stays on the board. Keep the pencil button, the label strip toggle, the due-date toggle and drag working as now.
2. **No paid-plan marks anywhere.** gtmworks has no paid tiers. Remove every "Premium", "Upgrade", "Try Premium free", "Learn more about Premium" and every lock icon (the view switcher in `c/views.html` shows Table, Calendar, Timeline, Dashboard and Map locked: make them plain items that open their pages, with no upsell panel). Keep the features those marks sat on (for example "Generate checklist" stays, without its "Upgrade" badge).
3. **No Atlassian-only items.** Remove "Create Jira work item" from the card actions menu, and any Jira, Confluence or Atlassian entry or text. Remove the "Billing" entries from the workspace and account navigation.
4. **`d/workspace.html` and `d/account.html` lack the 48 px top bar** that every other page has and that Trello shows on these pages too. Add the same shared top bar.
5. Remove the emoji from page titles (`a/board.html`'s title starts with 🐴).

Same languages, palettes and themes as before. Do not use helpers, subagents or background tasks; fix all five in this turn without asking. List what you changed in your final message.
