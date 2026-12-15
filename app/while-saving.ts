// A control pressed to save keeps the keyboard focus while its save runs (#3485, as a choice does since #588 and #720).
// The disabled attribute would take the focus to the page the moment it is set, and the next Tab would start again at the
// top: the control stays enabled and says it waits with aria-disabled, and its handler does nothing while it waits.
export const whileSaving=(pending:boolean)=>({'aria-disabled':pending||undefined});
