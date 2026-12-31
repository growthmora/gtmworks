export const searchBox = {
  actions: {
    // The one search box's Conversations (#1476): the names of the reader's own, read as them, as All conversations lists them.
    searchBoxConversations: 'viewer',
    // The one search box's "In messages" (#1551): any Member searches the Engine's own full-text search over the
    // Conversations they have rows for, read as them; another person's Conversation on the same Agent is never kept.
    searchBoxMessages: 'viewer',
    // The one search box's people (#3701, CRITIQUE Fix 5): any Member reads who the Company's Members are, as Settings ›
    // Members shows every Role; the rows are read as them.
    searchBoxPeople: 'viewer',
  },
};
