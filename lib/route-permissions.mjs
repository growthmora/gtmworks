// Every server route and server action, and the least a caller must be to reach it. This is the one table: a route
// file or an action that is not in it needs the strongest permission, Owner (requiredFor), and
// tests/route-permissions.test.mjs fails while any route file, method or exported action is missing from it.
//
// The table is a gate in front of the database, not a replacement for it: functions and row-level security still
// decide the finer rules (which approver holds a step, whose conversation it is). A role is read from the database on
// every request (permitted); no role is kept in a cookie or a token claim.

import { roleAtLeast, roleOrder } from './member-roles.mjs';
import { isUuid } from './uuid.mjs';
import { memberRole } from './shared-reads.mjs';

// Member roles from the weakest (lib/member-roles.mjs); a route that needs one accepts it and every stronger one.
export { roleOrder };
// Reached without a place in a Company: anyone (public), any signed-in person, the install's setup code (the route
// checks setupCodeMatches), a first-Owner link's secret (the route keeps only its hash and spends it once, #383), an
// Invite link's secret (the same, #950), a password link's (the same, #954), a Plan card Run's grant, which only the
// Engine's plugin holds while the Run of an Agent mentioned on a Plan card lasts (the route keeps only its hash, #1384), or
// an Outside assistant's bearer token, which the /mcp route proves is an OAuth client's live session (#2134, ADR 0051), or
// a Company's Engine key with the profile a member Agent's Plan board tool runs in, which the route checks against that
// Company's Engine record before it passes the request on as the Agent (#3421, lib/plan-board-member-agent.mjs).
export const outsideCompany = ['public', 'signedIn', 'setupCode', 'ownerLink', 'inviteLink', 'passwordLink', 'runGrant', 'outsideAssistant', 'companyKey'];
// More than a Role: an Administrator of the Company who is also the install owner (#915, decision 0081), the account
// first-run made with the server's setup code (public.install_owner, asked through is_install_owner); or, on an
// install-wide route that names no Company, that install owner alone (#917, decision 0156).
export const beyondRole = ['installOwner'];
// Less than a Role (#1371, ADR 0045): a Guest of the Company, a person with no Role there whom a board Admin invited to its
// Plan boards (public.company_guests, asked through is_company_guest), or any active Member. Only the Plan board needs it.
export const besideRole = ['guest'];

