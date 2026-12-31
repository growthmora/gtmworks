export const agentQuestions = {
  routes: {
    // The questions Agents leave for a person (#5559, ADR 0103): any Member reads and puts off their own, and the database refuses a
    // Viewer's answer, which is a message; and the tool an Agent leaves one with, for the person whose message it answers.
    'app/api/agent-questions/route.ts': { GET: 'viewer', POST: 'viewer' },
    // The reader's own chats that ended on a question, and the one they mark as not needed (#5560); the database keeps both to their own.
    'app/api/chats-left/route.ts': { GET: 'viewer', POST: 'viewer' },
    'app/api/agent-question-tool/route.ts': { POST: 'companyKey' },
  },
};
