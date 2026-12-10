// The Plan board's keyboard shortcuts list (#1391), drawn as design-reference-plan-board draws it (#2362): Trello's
// rows, in its order, each a title, the keys pressed and what they do. The words are in messages/shortcuts.*.json; a
// key that is a word, `@click`, is a word of its own in both catalogues. The keys are the same in Arabic, except the
// ones written as Latin or symbols, which stay as they are on the keyboard.
/** @typedef {{title:string,said:string,keys:string[]}} ShortcutRow */
/** @type {ReadonlyArray<ShortcutRow>} */
export const shortcuts=Object.freeze([
 {title:'scBulkTitle',said:'scBulkSaid',keys:['Shift','@click']},
 {title:'scNavigateCardsTitle',said:'scNavigateCardsSaid',keys:['←','↓ / J','↑ / K','→']},
 {title:'scCardBacksTitle',said:'scCardBacksSaid',keys:['← / K','→ / J']},
 {title:'scCopyCardTitle',said:'scCopyCardSaid',keys:['Command/Control','C / V']},
 {title:'scMoveCardTitle',said:'scMoveCardSaid',keys:['Command/Control','X / V']},
 {title:'scPasteTextTitle',said:'scPasteTextSaid',keys:['Command/Control','V']},
 {title:'scBoardMenuTitle',said:'scBoardMenuSaid',keys:[']']},
 {title:'scBoardsMenuTitle',said:'scBoardsMenuSaid',keys:['B']},
 {title:'scSearchTitle',said:'scSearchSaid',keys:['/']},
 {title:'scArchiveTitle',said:'scArchiveSaid',keys:['C']},
 {title:'scDueTitle',said:'scDueSaid',keys:['D']},
 {title:'scChecklistTitle',said:'scChecklistSaid',keys:['-']},
 {title:'scQuickEditTitle',said:'scQuickEditSaid',keys:['E']},
 {title:'scEscapeTitle',said:'scEscapeSaid',keys:['Esc']},
 {title:'scSaveTextTitle',said:'scSaveTextSaid',keys:['Control/Command','Enter']},
 {title:'scOpenCardTitle',said:'scOpenCardSaid',keys:['Enter']},
 {title:'scFilterTitle',said:'scFilterSaid',keys:['F']},
 {title:'scLabelTitle',said:'scLabelSaid',keys:['L']},
 {title:'scLabelNamesTitle',said:'scLabelNamesSaid',keys:[';']},
 {title:'scLabelNumberTitle',said:'scLabelNumberSaid',keys:['1 … 9 0']},
 {title:'scMembersTitle',said:'scMembersSaid',keys:['M']},
 {title:'scNewCardTitle',said:'scNewCardSaid',keys:['N']},
 {title:'scMoveBesideTitle',said:'scMoveBesideSaid',keys:[', .','< >']},
 {title:'scMyCardsTitle',said:'scMyCardsSaid',keys:['Q']},
 {title:'scWatchTitle',said:'scWatchSaid',keys:['S']},
 {title:'scAssignSelfTitle',said:'scAssignSelfSaid',keys:['Space']},
 {title:'scTitleTitle',said:'scTitleSaid',keys:['T']},
 {title:'scVoteTitle',said:'scVoteSaid',keys:['V']},
 {title:'scClearFiltersTitle',said:'scClearFiltersSaid',keys:['X']},
 {title:'scShortcutsTitle',said:'scShortcutsSaid',keys:['?']},
 {title:'scMentionTitle',said:'scMentionSaid',keys:['@']},
 {title:'scUndoTitle',said:'scUndoSaid',keys:['Z','Shift Z','R']},
 {title:'scScrollTitle',said:'scScrollSaid',keys:['Shift','Scroll']},
]);
