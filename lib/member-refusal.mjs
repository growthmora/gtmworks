// What a refused change on a Member's row of Settings › Members means (#3465): the Team table is drawn once, and another
// tab can remove the Member, lower the reader's own Role, or make the Member an Administrator meanwhile. Each refusal the
// database names is told as what happened, never as one "check permissions" for all: the Member is no longer in the team
// (`memberGone`), the reader's Role no longer lets them change it (`memberNotAllowedNow`), or the row is not as it was
// drawn (`memberRowChanged`). The table is then drawn again from the server (app/member-row-answer.ts). Any other
// refusal is null, and its action answers its own words.

/** The words for a refusal on a Member's row, or null. @param {{code?:string,message?:string}|null|undefined} error */
export function memberRefusal(error) {
 if (!error) return null;
 if (error.message === 'memberNotFound') return 'memberGone';
 if (error.message === 'agentVisibilityNotAllowed' || error.message === 'not permitted to remove members') return 'memberNotAllowedNow';
 // The row is not as it was drawn: the Member made an Administrator meanwhile, or a Role change that reached no row
 // (PostgREST's PGRST116 for `.single()`: the Role it was drawn with changed). A refusal about something else (the main
 // Agent, an Agent gone, a Manager's own row) is its action's own words, never "changed meanwhile".
 if (error.message === 'ownerSeesEveryAgent' || error.code === 'PGRST116') return 'memberRowChanged';
 return null;
}

/** The answers that mean the row drawn is stale, so the table is read again. */
export const staleRowAnswers = Object.freeze(['memberGone', 'memberNotAllowedNow', 'memberRowChanged']);
