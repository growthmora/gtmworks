export const agents = {
  routes: {
    'app/api/hermes-agents/route.ts': { GET: 'viewer', POST: 'owner' },
    // An Agent's quick commands (#3707 closing slice): any Member who sees the Agent reads them; an Administrator adds or
    // removes an alias on the Agent's own Engine profile.
    'app/api/agent-quick-commands/route.ts': { GET: 'viewer', POST: 'owner' },
    // What an Agent's report on gtmworks's public repository must not tell (#4561, lib/agent-reports.mjs): the Company's Engine key.
    'app/api/agent-reports/route.ts': { POST: 'companyKey' },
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
    // Pause the Company's Agents, or one, and lift it (#5938, ADR 0105): Administrator and Manager. One Agent is one the presser sees.
    'app/api/agent-pause/route.ts': { POST: 'manager' },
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
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/agents/route.ts': { GET: 'public' },
    'app/api/screens/agent/route.ts': { GET: 'public' },
    // An Agent's Screen (#712): any Member reads the state and the picture of an Agent they are shown; "Wake it" is for a
    // Member who is not a Viewer, and check_screen_wake checks that Role and that they see the Agent again.
    'app/api/agent-screen/route.ts': { GET: 'viewer', POST: 'contributor' },
    'app/api/agent-screen/picture/route.ts': { GET: 'viewer' },
    // An Agent's plugins from Hermes's own catalogue (#4564): any Member who sees the Agent reads which it has, as its box and its
    // settings say; an Administrator alone installs, switches or removes one, and is_company_owner checks it again.
    'app/api/agent-plugins/route.ts': { GET: 'viewer', POST: 'owner' },
  },
  actions: {
    // The details of an Agent picked in New's picker (#769): any Member who sees the Agent; row-level security decides that.
    pickedAgentDetails: 'viewer',
    // Which Agents each Member sees (#15): Owner and Manager; set_agent_visible checks it again.
    setAgentVisible: 'manager',
    // Who sees an Agent, on the card the main Agent's reply carries (#1548): any Member reads it; who may choose is
    // setAgentVisible's rule, and agent_audience and row-level security decide the rows.
    readAgentSeers: 'viewer',
    // Who sees an Agent, by name, on its page (#3486): Managers and Administrators alone, as setAgentVisible's rule
    // keeps who may choose who sees one.
    readAgentSeersPage: 'manager',
    // The window that changes an Agent's look (#698): the Owner only; change_agent_look and reset_agent_look check it again.
    changeAgentLook: 'owner',
    resetAgentLook: 'owner',
  },
};
