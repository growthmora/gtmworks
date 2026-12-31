export const projects = {
  routes: {
    // A person's projects (#1497): an Agent's folder opened as a project, its name, colour, active and hidden marks, its
    // deletion and its idea, for whoever writes Conversations (a Viewer has none); lib/conversation-projects.mjs checks
    // conversation_can_write and that they see the Agent again. Every act is the Engine's own, on the Agent's profile.
    'app/api/projects/route.ts': { GET: 'contributor', POST: 'contributor' },
  },
};
