export const sidebar = {
  routes: {
    // The sidebar's poll (#699): each Agent's state, which agent_face_states answers as the reader for the Agents they see.
    'app/api/sidebar/route.ts': { GET: 'viewer' },
    // The person's own sidebar view (#3426): any Member reads and keeps their own; sidebar_view_kept and set_sidebar_view
    // touch the signed-in person's row alone.
    'app/api/sidebar/view/route.ts': { GET: 'viewer', PUT: 'viewer' },
    // The person's own open tabs (#5795): any Member keeps their own; keep_open_tabs touches the signed-in person's row alone.
    'app/api/open-tabs/route.ts': { POST: 'viewer' },
    // The reader opened a place or an Agent's chat (#699): see_agent_failure and wake_agent answer only for what they see.
    'app/api/agent-face/route.ts': { POST: 'viewer' },
  },
};
