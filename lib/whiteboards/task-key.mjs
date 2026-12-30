import { createHash } from 'node:crypto';

// The key a node's Task is made with at the Engine (#5149, #5425): one Task for one key, whoever asks. A person's press sends it
// (./tasks.mjs), and an Agent that reads the node is told it (./agent-read.mjs) and gives it to the Engine's own kanban_create.
/** The same for every press and every Agent, and another once a person unjoined the node (`past`, ./kinds/topic.mjs).
 * @param {string} board @param {{id:string,data:Record<string,any>}} node */
export function taskKeyOf(board, { id, data }) {
 const said = createHash('sha256').update(JSON.stringify(['whiteboard-task', board, id, data.past ?? ''])).digest('hex');
 return [said.slice(0, 8), said.slice(8, 12), said.slice(12, 16), said.slice(16, 20), said.slice(20, 32)].join('-');
}