// Route files (from the repository root) and the access each exported method needs.
export const routePermissions = {
  // The Company's own Hermes dashboard (#869, lib/engine-dashboard.mjs): its every page, API route and code file is the
  // install owner's alone, in a Company they are an active Administrator of (#915, decision 0081); anyone else, another
  // Administrator included, gets the missing page. Its sockets, on the web server, ask this same entry, and ask it again
  // while they are open (#870).
  'app/c/[slug]/hermes/[[...path]]/route.ts': { GET: 'installOwner', HEAD: 'installOwner', POST: 'installOwner', PUT: 'installOwner', PATCH: 'installOwner', DELETE: 'installOwner', OPTIONS: 'installOwner' },
  // Settings › Engine logs and system (#3707): the install owner's reads of the Engine's logs, system stats and hooks,
  // and its own doctor, security audit and prompt-size actions. Only an Administrator who is the install owner.
  'app/api/engine-ops/route.ts': { GET: 'installOwner', POST: 'installOwner' },
  // Incoming webhooks that wake one Agent (#3707): any Member who sees the Agent reads them; an Administrator adds,
  // toggles and removes one on the Agent's own Engine profile; the Engine's own routes do the work.
  'app/api/agent-webhooks/route.ts': { GET: 'viewer', POST: 'owner' },
  // The secret of a webhook the main Agent made in a chat (#5330): any Member reads whether it still waits to be copied; an
  // Administrator of that Company copies it, once.
  'app/api/webhook-secret/route.ts': { GET: 'viewer', POST: 'owner' },
  // An outside system's event for one of those webhooks (#4203, ADR 0078): no session; the Agent's Engine checks its
  // signature with the webhook's own secret (lib/agent-events.mjs).
  'app/api/agent-events/[agent]/[webhook]/route.ts': { POST: 'public' },
  // Settings › Providers' sub-agent routing list (#3707): the Engine's own delegation backends for the Company's main
  // Agent profile, read-only for any Member who reaches Settings.
  'app/api/subagent-routing/route.ts': { GET: 'viewer' },
  // An Agent's quick commands (#3707 closing slice): any Member who sees the Agent reads them; an Administrator adds or
  // removes an alias on the Agent's own Engine profile.
  'app/api/agent-quick-commands/route.ts': { GET: 'viewer', POST: 'owner' },
  // Whether the Company's Agents still run an earlier version than the app (#4491), for the line that says so: any Member.
  'app/api/agents-older/route.ts': { GET: 'viewer' },
  // A Conversation's own options and context gauge (#3707 closing slice): any Member reads their Conversation; a writer
  // changes whether its reasoning shows, on the Engine's session alone. Its model, thinking level and fast mode are its own
  // person's from Manager up, to read and to change (#5604), which the route asks of the Role itself (lib/conversation-choice.ts).
  'app/api/conversation-options/route.ts': { GET: 'viewer', POST: 'contributor' },
  // The Plan board Add-on (#1366, ADR 0045, lib/plan-board-gate.mjs): its every page, API route and file is any active
  // Member's of the Company, a Viewer included, and a Guest's of it (#1371); anyone else gets the missing page. Its
  // sockets, on the web server, ask this same entry, and ask it again while they are open. What each Role, and a Guest,
  // may do on a board is the Add-on's to decide, from the Role the gate passes it.
  'app/c/[slug]/plan/addon/[[...path]]/route.ts': { GET: 'guest', HEAD: 'guest', POST: 'guest', PUT: 'guest', PATCH: 'guest', DELETE: 'guest', OPTIONS: 'guest' },
  // The three tools of an Agent mentioned on a Plan card (#1384, lib/plan-board-agent.mjs): reached from the Engine with
  // its Run's grant alone, which acts for the Member who mentioned it on that board and card while the Run lasts.
  'app/api/plan-board/agent/[...tool]/route.ts': { GET: 'runGrant', POST: 'runGrant' },
  'app/api/plan-board/member/[...tool]/route.ts': { GET: 'companyKey', POST: 'companyKey', PATCH: 'companyKey', PUT: 'companyKey', DELETE: 'companyKey' },
  // What an Agent's report on gtmworks's public repository must not tell (#4561, lib/agent-reports.mjs): the same key.
  'app/api/agent-reports/route.ts': { POST: 'companyKey' },
  // Which past sessions an Agent may recall in the chat it is in (ADR 0072, lib/agent-recall.mjs): the same key.
  'app/api/agent-recall/route.ts': { POST: 'companyKey' },
  // Screen notes (#4104, ADR 0077): any Member reads their own and saves, edits, deletes, sends and answers them; an
  // Administrator reads the Company's and approves or drops waiting notes. The database's policies and state machine
  // decide the finer rules again.
  'app/api/screen-notes/route.ts': { GET: 'viewer', POST: 'viewer' },
  'app/api/screen-notes/[id]/route.ts': { PATCH: 'viewer', DELETE: 'viewer' },
  'app/api/screen-notes/[id]/picture/route.ts': { GET: 'viewer' },
  'app/api/screen-notes/[id]/answer/route.ts': { POST: 'viewer' },
  'app/api/screen-notes/[id]/still-not-fixed/route.ts': { POST: 'viewer' },
  'app/api/screen-notes/[id]/decision/route.ts': { POST: 'owner' },
  'app/api/screen-notes/send/route.ts': { POST: 'viewer' },
  // An Outside assistant (ADR 0051, #2134): the MCP server a client reaches with its own OAuth token. The route proves the
  // token is an OAuth client's live session, then each tool asks the same Role rules as the browser route it mirrors.
  'app/mcp/route.ts': { GET: 'outsideAssistant', POST: 'outsideAssistant', DELETE: 'outsideAssistant' },
  // The OAuth protected resource metadata a client reads from the /mcp address alone (#2134, ADR 0051), at the
  // /.well-known path the proxy rewrites here (a folder cannot start with a dot).
  'app/well-known/oauth-protected-resource/[[...path]]/route.ts': { GET: 'public' },
  // The code its lazily loaded pages ask for at the root, for the install owner whose dashboard page asked for it.
  'app/assets/[...path]/route.ts': { GET: 'installOwner', HEAD: 'installOwner' },
  // An Agent's Library (#194): the Owner and Managers read its own Engine profile's work folder; the download beside
  // each file is refused to a Member below Manager too. The same people delete a file or an empty folder of its generated
  // images or videos (#1260), and upload a file (PUT), make a folder (POST) and delete one in its work folder (#1263);
  // check_library_change checks that Role and that they see the Agent again.
  'app/api/agent-files/route.ts': { GET: 'manager', DELETE: 'manager', POST: 'manager', PUT: 'manager' },
  'app/c/[slug]/agent-files/[agent]/route.ts': { GET: 'manager' },
  // A file opened in the Library's preview (#195): the same people, and the same refusal below Manager.
  'app/api/agent-files/preview/route.ts': { GET: 'manager' },
  // A person's projects (#1497): an Agent's folder opened as a project, its name, colour, active and hidden marks, its
  // deletion and its idea, for whoever writes Conversations (a Viewer has none); lib/conversation-projects.mjs checks
  // conversation_can_write and that they see the Agent again. Every act is the Engine's own, on the Agent's profile.
  'app/api/projects/route.ts': { GET: 'contributor', POST: 'contributor' },
  // Any Member may ask; open_hermes_agent clears the "new" mark only for the Agent's own requester.
  'app/api/agent-opened/route.ts': { POST: 'viewer' },
  // The made-Agent toast is kept once for the Agent's own requester; mark_agent_toast_shown answers false to anyone else.
  'app/api/agent-toast/route.ts': { POST: 'viewer' },
  // A made Agent's birth is kept once for the Agent's own requester (#701); mark_agent_born answers false to anyone else.
  'app/api/agent-born/route.ts': { POST: 'viewer' },
  // Copying an Agent between Companies as a file (#3998): an Administrator exports one and imports it in another
  // Company where they are also an Administrator. Every other Role is refused before the Engine is asked.
  'app/api/agent-export/route.ts': { POST: 'owner' },
  'app/api/agent-import/route.ts': { POST: 'owner' },
  // An Agent's About on its page (#161): Owner and Manager; check_agent_setting checks that Role and that they see the
  // Agent again, and log_agent_setting writes the Company log's row.
  'app/api/agent-page/route.ts': { POST: 'manager' },
  // Stop what an Agent is running now from its page (#3997): Owner and Manager alone. The server stops the Agent's open
  // Turns with the Engine's own stop and names no Conversation.
  'app/api/agent-stop/route.ts': { POST: 'manager' },
  // The Voice section's Listen (#162): Owner and Manager, as the sound is made on the Agent's profile; speakAgentSample
  // and check_agent_setting check that Role and that they see the Agent again on the server.
  'app/api/agent-speak/route.ts': { POST: 'manager' },
  // An Agent's memory (#350): any Member reads the notes of an Agent they are shown; only the Owner clears them
  // (hold_agent_change checks it again). A note is edited by an Owner or Manager (#191) and forgotten by the Owner
  // alone, each checked again by hold_agent_change.
  'app/api/agent-memory/route.ts': { GET: 'viewer', POST: 'owner', PUT: 'manager', DELETE: 'owner' },
  'app/api/agent-memory-settings/route.ts': { GET: 'viewer', POST: 'owner' },
  'app/api/agent-learning/route.ts': { GET: 'viewer', POST: 'manager' },
  // An Agent's Advanced settings (#1211): every setting the Engine publishes for its profile, for an Administrator alone.
  // Another Member is offered no such tab (lib/settings-sections.mjs agentTab) and is refused here.
  'app/api/agent-advanced-settings/route.ts': { GET: 'owner' },
  // An Agent's standing permissions (#166): an Owner or a Manager revokes one; check_permission_revoke and
  // log_permission_revoked check that Role and that they see the Agent again. Everyone who sees it reads the rows on the page.
  'app/api/agent-permissions/route.ts': { GET: 'viewer', POST: 'manager' },
  // One for a whiteboard (#5427): whoever sees the Agent reads it, an Administrator alone gives, allows again or takes back;
  // check_permission_giver checks that again, and that a person signed in to gtmworks asks.
  'app/api/agent-permissions/whiteboard/route.ts': { GET: 'viewer', POST: 'owner' },
  // Several of the app's reads in one request (#4510): each is answered by its own route, with the check it has in this table.
  'app/api/reads/route.ts': { GET: 'signedIn' },
  // What a whole screen is drawn from (#5781, ADR 0115): anyone may ask, and the screen's own read, the one its page calls,
  // decides from the session and the Role: signed out is sent to sign in, another Company's person is told "not found".
  'app/api/screens/conversation/route.ts': { GET: 'public' },
  'app/api/screens/conversations/route.ts': { GET: 'public' },
  'app/api/screens/team-chat/route.ts': { GET: 'public' },
  'app/api/screens/plan/route.ts': { GET: 'public' },
  'app/api/screens/plan-run/route.ts': { GET: 'public' },
  'app/api/screens/whiteboard/route.ts': { GET: 'public' },
  'app/api/screens/whiteboards/route.ts': { GET: 'public' },
  'app/api/screens/agents/route.ts': { GET: 'public' },
  'app/api/screens/agent/route.ts': { GET: 'public' },
  'app/api/screens/skills/route.ts': { GET: 'public' },
  'app/api/screens/library/route.ts': { GET: 'public' },
  'app/api/screens/frame/route.ts': { GET: 'public' },
  'app/api/screens/home/route.ts': { GET: 'public' },
  'app/api/screens/inbox/route.ts': { GET: 'public' },
  'app/api/screens/kanban/route.ts': { GET: 'public' },
  'app/api/screens/log/route.ts': { GET: 'public' },
  'app/api/screens/new-chat/route.ts': { GET: 'public' },
  'app/api/screens/new-task/route.ts': { GET: 'public' },
  'app/api/screens/numbers/route.ts': { GET: 'public' },
  'app/api/screens/routine-run/route.ts': { GET: 'public' },
  'app/api/screens/section/route.ts': { GET: 'public' },
  'app/api/screens/settings/route.ts': { GET: 'public' },
  'app/api/screens/settings-section/route.ts': { GET: 'public' },
  // A server action by its name, for the Device app (#5783): each asks its own line of `actionPermissions` below.
  'app/api/actions/[name]/route.ts': { POST: 'public' },
  // An Agent's Screen (#712): any Member reads the state and the picture of an Agent they are shown; "Wake it" is for a
  // Member who is not a Viewer, and check_screen_wake checks that Role and that they see the Agent again.
  'app/api/agent-screen/route.ts': { GET: 'viewer', POST: 'contributor' },
  'app/api/agent-screen/picture/route.ts': { GET: 'viewer' },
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
  // An Agent's Routines (#31): the Owner and Managers make, reschedule, pause, resume, run now and delete one on the
  // Agent's own Engine profile, and change its text, its model and its Skills (#1258); check_routine_change checks that Role again and log_routine_change logs each change.
  // Any Member reads the Routines of an Agent they are shown, for its details (#205).
  'app/api/agent-routines/route.ts': { GET: 'viewer', POST: 'manager' },
  // Numbers' ad spend (#4198), read from the Company's Meta Ads app: money, so an Administrator's and a Manager's alone. Which
  // ad accounts are the Company's is an Administrator's to pick, and the App's list of them, which may name other
  // businesses the sign-in sees, an Administrator's to read.
  'app/api/numbers/spend/route.ts': { GET: 'manager' },
  'app/api/numbers/accounts/route.ts': { GET: 'owner', POST: 'owner' },
  // Its leads, sales and revenue (#4199), from the Company's Odoo app: read as the spend is. What counts as a sale and as a
  // lead is an Administrator's to set.
  'app/api/numbers/sales/route.ts': { GET: 'manager', POST: 'owner' },
  // The same spend, leads and sales by day and by channel (#4201): read as the figures are.
  'app/api/numbers/charts/route.ts': { GET: 'manager' },
  // The campaigns table and a campaign's ads (#4200), from the same two Apps: money, so read as the spend is.
  'app/api/numbers/campaigns/route.ts': { GET: 'manager' },
  'app/api/numbers/campaigns/ads/route.ts': { GET: 'manager' },
  // Which Google Analytics property the campaigns' visits are read from (#5160): an Administrator's, as the ad accounts are.
  'app/api/numbers/property/route.ts': { GET: 'owner', POST: 'owner' },
  // How the Company lays out those figures' tiles (#4202): for the same people, who alone see them.
  'app/api/numbers/layout/route.ts': { POST: 'manager' },
  // Whiteboards (#5050, ADR 0091): any Member reads their own and the shared ones, who may make a Task makes and changes
  // them; which board a person may see, share or delete is the database's to say (public.whiteboard_...).
  'app/api/whiteboards/route.ts': { GET: 'viewer', POST: 'contributor' },
  'app/api/whiteboards/[board]/route.ts': { GET: 'viewer', PATCH: 'contributor', POST: 'contributor', DELETE: 'contributor' },
  // Its images (#5052), and how the work its nodes are joined to is going (#5053): each Task and Plan card as the person may read it.
  'app/api/whiteboards/[board]/images/route.ts': { POST: 'contributor' },
  'app/api/whiteboards/[board]/images/[image]/route.ts': { GET: 'viewer' },
  // A node made into a Task that waits for others' (#5149), for who may make one by its own form.
  'app/api/whiteboards/[board]/tasks/route.ts': { POST: 'contributor' },
  // What an Agent did in its last turn on one, taken back by who may change it (#5051).
  'app/api/whiteboards/[board]/turn/route.ts': { GET: 'contributor', POST: 'contributor' },
  // Agreeing to a node, keeping it, stopping it, taking one back, and its owner and day (#5241): a person's alone, by the board's rule.
  'app/api/whiteboards/[board]/marks/route.ts': { GET: 'contributor', POST: 'contributor' },
  // The whiteboard tools of an Agent, for the person whose message it answers (#5051, lib/whiteboards/agent.mjs).
  'app/api/agent-whiteboards/route.ts': { POST: 'companyKey' },
  'app/api/whiteboards/works/route.ts': { POST: 'viewer' },
  // The questions Agents leave for a person (#5559, ADR 0103): any Member reads and puts off their own, and the database refuses a
  // Viewer's answer, which is a message; and the tool an Agent leaves one with, for the person whose message it answers.
  'app/api/agent-questions/route.ts': { GET: 'viewer', POST: 'viewer' },
  // The reader's own chats that ended on a question, and the one they mark as not needed (#5560); the database keeps both to their own.
  'app/api/chats-left/route.ts': { GET: 'viewer', POST: 'viewer' },
  'app/api/agent-question-tool/route.ts': { POST: 'companyKey' },
  // What a Routine may be given (#1258): the models the Company may use on that Agent and the Agent's Skills, read when
  // the Owner or a Manager opens a Routine to change its text, model or Skills; anyone below Manager is refused, as the
  // change itself is (POST above, and check_routine_change).
  'app/api/agent-routines/choices/route.ts': { GET: 'manager' },
  'app/api/agent-routines/blueprints/route.ts': { GET: 'manager' },
  // What a Routine may look at before it runs (#4204): a read of the Agent's own App, for those who may change the Routine.
  'app/api/agent-routines/looks/route.ts': { GET: 'manager' },
  // The vendor's way back after an app sign-in (#30): the Company is known only from the person's own open sign-in, which
  // row-level security shows to that Company's Owners alone, and finish_app_sign_in checks the Owner again.
  'app/api/apps/callback/[app]/route.ts': { GET: 'signedIn' },
  // A link card's words in a reply (#1489): any signed-in person, once they agreed to load from the link's site; the
  // server reads that public page alone (lib/link-card.mjs), and nothing is kept.
  'app/api/link-card/route.ts': { GET: 'signedIn' },
  // Update now (#443, #917): an install-wide request, so no Company names it; install_update and
  // request_install_update_receipt answer the install owner alone and refuse everyone else, in the database, and this
  // table asks before they are called.
  'app/api/install-update/route.ts': { GET: 'installOwner', POST: 'installOwner' },
  // A page followed inside the app (#2889): it answers anyone alike, and only a signed-in member's marks the install used.
  'app/api/install-use/route.ts': { POST: 'public' },
  // The Plan board's About form (#2582): a signed-in person saves their own username and bio on public.people; the table's
  // policy decides whose row it writes, as the signed-in session.
  'app/api/profile/route.ts': { PUT: 'signedIn' },
  // Your profile's photo (#3418): a signed-in person sends or removes their own photo alone (public.set_photo and the bucket's
  // policy keep it to their own folder and row); any signed-in person reads the photo of a person they may see, as
  // public.people's policies and the bucket's read policy decide.
  'app/api/profile/photo/route.ts': { PUT: 'signedIn', DELETE: 'signedIn' },
  'app/api/profile/photo/[person]/route.ts': { GET: 'signedIn' },
  // The Plan board's Account and Switch accounts pages (#2583): a signed-in person reads their own email and Companies, deletes
  // their own account (delete_my_account refuses a Company's last Administrator) and ends their own sessions; each acts as
  // the signed-in session and for that person alone.
  'app/api/account/route.ts': { GET: 'signedIn', DELETE: 'signedIn' },
  'app/api/account/sign-out/route.ts': { POST: 'signedIn' },
  // What's new as this build ships it, for the Plan board's What's new menu (#2451): any signed-in person reads it, as
  // Settings › About is everyone's; the update itself stays the install owner's.
  'app/api/whats-new/route.ts': { GET: 'signedIn' },
  // The Plan board's Applications page (#2584): a signed-in person reads their own Outside assistants (ADR 0051) and revokes
  // one of theirs, as their account page does; Supabase Auth's own calls keep both to the signed-in person's own grants.
  'app/api/account/assistants/route.ts': { GET: 'signedIn' },
  'app/api/account/assistants/[client]/route.ts': { DELETE: 'signedIn' },
  // The sidebar's poll (#699): each Agent's state, which agent_face_states answers as the reader for the Agents they see.
  'app/api/sidebar/route.ts': { GET: 'viewer' },
  // The person's own sidebar view (#3426): any Member reads and keeps their own; sidebar_view_kept and set_sidebar_view
  // touch the signed-in person's row alone.
  'app/api/sidebar/view/route.ts': { GET: 'viewer', PUT: 'viewer' },
  // The person's own open tabs (#5795): any Member keeps their own; keep_open_tabs touches the signed-in person's row alone.
  'app/api/open-tabs/route.ts': { POST: 'viewer' },
  // A person's own labels on Conversations (#3908): any Member reads and keeps their own; the label functions touch
  // the signed-in person's rows alone, and a Conversation they may not open is refused.
  'app/api/conversation-labels/route.ts': { GET: 'viewer', POST: 'viewer' },
  // A person's own snooze of a Conversation until a time (#3909): any Member snoozes their own; snooze_conversations
  // touches the signed-in person's rows alone, so another person's Conversation is refused.
  'app/api/conversation-snooze/route.ts': { POST: 'viewer' },
  // The read mark an open page makes by itself (#5250): any Member marks their own; read_conversations touches the
  // signed-in person's rows alone, as markConversations does.
  'app/api/conversation-read/route.ts': { POST: 'viewer' },
  // The reader opened a place or an Agent's chat (#699): see_agent_failure and wake_agent answer only for what they see.
  'app/api/agent-face/route.ts': { POST: 'viewer' },
  'app/api/client-errors/route.ts': { POST: 'public' },
  // What a person waited for in a Conversation, as their browser measured it (#762): ids and milliseconds only,
  // rate-limited as a client error is.
  'app/api/waits/route.ts': { POST: 'public' },
  // A message the install received for the Plan board (#1396), from the install's mail service: no session, only the
  // install owner's receiving secret, which lib/plan-board-email.mjs checks before anything is read or passed on.
  'app/api/plan-board-email/route.ts': { POST: 'public' },
  // The Turns the owner holds open, read by a page process of this install (#3532): no session, only the key this
  // install's web processes derive from the service key, which lib/open-turns-read.mjs checks before anything is read.
  'app/api/open-turns/route.ts': { GET: 'public' },
  // How long the web process's event loop kept requests waiting (#3755), read by the pair handoff proof: no session, only
  // the same install key, which lib/event-loop-read.mjs checks before it answers.
  'app/api/event-loop/route.ts': { GET: 'public' },
  // Any Member reads the Company's apps and their states (#201); only an Owner connects or disconnects one.
  'app/api/company-apps/route.ts': { GET: 'viewer', POST: 'owner' },
  // The Owner's own MCP server (#458): adding, testing and removing one is the Owner's alone, checked again in
  // lib/company-servers.mjs.
  'app/api/company-servers/route.ts': { POST: 'owner' },
  'app/api/company-name/route.ts': { POST: 'owner' },
  // The Company's short name, website and description, its logo and its Company-wide AI switch (#3704, Settings › Company): the
  // Owner's alone to change, as its name is; every Member reads the logo. Each database function checks the Owner again.
  // The Company's default thinking level for a new Agent (#3986): only an Administrator, which set_company_default_effort
  // checks again; every Member reads it with the Company's row.
  'app/api/company-effort/route.ts': { POST: 'owner' },
  'app/api/company-profile/route.ts': { POST: 'owner' },
  'app/api/company-ai/route.ts': { POST: 'owner' },
  'app/api/company-alerts/route.ts': { GET: 'owner', POST: 'owner' },
  'app/api/company-logo/route.ts': { GET: 'viewer', PUT: 'owner', DELETE: 'owner' },
  // The person's own Reduce motion and Show suggested actions (#3704, Settings › Your account): their own row alone.
  'app/api/my-choices/route.ts': { PUT: 'signedIn' },
  // That a chat with an Agent is on the person's own screen now (#5081): said by its page, kept for them alone and for a minute.
  'app/api/looking/route.ts': { POST: 'signedIn' },
  'app/api/company-sign-in/route.ts': { POST: 'owner' },
  'app/api/config/route.ts': { GET: 'public' },
  // Whether the caller's own session reaches the server (#2438): it says only that, and only of the caller.
  'app/api/session/route.ts': { GET: 'public' },
  // What the Desktop program asks an address before it adds it (#5782, lib/device-contract.mjs): the install's own host, its
  // release and the contract's version, and nothing of a Company or a person.
  'app/api/device/v1/install/route.ts': { GET: 'public' },
  // The Plan board's web app manifest (#1397): what a phone installs on its home screen. A browser fetches it with no
  // cookies, so it is anyone's; it reads nothing and says only the Plan board's name and the address it was asked for.
  'app/api/plan-board/manifest/route.ts': { GET: 'public' },
  // Reading needs a place in the Company (the conversation itself stays its person's, by RLS); sending, stopping,
  // answering the Agent's question and deciding a request to act need a Member who may write (each is narrowed again to
  // the Conversation's own person by start_engine_conversation and lib/conversation-steer.ts, which also keeps Always
  // allow with Owners and Managers).
  'app/api/conversations/route.ts': { GET: 'viewer', POST: 'contributor' },
  // Continue from another app (#1498): any Member who may write brings a Claude Code or Codex session into their own
  // Conversation; import_engine_conversation checks that again, and that they see the Agent.
  'app/api/conversation-import/route.ts': { POST: 'contributor' },
  // A Conversation exported as the Engine exports its session (#1261): any Member downloads their own; the row is read as
  // them, so another's, and a Team chat, is not found.
  'app/c/[slug]/conversations/[id]/export/route.ts': { GET: 'viewer' },
  // A Conversation's open Run on the Engine, its reply as written and its steps (#876): its own person only, read there.
  'app/api/conversation-live/route.ts': { GET: 'viewer' },
  // "/" in a private Conversation (#1490): the commands and Skills a Member who may write runs there, and one run. Which
  // command each Role runs is the written Roles of lib/engine-commands.mjs, checked again on every run.
  'app/api/conversation-commands/route.ts': { GET: 'contributor', POST: 'contributor' },
  // The shelf above a private Conversation's box (#1508): any Member reads their own Conversation's background processes,
  // goal and to-do list; one who may write stops a process and pauses, resumes or clears the goal. The row is read as them.
  'app/api/conversation-shelf/route.ts': { GET: 'viewer', POST: 'contributor' },
  // "@" in a private Conversation (#1501): a Member who may write lists their own Conversation's Agent's work folder and tools.
  'app/api/conversation-references/route.ts': { GET: 'contributor' },
  // Read aloud on a reply (#1482): a Member who may write hears their own Conversation's replies; a Viewer has no box and
  // no voice. The row is read as them, so another person's Conversation is not found.
  'app/api/conversation-speak/route.ts': { POST: 'contributor' },
  // A Step opened to its arguments, answer and output (#1475): a reader of the Conversation, as its Steps are read; the row
  // is read as them, so another person's Conversation is not found.
  'app/api/conversation-step/route.ts': { GET: 'viewer' },
  // What a Turn changed in one file (#5485): read as its Steps are.
  'app/api/conversation-change/route.ts': { GET: 'viewer' },
  // A live voice conversation (#1496): a Member who may write talks with the Agent of their own Conversation. The read is
  // the voice options it runs with; the write opens GPT-Live's session, only where an Administrator turned it on.
  'app/api/live-voice/route.ts': { GET: 'contributor', POST: 'contributor' },
  // An Agent's team chat (#1027): any Member who sees the Agent reads it, and a Member who is not a Viewer writes there;
  // conversation_can_write checks the writer again before the Run is started.
  'app/api/team-chat/route.ts': { GET: 'viewer', POST: 'contributor' },
  // An Agent's Team chat watched live (#2081): any Member who sees the Agent reads the open Turn's Steps, a Viewer too; the
  // route writes nothing and carries no act.
  'app/api/team-chat-live/route.ts': { GET: 'viewer' },
  // A Step of a Team chat's reply opened (#4530): any Member who sees the Agent, a Viewer too, as they read it live.
  'app/api/team-chat-step/route.ts': { GET: 'viewer' },
  // A Team chat's Turn stopped (#2082, ADR 0041 items 5 and 7): any Member who may write stops it; a Viewer has no Stop, and
  // stopTeamChat checks conversation_can_write again before the Engine is asked.
  'app/api/team-chat-stop/route.ts': { POST: 'contributor' },
  // "/" in a Team chat (#4476, ADR 0090): a Member who may write lists and runs the Agent's Skills and the commands that fit it.
  // Which command each Role runs is lib/engine-commands.mjs's, checked again on every run; a Viewer has no box and no list.
  'app/api/team-chat-commands/route.ts': { GET: 'contributor', POST: 'contributor' },
  // The goal and the loop of a Team chat paused, resumed or ended (#5069, ADR 0097): any Member who may write, whoever set them.
  // Resume needs the Role that may start one, read again for the act (lib/team-chat-shelf.ts); a Viewer has no button.
  'app/api/team-chat-shelf/route.ts': { POST: 'contributor' },
  // #2083: a Member who may write answers a Team chat Turn's question or Permission request; a Viewer reads the card only.
  'app/api/team-chat-answer/route.ts': { POST: 'contributor' },
  // The box for a sign-in or a one-time code (#5402): read by whoever reads the chat, so a Viewer sees what the Agent waits for. A
  // Member who may write lets the Turn go on without it; who may type is read again by Role at the press (lib/sign-in-box.ts).
  'app/api/sign-in-box/route.ts': { GET: 'viewer', POST: 'contributor' },
  // A Member's reaction on a Team chat's message (#5083): as writing there, never a Viewer's.
  'app/api/team-chat-react/route.ts': { POST: 'contributor' },
  // The Members a Team chat's message may mention (#5084), for one who may write there; a Viewer has no box and no list.
  'app/api/team-chat-readers/route.ts': { GET: 'contributor' },
  // What a board open beside a chat is to it, and whether one a sent message carried is still there (#5173): read as the person who
  // asks, a Viewer who reads the chat too.
  'app/api/carried-board/route.ts': { GET: 'viewer' },
  // A Member's own mentions in the Company's Team chats (#5084), read and marked read by them alone, a Viewer too.
  'app/api/team-chat-mentions/route.ts': { GET: 'viewer', POST: 'viewer' },
  // Voice dictation (#160): any Member reads the language the Agent's profile listens in; a Member who may write has
  // their recording transcribed for an Agent they see. A Viewer has no composer, and the route refuses its POST too.
  'app/api/dictation/route.ts': { GET: 'viewer', POST: 'contributor' },
  'app/api/health/route.ts': { GET: 'public' },
  'app/api/hermes-agents/route.ts': { GET: 'viewer', POST: 'owner' },
  // A Company's provider key (#124): any Member reads whether one is set; only an Owner sets or removes one.
  'app/api/provider-keys/route.ts': { GET: 'viewer', POST: 'owner' },
  // The name of each of the Company's Providers (#618): only an Administrator gives one, which name_provider checks again.
  'app/api/provider-names/route.ts': { POST: 'owner' },
  // The order of the Company's Providers and each one's switch (#619): only an Owner, which the database checks again.
  'app/api/provider-order/route.ts': { POST: 'owner' },
  // The Fallback model applied to every Agent (#937): only an Administrator, which is_company_owner checks again.
  'app/api/fallback-model/route.ts': { POST: 'owner' },
  // The Company's image backend (#1131): an Administrator applies it to every Agent's Engine profile; nothing is stored.
  'app/api/image-provider/route.ts': { POST: 'owner' },
  // The Company's web search (#3707): an Administrator applies one backend to
  // every Agent's Engine profile, which lib/web-search.mjs and lib/company-apply.mjs check again; nothing is stored.
  'app/api/web-search/route.ts': { POST: 'owner' },
  // The Company's video backend (#3707): the same, for what every Agent makes videos with (lib/video-provider.mjs).
  'app/api/video-provider/route.ts': { POST: 'owner' },
  // The Company's Mixture of Agents (#3707): the same, for every Agent's default preset (lib/moa-preset.mjs).
  'app/api/moa/route.ts': { GET: 'owner', POST: 'owner' },
  // The keys the Company's tools use (#1132): an Administrator alone enters, replaces
  // or removes one, which lib/tool-keys.mjs checks again with is_company_owner; no other Role is offered the screen.
  'app/api/tool-keys/route.ts': { POST: 'owner' },
  // The Company's saved sign-ins (#5403, ADR 0098): an Administrator alone adds, changes or removes one, which
  // lib/saved-sign-ins.mjs checks again with is_company_owner; no other Role is offered the screen or reads the list.
  'app/api/saved-sign-ins/route.ts': { POST: 'owner' },
  // The Skills screen's hub (#1259): an Administrator alone searches the Engine's skills hub, reads a Skill before any
  // install, and installs, updates or removes one for an Agent or for the Company; is_company_owner checks it again before
  // the Engine is asked. Another Member is offered no hub (app/c/[slug]/[[...section]]/skills.tsx) and is refused here.
  'app/api/skill-hub/route.ts': { GET: 'owner', POST: 'owner' },
  // Whether the Skill a chat's box offered is installed by now (#4563): any Member who sees the Agent reads the box.
  'app/api/skill-box/route.ts': { GET: 'viewer' },
  // An Agent's plugins from Hermes's own catalogue (#4564): any Member who sees the Agent reads which it has, as its box and its
  // settings say; an Administrator alone installs, switches or removes one, and is_company_owner checks it again.
  'app/api/agent-plugins/route.ts': { GET: 'viewer', POST: 'owner' },
  // The Company's speech-to-text provider (#430): any Member reads which one is set; an Owner sets or removes it.
  'app/api/speech-provider/route.ts': { GET: 'viewer', POST: 'owner' },
  // Settings → Voice (#863): the Owner and the Managers read the Company's speech options; only the Owner sets them.
  'app/api/voice-settings/route.ts': { GET: 'manager', POST: 'owner' },
  // The Engine settings gtmworks lists (#125): any Member reads them; only an Owner writes one, which
  // lib/engine-settings.mjs and log_engine_setting check again. The same write changes a setting of an Agent's Advanced
  // settings (#1212), so a Member who is not an Administrator changes none of them.
  'app/api/agent-settings/route.ts': { GET: 'viewer', POST: 'owner' },
  // Settings' Engine-backed parts (#791, #898), each read on its own by the browser; the route holds each part to the
  // Roles its section opens for.
  'app/api/settings-parts/route.ts': { GET: 'viewer' },
  // Update ready (#442): the install owner alone is told a newer gtmworks exists and the command that installs it (#917).
  'app/api/update/route.ts': { GET: 'installOwner' },
  // Settings › Add-ons (#4535): an Administrator of the Company reads the version of the Add-on a newer gtmworks carries,
  // and nothing else of that update.
  'app/api/addon-update/route.ts': { GET: 'owner' },
  // The same page's own rows, asked while the updater has a request (#1367); company_addons checks it again.
  'app/api/addons/route.ts': { GET: 'owner' },
  // The Members page's live poll (#3993): an Administrator or a Manager reads the active Members; the pending and joined
  // links answer only an Administrator, and invite_link_joins only their own links.
  'app/api/members-live/route.ts': { GET: 'manager' },
  'app/auth/callback/route.ts': { GET: 'public' },
  // The licenses Settings › About opens (#616): gtmworks's own and the third-party notices, as public as the repository.
  'app/licenses/[name]/route.ts': { GET: 'public' },
  // Contact support on the Plan board's Help page (#2582): a redirect to the project's own place to ask, as public as it.
  'app/support/route.ts': { GET: 'public' },
  // A file of the reader's own Conversation on the Engine (#880), read from the Engine: the row is read as theirs alone.
  'app/c/[slug]/files/conversation/[id]/[file]/route.ts': { GET: 'viewer', HEAD: 'viewer' },
  // The list of those files, for the Conversation's Files tab (#1331): the row is read as theirs alone too.
  'app/c/[slug]/files/conversation/[id]/route.ts': { GET: 'viewer' },
  // A file an Agent handed over in its Team chat (#4445): whoever may read the chat, a Viewer included, opens it.
  'app/c/[slug]/files/team/[agent]/[file]/route.ts': { GET: 'viewer', HEAD: 'viewer' },
  // A file a Routine's run handed over: whoever may open the run's page.
  'app/c/[slug]/files/routine/[agent]/[session]/[file]/route.ts': { GET: 'viewer', HEAD: 'viewer' },
  // The Library (#2786): the files Agents made in the reader's own Conversations and the Company's Tasks they see, each
  // read as its own route reads it.
  'app/c/[slug]/files/library/route.ts': { GET: 'viewer' },
  // The page that starts the Device app (#5783): it holds nothing of anyone's, only the marks this browser's own cookies ask for; its reads decide who sees what.
  'app/device/route.ts': { GET: 'public' },
  'app/first-run/submit/route.ts': { POST: 'setupCode' },
  // A first-Owner link (#383, ADR 0019) is reached by whoever holds it: the route finds the link by the secret's hash,
  // refuses one already used, and spends it in the same transaction that makes the Company.
  'app/first-owner/submit/route.ts': { POST: 'ownerLink' },
  // An Invite link (#950, ADR 0019) is reached by whoever holds it: the route finds the link by the secret's hash, and
  // claim_invite_link spends it once, in the transaction that makes the Member.
  'app/join/submit/route.ts': { POST: 'inviteLink' },
  // A password link (#954, ADR 0019) the same way: claim_password_link spends it once, ends the Member's sessions, and
  // the route sets the password and signs the Member in.
  'app/password/submit/route.ts': { POST: 'passwordLink' },
};

