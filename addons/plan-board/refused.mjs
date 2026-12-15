/**
 * A request the Plan board refuses (#1368), with the HTTP status and the word its page shows for it, and what else its
 * answer says (`detail`): a description saved over a newer text is refused with that text (#3421).
 */
export class Refused extends Error {
 /** @param {number} status @param {string} reason @param {Record<string,unknown>} [detail] */
 constructor(status,reason,detail) { super(reason); this.status=status; this.reason=reason; this.detail=detail; }
}
