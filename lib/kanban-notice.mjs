// The Engine's Kanban notice (#844, #2882): when a Task made from a Conversation completes, blocks, is handed for review or its
// worker stops, the Engine's Kanban notifier writes its own message into that Conversation's session and wakes the Agent to
// answer it (`gateway/kanban_watchers_notifier.py`, `notify+wake`, the only mode a stateless chat gets). The message is the
// Engine's, never the person's words: it is drawn as an Engine line saying what happened to which Task, so the Agent's answer
// under it has its cause on the screen.
//
// `kanbanNotices` answers what the page draws, each kept as the `notice` of a ConversationMessage (lib/conversations.ts).
// Its words are the pinned Engine's own (`locales/en.yaml`, `gateway.kanban.wake`):
//   "[kanban] Task {task_id} {status}.\nTitle: {title}\nAssignee: @{assignee}\nBoard: {board}\n\n…"
// where {status} is one or more of the phrases below, joined by ", ".
//
// A private Conversation's session is the chat socket's, whose own poller words the same news its way, with no mark on the row
// (`tui_gateway/session_notifications.py` `_format_kanban_event_text`), one after another when several came together:
//   "✔ [default] @<profile> Kanban {task_id} done — {title}\n<first line of its summary>"
// Only that one names the Task; the others are drawn with the title the Agent made it with (lib/conversation-messages.ts).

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

const told=/^[✔⏸✖⏱🔄] (?:\[[^\]\n]*\] )?(?:@\S+ )?Kanban (t_\S+?):? (.*)$/u;
/** @type {readonly [RegExp,KanbanState][]} The socket's words after "Kanban <task>". */
const ends=[[/^done\b/,'completed'],[/^gave up\b/,'gaveUp'],[/^worker crashed\b/,'crashed'],[/^timed out\b/,'timedOut'],[/^blocked\b/,'blocked'],[/^→ review\b/,'review'],[/^→ triage\b/,'triage']];

/** Whether a message's words are the Engine's Kanban notice. @param {string} text */
export const isKanbanNotice=text=>head.test(text)||told.test(text.split('\n',1)[0]);

/** @param {KanbanNotice[]} notices */
const givenUpAlone=notices=>{
 const over=new Set(notices.filter(each=>each.state==='gaveUp').map(each=>each.task));
 return notices.filter(each=>!over.has(each.task)||each.state!=='crashed'&&each.state!=='timedOut');
};

/** The notice's Tasks, each with its title and what happened to it; none for any other words. A status the pinned Engine does not
 * word (a later release's) is `changed`, which the page draws as the Task having changed. A Task the Engine gave up on is told
 * as given up alone (#5018): the failure before it is named with it, in words that promise a try that will not come.
 * @param {string} text @returns {KanbanNotice[]} */
export function kanbanNotices(text) {
 const found=head.exec(text);
 if(!found) return isKanbanNotice(text)?givenUpAlone(text.split('\n').flatMap(line=>{
  const [,task,what]=told.exec(line)??[];
  return task?[{task,title:/^done — (.*)$/.exec(what)?.[1].trim()??'',state:ends.find(([words])=>words.test(what))?.[1]??'changed'}]:[];
 })):[];
 const [first='',...lines]=text.slice(found[0].length).split('\n');
 const status=first.replace(/\.\s*$/,'');
 // Several events of one Task in one notice are joined: the first the Engine named is the one drawn, but a giving up always is.
 const named=phrases.map(([words,state])=>({at:status.indexOf(words),state})).filter(each=>each.at>=0).sort((one,two)=>Number(two.state==='gaveUp')-Number(one.state==='gaveUp')||one.at-two.at)[0];
 const title=lines.find(line=>line.startsWith('Title: '))?.slice('Title: '.length).trim()??'';
 return [{task:found[1],title,state:named?.state??'changed'}];
}

/** Whether news drawn from the row `from` on names a Task by its id alone whose title is on none of the rows, so older rows are worth a
 * read (#5142). @param {any[]} rows @param {number} from @param {(content:unknown)=>string} textOf */
export const wantsTitle=(rows,from,textOf)=>rows.slice(from).some(row=>row?.role==='user'&&kanbanNotices(textOf(row.content)).some(({task,title})=>!title&&!taskTitle(rows,task,textOf)));

/** The title an Agent made a Task with in this Conversation, for news that names only its id; empty when its call is not among the
 * rows read, and the line then names the id. @param {any[]} rows @param {string} task @param {(content:unknown)=>string} textOf */
export function taskTitle(rows,task,textOf) {
 const made=rows.find(row=>row?.role==='tool'&&textOf(row.content).replace('"task_id": ','"task_id":').includes(`"task_id":"${task}"`))?.tool_call_id;
 const call=made&&rows.flatMap(row=>Array.isArray(row?.tool_calls)?row.tool_calls:[]).find(each=>each?.id===made);
 try { const {title}=JSON.parse(call?.function?.arguments??'{}'); return typeof title==='string'?title.trim():''; } catch { return ''; }
}
