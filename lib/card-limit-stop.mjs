// Why a Card stopped after failed Runs (#2984): the provider's usage limit, or anything else. The Engine stops a Task once
// `failure_limit` Runs in a row did not succeed (hermes_cli/kanban_db_dispatch.py, two by default). A Run the provider's
// limit ended is the Engine's `rate_limited` outcome when its worker exited with the limit's own code; one whose worker
// was cut short while the provider refused it (the played-user round of 2026-12-12: `exited with code 130`, its last
// output `HTTP 429: … usage limit reached (weekly, resets in 1d 14h)`) is a `crashed` Run whose error carries the
// provider's words. Either is read as the limit when it is the Card's last Run, so the Card window can say the limit
// stopped it, and Continue before the reset stops the same way.
//
// When the limit resets is read from the same error, in the grammars the Engine itself reads a provider's reset in
// (agent/retry_utils.py RETRY_DELAY_PATTERNS: `retry after N s`, `resets_in_seconds: N`, `resets in 4hr 5min`), with
// days too, as the provider in that round wrote them, and as the Engine's own words write it (agent/error_classifier.py,
// agent/account_usage.py): an approximate wait (`resets in ~121h`), or a clock time with its wait beside it (`Limit
// resets at 14:05 (in 120h 58m).`), whose wait is read and whose clock time, in a zone nobody named, is not. The reset is
// the Run's end plus that wait; none when the error does not say. The Engine's error itself is never sent: it names a process, a provider's console and its account.

// The provider's own words for a limit (the Engine's quota words, kanban_db_dispatch.py _RESPAWN_BLOCKER_RE, less its
// sign-in and permission ones, which are not a limit that resets). A 429 counts as an HTTP status only (`HTTP 429`,
// `status 429`, `429 Too Many Requests`), never a bare number such as a traceback's `line 429`.
export const providerLimit=/\b(?:HTTP(?:\/[\d.]+)?|status(?:[\s_-]?code)?|error(?:[\s_-]?code)?|code)\W{0,3}429\b|\b429\W{0,3}too\s+many\s+requests|\busage[\s_-]?limit|\brate[\s_-]?limit|\bquota\b/i;
const retryAfter=/retry\s+(?:after\s+)?(\d+(?:\.\d+)?)\s*(?:sec|secs|seconds|s\b)/i;
const resetsInField=/resets_in_seconds\W{1,4}(\d+(?:\.\d+)?)/i;
const resetsIn=/(?:resets?\s+in|\(in)\s+~?\s*(?:(\d+(?:\.\d+)?)\s*(?:d|day|days)\b\s*)?(?:(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b\s*)?(?:(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)\b\s*)?(?:(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b)?/i;

/** The seconds until a provider's limit resets, as its error says, or null. @param {string} text @returns {number|null} */
export function resetWait(text) {
 const after=retryAfter.exec(text); if(after) return Number(after[1]);
 const field=resetsInField.exec(text); if(field) return Number(field[1]);
 const said=resetsIn.exec(text);
 if(!said||!said.slice(1).some(Boolean)) return null;
 const [days,hours,minutes,seconds]=said.slice(1).map(part=>Number(part??0));
 return days*86400+hours*3600+minutes*60+seconds;
}

/**
 * The provider's limit a Card stopped on, from its last Run: when the limit resets (epoch seconds), or null when its error
 * does not say; null for a Run any other cause ended.
 * @param {{state:string,error:string|null,endedAt:number|null}} last the Card's last Run, its state as the Card window reads it
 * @returns {{resetsAt:number|null}|null}
 */
export function limitStop(last) {
 const error=last.error??'';
 if(last.state!=='limited'&&!(last.state==='failed'&&providerLimit.test(error))) return null;
 const wait=resetWait(error);
 return {resetsAt:wait!=null&&last.endedAt!=null?Math.round(last.endedAt+wait):null};
}
