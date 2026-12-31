export const agentWebhooks = {
  routes: {
    // Incoming webhooks that wake one Agent (#3707): any Member who sees the Agent reads them; an Administrator adds,
    // toggles and removes one on the Agent's own Engine profile; the Engine's own routes do the work.
    'app/api/agent-webhooks/route.ts': { GET: 'viewer', POST: 'owner' },
    // The secret of a webhook the main Agent made in a chat (#5330): any Member reads whether it still waits to be copied; an
    // Administrator of that Company copies it, once.
    'app/api/webhook-secret/route.ts': { GET: 'viewer', POST: 'owner' },
    // An outside system's event for one of those webhooks (#4203, ADR 0078): no session; the Agent's Engine checks its
    // signature with the webhook's own secret (lib/agent-events.mjs).
    'app/api/agent-events/[agent]/[webhook]/route.ts': { POST: 'public' },
  },
};
