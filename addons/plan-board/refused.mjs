/** A request the Plan board refuses (#1368), with the HTTP status and the word its page shows for it. */
export class Refused extends Error {
 /** @param {number} status @param {string} reason */
 constructor(status,reason) { super(reason); this.status=status; this.reason=reason; }
}
