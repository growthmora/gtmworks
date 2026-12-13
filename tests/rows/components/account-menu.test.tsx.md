file: `components/account-menu.test.tsx`
promise: The account menu marks the interface language chosen, in English and Arabic, and choosing the other saves it to the account and closes the menu; Connect apps can be chosen and closes the menu (it opens the apps sheet, `components/apps-sheet.test.tsx`)
promise, and "More sections" lists Home, Projects, Skills, Approvals, Usage, Members, Agent keys and Agents with their addresses (Work settings left with the old board, #846)
promise, and Library sits beside Skills there (#2786).
promise, and choosing one closes the menu.
promise: (moved from conversations.spec.ts, #218)
promise: The sun/moon button shows the look shown now, Device following the system, and each press saves the other look.
promise: (moved from theme.spec.ts, #218)
promise: In the menu Arrow Down and Up move through the items and wrap, Home and End go to the first and last, Tab closes it, and Escape closes it with the focus back on its button.
promise: (#173)
promise: Opening it plays the shared rise over 120ms on ease-out and Escape removes it at once; a menu drawn again for the page it was kept open for does not rise a second time, and one opened again does.
promise: (#129)
promise: Your voice sits right under Settings, in English and Arabic, and is not drawn without its address (a Viewer).
promise: (#1481)
promise: The menu keeps its place above its button while the shared `.menu` rule holds only how a menu looks, so a menu that opens downward is not squeezed by it.
promise: (#1995)
runtime: 4.4 s
also guarded by: language.spec.ts (a saved language on the whole app)
also guarded by, theme.spec.ts (a saved look on the whole app)
also guarded by, sidebar.test.mjs (the sections' names in both catalogues)
decision: new
decision; extended (#173)
decision, extended (#2786)
