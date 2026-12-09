// The status each lifecycle event of the Engine's Kanban leaves a Card in (hermes_cli/kanban_db.py _append_event), by the
// event's kind. lib/engine/board.mjs reads the status a Card had when it was archived with it, and the Card window
// reads a restore from the archive with it (lib/company-card-restores.mjs). A block loop leaves a Card in `triage` for a
// person (#1883): statusLeft marks that triage, so a restore knows it waited on a person and is no idea (#1971).
/** @type {Record<string,string>} */
export const statusAfter={claimed:'running',completed:'done',blocked:'blocked',gave_up:'blocked',review_requested:'review',scheduled:'scheduled',
 block_loop_detected:'triage',unblocked:'ready',promoted:'ready',promoted_manual:'ready',changes_requested:'ready',review_reopened:'ready',reclaimed:'ready',crashed:'ready',timed_out:'ready',
 spawn_failed:'ready',dependency_wait:'todo',descendant_invalidated:'todo'};

// The marker statusLeft leaves for a Card the Engine handed to a person after a block loop: its board status is `triage`,
// but it waits on a person, where a person's own triage is an idea. A restore of it comes back stopped, as a blocked
// Card does, and the Card window reads its restore as one act.
export const blockLoopTriage='triage:block-loop';

/**
 * The status a lifecycle event leaves a Card in, `was` for one that moves it nowhere: statusAfter's status, with a block
 * loop's triage carrying its marker so a restore can tell the two triages apart.
 * @param {{kind:string}} event @param {string|null} was
 */
export function statusLeft(event,was) {
 return event.kind==='block_loop_detected'?blockLoopTriage:statusAfter[event.kind]??was;
}
