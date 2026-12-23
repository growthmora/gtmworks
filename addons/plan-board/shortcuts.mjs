// The Plan board's keyboard shortcuts list (#1391), drawn as design-reference-plan-board draws it (#2362): Trello's
// rows, in its order, each a title and the keys pressed, and what they do where those do not say it. The words are in
// messages/shortcuts.*.json; a key that is a word, `@click`, is a word of its own in both catalogues. The keys are the same in Arabic, except the
// ones written as Latin or symbols, which stay as they are on the keyboard.
/** @typedef {{title:string,said?:string,keys:string[]}} ShortcutRow */
/** @type {ReadonlyArray<ShortcutRow>} */
export const shortcuts=Object.freeze([
 {title:'scBulkTitle',said:'scBulkSaid',keys:['Shift','@click']},
 {title:'scNavigateCardsTitle',keys:['←','↓ / J','↑ / K','→']},
 {title:'scCardBacksTitle',keys:['← / K','→ / J']},
 {title:'scCopyCardTitle',said:'scCopyCardSaid',keys:['Command/Control','C / V']},
 {title:'scMoveCardTitle',said:'scMoveCardSaid',keys:['Command/Control','X / V']},
 {title:'scPasteTextTitle',said:'scPasteTextSaid',keys:['Command/Control','V']},
 {title:'scBoardMenuTitle',keys:[']']},
 {title:'scBoardsMenuTitle',keys:['B']},
 {title:'scSearchTitle',keys:['/']},
 {title:'scArchiveTitle',keys:['C']},
 {title:'scDueTitle',keys:['D']},
 {title:'scChecklistTitle',keys:['-']},
 {title:'scQuickEditTitle',keys:['E']},
 {title:'scEscapeTitle',keys:['Esc']},
 {title:'scSaveTextTitle',keys:['Control/Command','Enter']},
 {title:'scOpenCardTitle',keys:['Enter']},
 {title:'scFilterTitle',keys:['F']},
 {title:'scLabelTitle',keys:['L']},
 {title:'scLabelNamesTitle',keys:[';']},
 {title:'scLabelNumberTitle',said:'scLabelNumberSaid',keys:['1 … 9 0']},
 {title:'scMembersTitle',keys:['M']},
 {title:'scNewCardTitle',keys:['N']},
 {title:'scMoveBesideTitle',said:'scMoveBesideSaid',keys:[', .','< >']},
 {title:'scMyCardsTitle',keys:['Q']},
 {title:'scWatchTitle',keys:['S']},
 {title:'scAssignSelfTitle',keys:['Space']},
 {title:'scTitleTitle',keys:['T']},
 {title:'scVoteTitle',keys:['V']},
 {title:'scClearFiltersTitle',keys:['X']},
 {title:'scShortcutsTitle',keys:['?']},
 {title:'scMentionTitle',keys:['@']},
 {title:'scUndoTitle',keys:['Z','Shift Z','R']},
 {title:'scScrollTitle',keys:['Shift','Scroll']},
]);
