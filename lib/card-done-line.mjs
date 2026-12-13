// gtmworks's own line on a completion a person makes (#2118, #2984): the Engine's complete_task asks for evidence on a Task
// not in review, so the window, the menu and the bulk bar send "Moved to Done by <name>" as its summary, the person's note
// after a blank line. The Card's Activity reads it back to name them and show their note (lib/company-card.mjs); one
// module writes and reads it, so the two never drift.

/** The line naming the person who completed a Task, or the board's own when no name is known. @param {string|null} name */
export const doneByLine=name=>name?`Moved to Done by ${name}`:'Moved to Done on the board';

/** The summary a person's completion sends: their line, then their note when they wrote one. @param {string|null} name @param {string} note */
export const doneBySummary=(name,note)=>note?`${doneByLine(name)}\n\n${note}`:doneByLine(name);

/**
 * Who completed a Task and what they wrote, read from its closing Run's summary, or null for a completion that is not a
 * person's from gtmworks (an Agent's own, a review's pass).
 * @param {string|null|undefined} summary @returns {{by:string|null,note:string|null}|null}
 */
export function doneByPerson(summary) {
 const found=/^Moved to Done (?:by ([^\n]+)|on the board)(?:\n\n([\s\S]*))?$/.exec(summary??'');
 return found?{by:found[1]??null,note:found[2]?.trim()||null}:null;
}
