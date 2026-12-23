// Archiving Cards (#670, #671, #672) and Conversations (#674) asks and answers in one shape.
//
// One thing archiving would stop: the Agent working (`run`), what it waits on people for (a question, a permission
// request, a handed step), or the approval a Card waits for. `about` is what it is in (a Card's id, a Conversation's
// id); `title` names it in the one confirmation (the Card's or the Conversation's title). `agent` and `agent_id` are
// null for an Agent hidden from the reader, whom the confirmation calls "An Agent".
export type ArchiveStopKind='run'|'question'|'permission'|'hand'|'approval';
export type ArchiveStop={about:string,kind:ArchiveStopKind,title:string,agent:string|null,agent_id:string|null};
// What each archive action is asked: what archiving would stop, the archive itself, or the restore.
export type ArchiveIntent='stops'|'archive'|'restore';
// How each answers: what would stop; the ones it archived or restored (one left as it was, because it changed meanwhile
// or the person may not change it, is not among them), with the archive's `version` where its Undo names it (Cards:
// an Undo restores only what that archive archived); or refused, when none changed, with `engine: 'down'` when the
// Engine that keeps the mark did not answer (Conversations, #1098).
// `pinned`: the ones of the reader's own that were pinned as the archive took them (Conversations, #4324), which its Undo pins again.
// `unpinned`: a restore that was to pin some again (a Conversation's Undo, #4435) and could not.
export type ArchiveAnswer<Id>={state:'stops',stops:ArchiveStop[]}|{state:'done',done:Id[],version?:string,pinned?:Id[],unpinned?:true}|{state:'refused',engine?:'down'};
export const archiveIntents:readonly ArchiveIntent[]=['stops','archive','restore'];