// Server actions by their exported name; an action with operations may name each one, the rest take `default`.
export const actionPermissions = {
  changeMember: 'manager',
  // A Member leaves the Company (#3704): any Member, themselves alone; leave_company refuses the last Administrator.
  leaveCompany: 'viewer',
  // First run's one question (#9): only the Company's Owner answers it, once (choose_work_mode checks both again).
  chooseWorkMode: 'owner',
  // A skill in an Agent's Engine profile is followed in every Run on it: Owner and Manager write one, as for the
  // Company knowledge; hold_agent_change checks it again.
  writeSkill: 'manager',
  // The details of an Agent picked in New's picker (#769): any Member who sees the Agent; row-level security decides that.
  pickedAgentDetails: 'viewer',
  // A page of All conversations (#673): any Member reads their own; row-level security keeps the rows to them again.
  conversationListPage: 'viewer',
  // The one search box's Conversations (#1476): the names of the reader's own, read as them, as the list above.
  searchBoxConversations: 'viewer',
  // The one search box's "In messages" (#1551): any Member searches the Engine's own full-text search over the
  // Conversations they have rows for, read as them; another person's Conversation on the same Agent is never kept.
  searchBoxMessages: 'viewer',
  // The one search box's people (#3701, CRITIQUE Fix 5): any Member reads who the Company's Members are, as Settings ›
  // Members shows every Role; the rows are read as them.
  searchBoxPeople: 'viewer',
  // Archiving and restoring Conversations (#674, #881): any Member tidies their own; the rows are read as them and
  // log_conversations_archived keeps it to them again.
  archiveConversations: 'viewer',
  // Pinning a Conversation and marking it read or unread (#1479): any Member marks their own; pin_conversations and
  // read_conversations keep it to their own rows again.
  markConversations: 'viewer',
  // Renaming a Conversation (#881): any Member names their own; the row is read as them.
  renameConversation: 'viewer',
  // Deleting a Conversation (#1261): any Member deletes their own, as they archive their own; the row is read as them,
  // and conversation_deletable and delete_conversation keep it to them again. Another's is refused.
  deleteConversation: 'viewer',
  // A Conversation's Engine session id, for "Copy session ID" (#1507): any Member reads their own; the row is read as them.
  conversationSessionId: 'viewer',
  saveMemberNote: 'viewer',
  // Which Agents each Member sees (#15): Owner and Manager; set_agent_visible checks it again.
  setAgentVisible: 'manager',
  // Who sees an Agent, on the card the main Agent's reply carries (#1548): any Member reads it; who may choose is
  // setAgentVisible's rule, and agent_audience and row-level security decide the rows.
  readAgentSeers: 'viewer',
  // Who sees an Agent, by name, on its page (#3486): Managers and Administrators alone, as setAgentVisible's rule
  // keeps who may choose who sees one.
  readAgentSeersPage: 'manager',
  // An Invite link (#950) is an Administrator's alone; make_invite_link checks it again. Cancelling one (#951) is too;
  // cancel_invite_link checks it again.
  makeInviteLink: 'owner',
  cancelInviteLink: 'owner',
  // A password link (#954): an Administrator for any Member, a Manager for one who is not an Administrator;
  // make_password_link checks both again.
  makePasswordLink: 'manager',
  // Adding a Person from another Company an Administrator administers (#952): the Administrator's alone; add_company_member
  // checks it again.
  addMemberFromCompany: 'owner',

  // A part of the Company knowledge (#27): Owner and Manager; check_company_knowledge and log_company_knowledge check it again.
  saveCompanyKnowledge: 'manager',
  // A Business line (#1157): an Administrator alone; check_business_line and log_business_line check it again.
  makeBusinessLine: 'owner',
  // A Business line's name and description edited (#1159): an Administrator alone, checked again by the same functions.
  editBusinessLine: 'owner',
  // A Business line removed, and the count of its Cards asked first (#1160): an Administrator alone, checked again by
  // check_business_line_removal and log_business_line_removal.
  countBusinessLineCards: 'owner',
  removeBusinessLine: 'owner',
  // The Add-ons page (#1367, ADR 0045): an Administrator alone installs, updates or removes an Add-on, or
  // deletes its data; company_addons, install_addon, update_addon, remove_addon and delete_addon_data check it again.
  installAddon: 'owner',
  updateAddon: 'owner',
  removeAddon: 'owner',
  deleteAddonData: 'owner',
  // The window that changes an Agent's look (#698): the Owner only; change_agent_look and reset_agent_look check it again.
  changeAgentLook: 'owner',
  resetAgentLook: 'owner',
  // A person's own voice preferences (#1481): their own row alone, which set_voice_preferences checks again.
  saveVoicePreferences: 'signedIn',
  // An Outside assistant's consent decision (#2134, ADR 0051): the signed-in person approves or denies the request
  // Supabase Auth sent them to, and the auth server checks the request belongs to them.
  decideOutsideAssistant: 'signedIn',
  // Revoking an Outside assistant (#2134): the signed-in person revokes their own grant, which the auth server keeps to
  // them; the next /mcp call is refused.
  revokeOutsideAssistant: 'signedIn',
  // An Administrator ending one Member's Outside assistant (#2140, ADR 0051): only an Administrator of the Company,
  // which revoke_company_outside_assistant checks again; the next /mcp call is refused.
  revokeCompanyOutsideAssistant: 'owner',
};

