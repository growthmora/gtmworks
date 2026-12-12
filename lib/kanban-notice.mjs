// The Engine's Kanban notice (#844, #2882): when a Task made from a Conversation completes, blocks, is handed for review or its
// worker stops, the Engine's Kanban notifier writes its own message into that Conversation's session and wakes the Agent to
// answer it (`gateway/kanban_watchers_notifier.py`, `notify+wake`, the only mode a stateless chat gets). The message is the
// Engine's, never the person's words: it is drawn as an Engine line saying what happened to which Task, so the Agent's answer
// under it has its cause on the screen.
//
// `kanbanNotice` answers what the page draws, kept as the `notice` of a ConversationMessage (lib/conversations.ts).
// Its words are the pinned Engine's own (`locales/en.yaml`, `gateway.kanban.wake`):
//   "[kanban] Task {task_id} {status}.\nTitle: {title}\nAssignee: @{assignee}\nBoard: {board}\n\n…"
// where {status} is one or more of the phrases below, joined by ", ".

/** @typedef {'completed'|'gaveUp'|'crashed'|'timedOut'|'blocked'|'review'|'changes'|'triage'|'changed'} KanbanState */
/** @typedef {{task:string,title:string,state:KanbanState}} KanbanNotice */

const head=/^\s*\[kanban\] Task (\S+) /;
/** @type {readonly [string,KanbanState][]} The Engine's status phrases, as `gateway.kanban.wake.<kind>` words them. */
const phrases=[
 ['completed','completed'],
 ['gave up (retries exhausted)','gaveUp'],
 ['crashed (worker exited); dispatcher will retry','crashed'],
 ['timed out; dispatcher will retry','timedOut'],
 ['blocked; needs attention','blocked'],
 ['handed off for review; the implementation is done','review'],
 ['review requested changes (BLOCK); implementation is not approved','changes'],
 ['routed to triage after repeated blocks; orchestration attention needed','triage'],
];

/** Whether a message's words are the Engine's Kanban notice. @param {string} text */
export const isKanbanNotice=text=>head.test(text);

/** The notice's Task, its title and what happened to it; null for any other words. A status the pinned Engine does not word
 * (a later release's) is `changed`, which the page draws as the Task having changed.
 * @param {string} text @returns {KanbanNotice|null} */
export function kanbanNotice(text) {
 const found=head.exec(text);
 if(!found) return null;
 const [first='',...lines]=text.slice(found[0].length).split('\n');
 const status=first.replace(/\.\s*$/,'');
 // Several events of one Task in one notice are joined: the first the Engine named is the one drawn.
 const named=phrases.map(([words,state])=>({at:status.indexOf(words),state})).filter(each=>each.at>=0).sort((one,two)=>one.at-two.at)[0];
 const title=lines.find(line=>line.startsWith('Title: '))?.slice('Title: '.length).trim()??'';
 return {task:found[1],title,state:named?.state??'changed'};
}
