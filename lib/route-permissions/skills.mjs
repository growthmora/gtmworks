export const skills = {
  routes: {
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/skills/route.ts': { GET: 'public' },
    // The Skills screen's hub (#1259): an Administrator alone searches the Engine's skills hub, reads a Skill before any
    // install, and installs, updates or removes one for an Agent or for the Company; is_company_owner checks it again before
    // the Engine is asked. Another Member is offered no hub (app/c/[slug]/[[...section]]/skills.tsx) and is refused here.
    'app/api/skill-hub/route.ts': { GET: 'owner', POST: 'owner' },
    // Whether the Skill a chat's box offered is installed by now (#4563): any Member who sees the Agent reads the box.
    'app/api/skill-box/route.ts': { GET: 'viewer' },
  },
  actions: {
    // A skill in an Agent's Engine profile is followed in every Run on it: Owner and Manager write one, as for the
    // Company knowledge; hold_agent_change checks it again.
    writeSkill: 'manager',
  },
};
