export const kanbanBoard = {
  routes: {
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/kanban/route.ts': { GET: 'public' },
    'app/api/screens/new-task/route.ts': { GET: 'public' },
    // The Company's boards (#2162): any Member lists them for the switcher; an Administrator or a Manager makes, renames
    // and deletes one, exports one and imports one, and the server refuses every other Role.
    'app/api/board/boards/route.ts': { GET: 'viewer', POST: 'manager', PATCH: 'manager', DELETE: 'manager' },
    'app/api/board/boards/export/route.ts': { POST: 'manager' },
    'app/api/board/boards/import/route.ts': { POST: 'manager' },
    // The board's Cards (spec #831, #834): any Member reads the Company's Engine's Kanban board; a Card of an Agent hidden
    // from them is left out by company_app_agents.
    'app/api/board/route.ts': { GET: 'viewer' },
    // Every board of the Company's Engine at once (#3338): what waits on the reader and the Agents' week read the Cards of
    // all of them, each naming its board; any Member reads it, and a Card of an Agent hidden from them is left out, as it is
    // on the board itself.
    'app/api/board/every/route.ts': { GET: 'viewer' },
    // A Card opened over the board (#835): any Member reads it whole from the Engine; one of an Agent hidden from them is missing.
    'app/api/board/card/route.ts': { GET: 'viewer' },
    // The Engine's own model options for a Task's override (#2158): any Member reads them, a Viewer included.
    'app/api/board/card/models/route.ts': { GET: 'viewer' },
    // A Task's worker log (#2158): any Member who sees the Task reads its last bytes, a Viewer included.
    'app/api/board/card/log/route.ts': { GET: 'viewer' },
    // Talking to the work on a Card (#838): an Owner, a Manager or a Contributor comments under their name, answers its
    // Agent's question, stops its open Run and lets a stopped Card go on; a Viewer reads the comments and writes none.
    'app/api/board/card/comments/route.ts': { POST: 'contributor' },
    'app/api/board/card/run/route.ts': { POST: 'contributor' },
    // A review a person decides (#839; ADR 0050 item 6, #3678): any Member who may write, an Owner, a Manager or a
    // Contributor, passes a Card that waits on a review, or sends it back with a reason; a Viewer reads who decided it and
    // decides nothing.
    'app/api/board/card/review/route.ts': { POST: 'contributor' },
    // A Task recovered from its window (#2159): an Owner, a Manager or a Contributor Specifies or Decomposes a Task in Triage,
    // reclaims or reassigns one its warning flags name, ends a running Run, and turns each notification toggle the Engine
    // shows on or off; a Viewer has none of these controls and is refused before the Engine is asked.
    'app/api/board/card/triage/route.ts': { POST: 'contributor' },
    // A rough guess of a Task's work (#4908), before or after it is made: it asks a model, so a Viewer asks for none.
    'app/api/board/card/estimate/route.ts': { POST: 'contributor' },
    'app/api/board/card/recover/route.ts': { POST: 'contributor' },
    'app/api/board/card/notify/route.ts': { GET: 'contributor', POST: 'contributor' },
    // A Card's files (#843, #2158): an Owner, a Manager or a Contributor adds a file to a Card and removes one of its own
    // attachments; any Member who sees the Card downloads its files, a person's and those its Agent named, a Viewer included,
    // and opens one the Library previews in its read-only preview (#2984).
    'app/api/board/card/files/route.ts': { POST: 'contributor', DELETE: 'contributor' },
    'app/c/[slug]/files/board/[card]/[file]/route.ts': { GET: 'viewer' },
    'app/c/[slug]/files/board/[card]/[file]/preview/route.ts': { GET: 'viewer' },
    // New task and a Task's Assignee (#836; ADR 0050 item 5): an Owner, a Manager or a Contributor reads whom a Task may
    // be given to, makes a Task on the Company's Engine and gives one to an Agent or nobody; the row's policies check it
    // again.
    'app/api/board/cards/route.ts': { GET: 'contributor', POST: 'contributor', PATCH: 'contributor' },
    // A Task changed after it is made (#837): its title, description, a to-do, its column, the Tasks it waits for and its
    // Business line (#1162), by an Owner, a Manager or a Contributor.
    'app/api/board/card/edit/route.ts': { PATCH: 'contributor' },
    // The board's archive (#842): any Member reads the archived Cards; an Owner, a Manager or a Contributor archives and
    // restores them on the Company's Engine. A Viewer is refused before the Engine is asked.
    'app/api/board/archive/route.ts': { GET: 'viewer', POST: 'contributor', PATCH: 'contributor' },
    // The bulk bar's acts (#2160; ADR 0050 item 6): an Owner, a Manager or a Contributor sets the status, the priority or the Agent
    // of, or archives, several Tasks at once with the Engine's own bulk act. A Viewer is refused before the Engine is asked.
    'app/api/board/bulk/route.ts': { POST: 'contributor' },
    // A Task deleted for good (#2161; ADR 0050 items 3 and 6): an Owner or a Manager alone, from the Trash zone, the Task window or the
    // bulk bar. Its comments, files and Runs go with it. A Contributor and a Viewer are refused before the Engine is asked.
    'app/api/board/delete/route.ts': { DELETE: 'manager' },
    // "Start ready tasks" (#2156): one dispatcher tick on the Company's Engine, now, by an Owner, a Manager or a Contributor.
    // A Viewer is refused before the Engine is asked.
    'app/api/board/dispatch/route.ts': { POST: 'contributor' },
    // The board's orchestration (spec #2118, #2163; ADR 0050 item 6): an Administrator alone reads the settings and the
    // Agents' roster, changes a setting, writes an Agent's description or asks the Engine's describer for one. A Manager, a
    // Contributor and a Viewer are refused before the Engine is asked; is_company_owner checks the Role again in
    // lib/company-orchestration.mjs, and the description write is the Agent's page's own About, which check_agent_setting
    // checks once more.
    'app/api/board/orchestration/route.ts': { GET: 'owner', PUT: 'owner' },
    'app/api/board/orchestration/description/route.ts': { PATCH: 'owner', POST: 'owner' },
  },
};
