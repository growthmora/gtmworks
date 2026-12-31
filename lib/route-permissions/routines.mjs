export const routines = {
  routes: {
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/routine-run/route.ts': { GET: 'public' },
    // An Agent's Routines (#31): the Owner and Managers make, reschedule, pause, resume, run now and delete one on the
    // Agent's own Engine profile, and change its text, its model and its Skills (#1258); check_routine_change checks that Role again and log_routine_change logs each change.
    // Any Member reads the Routines of an Agent they are shown, for its details (#205).
    'app/api/agent-routines/route.ts': { GET: 'viewer', POST: 'manager' },
    // What a Routine may be given (#1258): the models the Company may use on that Agent and the Agent's Skills, read when
    // the Owner or a Manager opens a Routine to change its text, model or Skills; anyone below Manager is refused, as the
    // change itself is (agent-routines' POST, and check_routine_change).
    'app/api/agent-routines/choices/route.ts': { GET: 'manager' },
    'app/api/agent-routines/blueprints/route.ts': { GET: 'manager' },
    // What a Routine may look at before it runs (#4204): a read of the Agent's own App, for those who may change the Routine.
    'app/api/agent-routines/looks/route.ts': { GET: 'manager' },
    // A file a Routine's run handed over: whoever may open the run's page.
    'app/c/[slug]/files/routine/[agent]/[session]/[file]/route.ts': { GET: 'viewer', HEAD: 'viewer' },
  },
};
