// Whether a tool call's result came from asking a person's permission (#4167): the pinned Engine writes one of these
// lines only after its gate held the call for a human answer (tools/approval.py, _GateSpec and _human_decision;
// terminal_tool.py _run_approval_guards). An auto-approval (smart approval or an allowlist entry) and a block that asked
// nobody (a deny rule, cron or another unattended run, a repeated read, a smart denial) are no request, so neither a Team
// chat's past cards nor a private Conversation's words draw them as one.
/** @typedef {'allowed'|'denied'|'closed'} AskedOutcome */

const allowed=/^Command required approval \(.+\) and was approved by the user\./;
const denied=/^BLOCKED: (?:User denied |(?:Command|Action|execute_code script) denied by user\.|write to protected .* was denied by the user\.)/;
const closed=/^BLOCKED: (?:(?:Command|Action|execute_code script) timed out without user response\.|.*timed out without (?:a )?user response\.|(?:Command|Action|execute_code script) approval was withdrawn before the user answered|write to protected .* approval was withdrawn before the user answered)/;

/** What asking a person ended in, or null when nobody was asked.
 * @param {Record<string, unknown>|null} result @returns {AskedOutcome|null} */
export function askedOutcome(result) {
 if(!result) return null;
 if(typeof result.approval==='string'&&allowed.test(result.approval)) return 'allowed';
 const error=typeof result.error==='string'?result.error:'';
 if(denied.test(error)) return 'denied';
 if(closed.test(error)) return 'closed';
 return null;
}