const known = new Set([...roleOrder, ...outsideCompany, ...beyondRole, ...besideRole]);

// What one entry needs; anything missing or misspelled needs Owner.
export function requiredFor(table, key, part) {
  const entry = Object.hasOwn(table, key) ? table[key] : undefined;
  const value = typeof entry === 'string' ? entry : entry && (Object.hasOwn(entry, part) ? entry[part] : entry.default);
  return known.has(value) ? value : 'owner';
}

// Whether the caller of `db` (their own session) has what `required` names in `company`. The role is read now, from
// the database: a role changed between two requests is the role of the second one.
// Whether the caller may: 'allowed', 'refused', or 'failed' when the membership read failed (#777), which a route that
// tells the two apart answers as an error, never as "not found".
export async function permissionFor(db, required, company, person) {
  if (required === 'public' || required === 'setupCode' || required === 'ownerLink' || required === 'inviteLink' || required === 'passwordLink' || required === 'runGrant' || required === 'companyKey') return { permission: 'allowed', role: null };
  const caller = person || (await db.auth.getUser()).data?.user?.id;
  if (!caller) return { permission: 'refused', role: null };
  if (required === 'signedIn') return { permission: 'allowed', role: null };
  // An Outside assistant's token is proved to be an OAuth client's live session by the /mcp route before this is asked;
  // the tools then ask the Company's Role with `viewer` or stronger (#2134, ADR 0051).
  if (required === 'outsideAssistant') return { permission: 'allowed', role: null };
  // An install-wide route names no Company (#917): Update now and the update it reads are the install owner's, with no
  // Role in a Company to read first.
  if (required === 'installOwner' && company == null) {
    const flag = await db.rpc('is_install_owner');
    if (flag.error) return { permission: 'failed', role: null };
    return { permission: flag.data === true ? 'allowed' : 'refused', role: null };
  }
  if (!isUuid(company)) return { permission: 'refused', role: null };
  const { data, error } = await memberRole(db, company, caller);
  if (error) return { permission: 'failed', role: null };
  if (!data) {
    // No Member: a Guest of the Company reaches what needs a Guest alone (#1371), and nothing else.
    if (required !== 'guest') return { permission: 'refused', role: null };
    const guest = await db.rpc('is_company_guest', { c: company });
    if (guest.error) return { permission: 'failed', role: null };
    return guest.data === true ? { permission: 'allowed', role: 'guest' } : { permission: 'refused', role: null };
  }
  const role = String(data.role);
  if (required === 'guest') return { permission: 'allowed', role };
  if (required === 'installOwner') {
    if (!roleAtLeast(role, 'owner')) return { permission: 'refused', role };
    const flag = await db.rpc('is_install_owner');
    if (flag.error) return { permission: 'failed', role };
    return { permission: flag.data === true ? 'allowed' : 'refused', role };
  }
  return { permission: roleAtLeast(role, required) ? 'allowed' : 'refused', role };
}
export async function permission(db, required, company, person) {
  return (await permissionFor(db, required, company, person)).permission;
}
/**
 * The person's standing in a Company, read now (#1371): their Role when they are an active Member, 'guest' when they are
 * a Guest of it, null when neither; undefined when it could not be read.
 * @param {any} db the person's own client @param {string} company @param {string} person
 * @returns {Promise<string|null|undefined>}
 */
export async function standingIn(db, company, person) {
  const { data, error } = await db.from('members').select('role').eq('company_id', company).eq('person_id', person).is('removed_at', null).maybeSingle();
  if (error) return undefined;
  if (data?.role) return String(data.role);
  const guest = await db.rpc('is_company_guest', { c: company });
  if (guest.error) return undefined;
  return guest.data === true ? 'guest' : null;
}
export const permitted = async (db, required, company, person) => (await permission(db, required, company, person)) === 'allowed';

export const routeAllowed = (db, file, method, company, person) => permitted(db, requiredFor(routePermissions, file, method), company, person);
export const routePermission = (db, file, method, company, person) => permission(db, requiredFor(routePermissions, file, method), company, person);
export const actionAllowed = (db, name, company, operation, person) => permitted(db, requiredFor(actionPermissions, name, operation), company, person);
// An action's permission as read (#3465): 'failed' when the Role could not be read, so a refusal is told only when it is one.
export const actionPermission = (db, name, company, operation, person) => permission(db, requiredFor(actionPermissions, name, operation), company, person);
