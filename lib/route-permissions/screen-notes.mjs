export const screenNotes = {
  routes: {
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
  },
};
