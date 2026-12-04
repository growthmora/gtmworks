// The status each lifecycle event of the Engine's Kanban leaves a Card in (hermes_cli/kanban_db.py _append_event), by the
// event's kind. lib/engine/board.mjs reads the status a Card had when it was archived with it, and the Card window
// reads a restore from the archive with it (lib/company-card-restores.mjs).
/** @type {Record<string,string>} */
export const statusAfter={claimed:'running',completed:'done',blocked:'blocked',gave_up:'blocked',review_requested:'review',scheduled:'scheduled',
 unblocked:'ready',promoted:'ready',promoted_manual:'ready',changes_requested:'ready',review_reopened:'ready',reclaimed:'ready',crashed:'ready',timed_out:'ready',
 spawn_failed:'ready',dependency_wait:'todo',descendant_invalidated:'todo'};
