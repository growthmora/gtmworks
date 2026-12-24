// gtmworks's own line on a completion a person makes (#2118, #2984): the Engine's complete_task asks for evidence on a Task
// not in review, so the window, the menu and the bulk bar send "Moved to Done by <name>" as its summary, the person's note
// after a blank line, and write the same line as a comment under the person's name. The Card's Activity reads them back to
// name the person and show their note (lib/company-card.mjs); one module writes and reads them, so the two never drift.
//
// The summary alone proves nothing: an Agent writes the same field (kanban_complete(summary=…)), and may copy the line.
// The comment does, as a person's return is read from one (lib/company-card-review.mjs): the Engine writes an Agent's
// comment under its own profile whatever it asks (tools/kanban_tools.py _handle_comment), so a comment under a person's
// name is gtmworks's. A person's pass that closed a reviewing Agent's Run is proved the same way (#4863).

/** The line naming the person who completed a Task, or the board's own when no name is known. @param {string|null} name */
export const doneByLine=name=>name?`Moved to Done by ${name}`:'Moved to Done on the board';

/** The summary a person's completion sends: their line, then their note when they wrote one. @param {string|null} name @param {string} note */
export const doneBySummary=(name,note)=>note?`${doneByLine(name)}\n\n${note}`:doneByLine(name);

/**
 * Who completed a Task and what they wrote, read from its closing Run's summary, or null for a completion that is not a
 * person's from gtmworks (an Agent's own, a review's pass).
 * @param {string|null|undefined} summary @returns {{by:string|null,note:string|null}|null}
 */
function doneByPerson(summary) {
 const found=/^Moved to Done (?:by ([^\n]+)|on the board)(?:\n\n([\s\S]*))?$/.exec(summary??'');
 return found?{by:found[1]??null,note:found[2]?.trim()||null}:null;
}

/** When the Card was next completed after `event`, or null. @param {readonly import('./engine/board.mjs').EngineEvent[]} events the Card's
 * @param {import('./engine/board.mjs').EngineEvent} event */
export const nextDoneAt=(events,event)=>events.slice(events.indexOf(event)+1).find(later=>later.kind==='completed')?.at??null;

/**
 * Whether gtmworks wrote `line` for `by`: a comment of exactly that line under their name, a person's and no profile's,
 * made at the completion `at` or after it and before the Card's next one (`until`). The Engine's times are whole seconds, and
 * a line is written straight after its completion: one of the next completion's own second is that one's, not this one's.
 * @param {string} line @param {string} by
 * @param {{comments:readonly {author:string,body:string,at:number|null}[],at:number|null,until:number|null,isProfile:(name:string)=>boolean}} card
 */
export const writtenBy=(line,by,{comments,at,until,isProfile})=>!isProfile(by)&&at!=null
 &&comments.some(comment=>comment.author===by&&comment.body===line&&comment.at!=null&&comment.at>=at&&(until==null||comment.at<until));

/**
 * A person's completion as the Card's Activity names it: the closing Run's summary is their line, and the same line is a
 * comment under their name, written at the completion or after it and before the Card's next one. Null for any other
 * (an Agent's own, one whose summary copies the line, a completion with no name to prove).
 * @param {string|null|undefined} summary the closing Run's summary
 * @param {{comments:readonly {author:string,body:string,at:number|null}[],at:number|null,until:number|null,isProfile:(name:string)=>boolean}} card
 * @returns {{by:string,note:string|null}|null}
 */
export function personDone(summary,card) {
 const done=doneByPerson(summary);
 return done?.by&&writtenBy(doneByLine(done.by),done.by,card)?{by:done.by,note:done.note}:null;
}
