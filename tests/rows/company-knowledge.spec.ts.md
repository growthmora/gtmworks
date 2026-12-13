file: `company-knowledge.spec.ts`
promise: A Manager fills an empty part of the Company knowledge and sees it with who edited it, leaves the editor with Escape, saves with Ctrl+S (the same text changes nothing) and clears the part back to its empty state; each change is logged and named in the Activity log; a Contributor reads it with no Edit button and the server refuses their save; an Engine that does not answer leaves the part unread with no editor and Settings open; Company knowledge is a main sidebar entry (#2062) that opens the section and is marked current there.
promise: Enter after a "•" line starts the next "• " line, and the saved page holds one list of one more item (#2069).
promise: After a move inside Settings at their own address, a save, read afresh under a one-off address, puts the focus back on Edit (#3142).
promise: (#27, #630)
runtime: —
also guarded by: company_knowledge.sql (who may read and edit each part, in the database)
also guarded by; components/sidebar-nav.test.tsx (the entry at both widths, every Role and both languages)
decision: keep (#218, case by case above)
decision, extended (#3142)

## Cases

| `company-knowledge.spec.ts` "a Manager fills an empty part, cancels and saves with the keyboard, then clears it back to its empty state; each change is logged" | stays | A real save through the server and a report: a Manager's saves, the unchanged save and the clearing each raise their toast while no inline line is left, a changed page keeps the person there with the focus on Save (#169), each save is read back from the fake Engine's shared Skill (#344) with who edited them, each is one log row, and the Activity log names the part. |
| `company-knowledge.spec.ts` "Enter after a "•" line starts the next "• " line, and the saved page holds one list of one more item" | stays | #2069: the editor's Enter starts the next "• " line through a real save, and the page reads one list of one more item, not a paragraph under it. |
| `company-knowledge.spec.ts` "after a move inside Settings at their own address, a save puts the focus back on Edit" | stays | #3142: the fresh read a change makes after a move inside Settings at their own address (app/settings-redraw.ts) is drawn by the real router, which a component test cannot do; the part keeps its place and Edit takes the focus back. |
| `company-knowledge.spec.ts` "the sidebar's Company knowledge entry opens its Settings section and is marked current there" | stays | #2062: the whole app at a real address shows a Contributor pressing the sidebar entry to the Settings section, the address, the heading and the current mark, the mark leaving on another section, Escape returning to Home, and a Viewer shown no entry. The component test proves the entry at 390 and 1440, its Role rule and both languages. |
| `company-knowledge.spec.ts` "a Contributor reads the knowledge with no Edit button, and the server refuses their save" | stays | Permissions: a Contributor reads the knowledge with no Edit button, and the server action refuses their save, which stores and logs nothing. |
| `company-knowledge.spec.ts` "when the Engine does not answer, the part says it cannot be read, with no Edit button, and Settings stay open" | stays | #630: a failed read of the shared Skill is drawn as the part's unread state inside the overlay, never as an empty part an editor could save over, and never as the page's error. |
