import { createHash } from 'node:crypto';

// The question an Agent leaves for a person (#5559) as the fake Engine runs it: the same call of gtmworks's own route that
// lib/engine/gtmworks-plugin/questions.py makes, so a browser spec's question is kept by the real server for the real person. The
// tool itself, with what it says to the Agent, is plugin-questions.test.mjs's.
/** @param {string} call @param {Record<string,any>} ask @param {{address:string,key:string,profile:string,turn:string,by:object}} run */
export async function questionCall(call, ask, { address, key, profile, turn, by }) {
 const answer = await fetch(`${address}/api/agent-question-tool`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'x-gtmworks-profile': profile, 'content-type': 'application/json' }, body: JSON.stringify({ call, by, turn, ask }) });
 return { status: answer.status, read: await answer.json().catch(() => null) };
}
/** One use of the tool: its answer, as the plugin gives it. @param {Record<string,any>} args @param {Parameters<typeof questionCall>[2]} run */
export async function questionTool(args, run) {
 const { do: call = 'leave', ...given } = args; const day = given.closes_on;
 const ask = { ...given, ...(day ? { closes_at: new Date(Date.parse(day) + 86_400_000).toISOString() } : {}), ...(call === 'leave' ? { key: `auto:${createHash('sha256').update(JSON.stringify([run.turn, args])).digest('hex').slice(0, 48)}` } : {}) };
 const { status, read } = await questionCall(call, ask, run);
 return status === 200 ? { success: true, question: read.question.id, state: read.question.state } : { success: false, reason: read?.error, error: read?.error ?? String(status) };
}
