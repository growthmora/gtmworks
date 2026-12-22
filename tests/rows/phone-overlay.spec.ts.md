file: `phone-overlay.spec.ts`
promise: At 390 x 844 the phone shell has one overlay (ADR 0075): the drawer then Lead's dock, or the dock then the drawer, leave exactly one open; the dock covers the screen as a modal dialog with its one head, over the page's top bar and tab bar, its frame showing the chat with no head of its own, and its head, its note, the chat's composer and the drawer's footer never meet, the note above the chat; the third suggestion scrolls above the composer at 844 and 600 high; Back and Escape close the open overlay and stay on the page, and the next Back leaves it; a chat's head keeps more than three characters of its title beside the import action, its 44px icon alone (#3984).
runtime: 1 min
also guarded by: components/frame.test.tsx (the drawer and the dock as one overlay, the page behind inert)
decision: new (#3984)

## Cases

| `phone-overlay.spec.ts` "the drawer then the dock, and the dock then the drawer, leave exactly one overlay, and nothing of the dock lies on another part" | stays | New (#3984): what lies over what on a phone screen, the dock's frame and the chat inside it included, is only the real cascade in a browser. |
| `phone-overlay.spec.ts` "the third suggestion scrolls above the composer, on a phone screen and a shorter one" | stays | New (#3984): the chat drawn in the dock's frame, scrolled in a real browser at two heights. |
| `phone-overlay.spec.ts` "Back and Escape close the open overlay and stay on the page, and the next Back leaves it as before" | stays | New (#3984): the browser's own Back over Next's router, which only a real browser runs. |
| `phone-overlay.spec.ts` "a chat's head on a phone keeps its title's first words beside the import action, which is its icon alone" | stays | New (#3984): the title's clipped characters, measured from the drawn text. |
| `phone-overlay.spec.ts` "Screen notes join the phone shell's one overlay owner: opening them closes the drawer or dock, and opening either closes them" | stays | The phone's one overlay now includes Screen notes (#4104, ADR 0075): Leave a note closes the drawer, opening the dock closes notes, Ctrl+. opens notes over the dock, and the drawer's menu closes notes. |
