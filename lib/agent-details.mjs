/**
 * @template {{id:number, created_at:string}} T @param {T[]} rows @param {string} since @param {number} [n]
 */
export function latestActivity(rows, since, n = 3) {
 return rows.filter(row => Date.parse(row.created_at) >= Date.parse(since))
  .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id).slice(0, n);
}

/** @param {string} agent */
export const agentLogFilter = agent => `and(actor_kind.eq.agent,actor_id.eq.${agent}),agent_id.eq.${agent}`;

// The panel's tabs; `?tab=` names the one shown first. Memory opens with the Agent's own notes (#350).
const detailsTabs = ['activity', 'tasks', 'files', 'memory', 'log'];
/** @param {unknown} value */
export const pickTab = value => detailsTabs.find(tab => tab === value) ?? 'activity';

// A file's size as the reference writes it (86 KB, 12.4 MB), in Latin digits in both languages.
/** @param {number} bytes */
export function fileSize(bytes) {
 const [value, unit] = bytes >= 1048576 ? [bytes / 1048576, 'MB'] : bytes >= 1024 ? [bytes / 1024, 'KB'] : [bytes, 'B'];
 return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: unit === 'MB' ? 1 : 0 }).format(value)} ${unit}`;
}

/**
 * Whom a new Agent's empty chat says it works with (#170, #1455; design-reference: newAgentEmptyHTML's kind), by one rule
 * for every reader: "you" in a Company worked alone, or when no other active Member sees it; "the whole team" only when
 * every active Member sees it; "part of the team" otherwise. The database answers both facts (agent_audience), since
 * only an Administrator reads other Members' access rows.
 * @param {{alone:boolean, others:boolean, everyone:boolean}} facts whether another active Member sees the Agent, and
 * whether every active Member does
 * @returns {'you'|'part'|'team'}
 */
export function worksWith({ alone, others, everyone }) {
 if (alone || !others) return 'you';
 return everyone ? 'team' : 'part';
}

// The Agent's open Turns on the Engine's socket (#1473, #1511, #1606), in anyone's Conversation, as the owner holds them
// (lib/open-turns-read.mjs: read from the owner in a page process too, #3532): the Conversations to look up among the
// reader's own (`privateOpen`: a Team chat's Turn, #2081, is held under a key that is no Conversation's id, and no
// Member's own), and the "Working now" row's Run once that lookup answers (`run`): its start is the earliest of them, and
// it is the reader's own when one of them is among their rows. No open Turn, no Run.
/** @param {{conversation:string,agent:string,since:number|null,team:boolean}[]} turns @param {string} agent */
export function agentTurns(turns, agent) {
 const own = turns.filter(turn => turn.agent === agent);
 const since = Math.min(...own.map(turn => turn.since ?? Infinity));
 return {
  privateOpen: own.filter(turn => !turn.team).map(turn => turn.conversation),
  /** @param {boolean} mine @returns {{startedAt?:string,mine:boolean}|undefined} */
  run: mine => own.length ? { startedAt: Number.isFinite(since) ? new Date(since).toISOString() : undefined, mine } : undefined,
 };
}
