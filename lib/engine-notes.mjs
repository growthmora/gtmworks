// The Engine's own `user` rows that are no one's words (#4477): it tells the Agent of a change by writing a message in the
// session as the person's, with its kind in `display_kind`. The note stays in the session and the Agent reads it; gtmworks
// draws none of it, starts no turn at it, and never takes it as a person writing again.

/** The note of a model switched or a personality set (pinned v0.23.0, tui_gateway/server.py _append_model_switch_marker and
 * agent_callbacks.py _apply_personality_to_session). @param {any} message */
export const switchNote=message=>message?.role==='user'&&(message.display_kind==='model_switch'||message.display_kind==='personality_switch');
/** Any of the Engine's notes: a switch's, or the one a Turn its restart cut is run again with (`auto_continue`, #1486), whose
 * reply answers the message before it. @param {any} message */
export const engineNote=message=>switchNote(message)||message?.role==='user'&&message.display_kind==='auto_continue';

// The Engine's session list and its search answer a row's words with no kind, so there a switch's note is known by its own
// fixed words. The list gives a message's opening; search gives a window that may start anywhere in it.
// shortcut: a search window that falls wholly inside a long personality's words has none of these and is still listed;
// upgrade when the Engine's search names the kind of the row it matched.
const opening=/^\[System: The (?:active model for this chat has changed to |user has (?:changed the assistant's personality|cleared the personality overlay)\b)/;
const inside=/\[System: The (?:active model for|user has (?:changed|cleared))|active model for this chat has changed to|use this runtime metadata when answering|answering questions about what model\/provider is active|user has changed the assistant's personality|adopt the following persona and respond accordingly|user has cleared the personality overlay|respond in your normal default style\.\]/;
/** Whether a message's opening words are a switch's note. @param {string} text */
export const noteOpening=text=>opening.test(text);
/** Whether a snippet cut from a `user` row is a switch's note. @param {string} text */
export const noteSnippet=text=>inside.test(text);
