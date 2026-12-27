// Why a model call failed in a way a retry cannot fix, read from the words the Engine ends it with (#422, #457, #642):
// a Card's or Routine's Run (lib/engine/runs.mjs) and a Conversation's Turn on the Engine's socket (lib/engine/turns/retry.mjs,
// #1511) read the same words, as the pinned release ends both with the same copy (agent/turn_failure_copy.py). It reads words and calls nothing, so it stands
// outside the driver, where a Task's Run and a Routine's error are read from it too (lib/run-cause.mjs, #5382).

// A Run that failed because its Engine has no model provider at all (#422). The pinned release names the cause only in
// the run's text (api_server_runs.py, _ProviderAuthResolutionError.user_text, around AuthError
// no_provider_configured in hermes_cli/auth.py); that sentence is English in every display language.
// shortcut: a sentence match, as v0.23.0 sends no code; match a code once the pinned release puts one on a failed run.
/** @param {unknown} text */
export const noProvider=text=>typeof text==='string'&&text.includes('is not connected to any AI provider');
// A Run whose model call cannot succeed on a retry says which cause it was (#457): no credit or billing, a refused key
// or sign-in, or a model the provider does not have (agent/turn_failure_copy.py, agent/turn_recovery.py). The text is
// English in every display language.
// shortcut: a sentence match, as v0.23.0 sends no code; match a code once the pinned release puts one on a failed run.
// A Run whose every account ran out (#622): the credential pool had no account left and the Fallback model, when the
// Company has one, ran out too or was not there, so the Engine's retries ended on its rate limit
// (agent/turn_failure_copy.py exhausted_copy: "<provider> rate-limited every one of N attempts", or "is rate-limiting
// requests right now" after one).
// A Run after that, on an account the Engine already marked exhausted, fails at once without a model call (#642,
// measured): the gateway's usage-limit line (gateway/run.py _rate_limit_reply, locales/en.yaml
// gateway.errors.usage_limit_resets), or, from its error path, the plan's usage-limit hint (hint_usage_limit_resets,
// hint_usage_limit). A short rate limit ("is rate-limiting requests. Wait a moment") is not one: a send again can work.
// A model the account cannot use, not one the provider lacks (#2103): Codex with a ChatGPT account says "The '…' model is
// not supported when using Codex with a ChatGPT account.", and the Engine's error surface names the code
// model_entitlement (agent/error_classifier.py); the Turn's end reads either.
// A provider with no sign-in or key left (#4183): its Agent cannot start, and the Engine says no credentials were found
// (hermes_cli/runtime_provider.py _NO_ANTHROPIC_CREDENTIALS_MSG and beside it).
/** @param {string} text @returns {'credit'|'key'|'model'|'access'|null} */
export const refusalOf=text=>/Billing or credits exhausted|credit balance is too low/i.test(text)?'credit'
 :/rejected your (?:API key|sign-in)|\bNo (?:usable |AWS |Anthropic )?credentials found|\bNo Azure Anthropic API key found/i.test(text)?'key'
 :/isn't available on |not supported when using Codex with a ChatGPT account|model_entitlement/i.test(text)?'model'
 :/rate-limited every one of \d+ attempts|is rate-limiting requests right now|usage limit is reached|plan's usage limit has been reached/i.test(text)?'access':null;
// How long until a usage limit resets, in seconds, when the Run's text names it (#642): the Engine's own last line,
// "Limit resets at 19:24 (in 120h 58m)." (agent/turn_failure_copy.py limit_reset_copy), to the minute, else "resets in
// ~121h" or "~45 min" (agent/retry_utils.py format_reset_window, rounded up), or "resets in ~121h" of the error hint.
// The clock time is the Engine's own zone, so only the wait is read. Null when the text names none.
/** @param {string} text @returns {number|null} */
export function resetOf(text) {
 const minutes=(/** @type {string|undefined} */ hours,/** @type {string|undefined} */ more)=>Number(hours??0)*60+Number(more??0);
 const exact=/Limit resets at \d{1,2}:\d{2} \(in (?:(\d{1,5})h )?(\d{1,2})m\)/.exec(text);
 const rough=/resets in ~?(?:(\d{1,5})\s*h\b(?: (\d{1,2})m\b)?|(\d{1,5}) min\b)/.exec(text);
 const wait=exact?minutes(exact[1],exact[2]):rough?minutes(rough[1],rough[2]??rough[3]):0;
 // A week and a day at most: a provider's longest usage window is a week.
 return wait>0&&wait<=8*24*60?wait*60:null;
}

/** A Turn's or Run's failure words read as the cause a retry cannot fix, and the usage's reset when one ran out. Null when
 * the words name none. @param {string} text @returns {{cause:'noModel'|'credit'|'key'|'model'|'access',resetsIn?:number}|null} */
export function modelFailure(text) {
 if(noProvider(text)) return {cause:'noModel'};
 const cause=refusalOf(text); if(!cause) return null;
 const resetsIn=cause==='access'?resetOf(text):null;
 return {cause,...(resetsIn?{resetsIn}:{})};
}
