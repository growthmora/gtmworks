file: `components/more-menu-place.test.tsx`
promise: Every choice of a "More" menu opened from its button inside a narrow part that scrolls, at the window's bottom, can be seen and pressed; the keyboard starts on the first and Escape gives it back to the button (#4072).
runtime: —
also guarded by: conversation-queue.spec.ts, conversation-branch.spec.ts (the same menu in the app, where nothing cuts it)
decision: new (#4072)
