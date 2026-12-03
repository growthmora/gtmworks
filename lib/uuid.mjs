// The uuid rule (#1297): what a Company's, a person's, an Agent's or a Conversation's id looks like, in either case. The
// one rule every library, route and action that checks such an id holds to. It imports nothing, so the browser may load
// it, and a library that needs only this rule pulls in nothing else.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `value` is a uuid. @param {unknown} value @returns {value is string} */
export const isUuid=value=>typeof value==='string'&&uuid.test(value);
