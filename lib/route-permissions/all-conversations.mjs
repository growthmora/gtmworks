export const allConversations = {
  routes: {
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/conversations/route.ts': { GET: 'public' },
    // A person's own labels on Conversations (#3908): any Member reads and keeps their own; the label functions touch
    // the signed-in person's rows alone, and a Conversation they may not open is refused.
    'app/api/conversation-labels/route.ts': { GET: 'viewer', POST: 'viewer' },
    // A person's own snooze of a Conversation until a time (#3909): any Member snoozes their own; snooze_conversations
    // touches the signed-in person's rows alone, so another person's Conversation is refused.
    'app/api/conversation-snooze/route.ts': { POST: 'viewer' },
    // The read mark an open page makes by itself (#5250): any Member marks their own; read_conversations touches the
    // signed-in person's rows alone, as markConversations does.
    'app/api/conversation-read/route.ts': { POST: 'viewer' },
  },
  actions: {
    // A page of All conversations (#673): any Member reads their own; row-level security keeps the rows to them again.
    conversationListPage: 'viewer',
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
  },
};
