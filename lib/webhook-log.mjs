import { randomUUID } from 'node:crypto';

// An Administrator's act on a webhook on an Agent's page, in the Activity log (#5335). The Engine has carried it out already, so
// a line that cannot be written undoes nothing: it is tried again with the act's own key, which makes it one line however often
// it is sent (log_webhook_change), and one still unwritten is said in the server's log, as with a Routine (agent-routines.mjs).
/** @param {any} db the Administrator's own session
 * @param {{company:string,agent:string,did:'made'|'switched_off'|'switched_on'|'deleted',webhook:string}} act
 * @returns {Promise<boolean>} whether the line is written */
export async function logWebhookChange(db, { company, agent, did, webhook }) {
 const entry = { c: company, agent, did, webhook, change: randomUUID() };
 let said = await db.rpc('log_webhook_change', entry);
 for (let attempt = 1; said.error && attempt < 3; attempt++) { await new Promise(done => setTimeout(done, attempt * 250)); said = await db.rpc('log_webhook_change', entry); }
 if (said.error) console.error('Webhook change not logged:', company, agent, did, said.error.message || 'unknown error');
 return !said.error;
}
