file: `chat-tabs.test.mjs`
promise: A chat's tab is its page's own address, one for each chat, and a page that is neither a chat nor a board of any kind has none (#5035).
promise: Opening a chat that has a tab makes no second one; closing goes to the tab it was opened from, its neighbour or a new chat; reopening brings back the last closed one where it was, then the one before; a tab moves inside the strip (#5035).
promise: A new chat's tab becomes the Conversation's with its first message, and a chat no longer theirs leaves the tabs and what may be reopened (#5035).
promise: No more than 50 tabs and 20 closed ones are kept, and whatever the browser held is read as tabs without an error (#5035).
runtime: 0.1 s
also guarded by: components/chat-tabs.test.tsx (the strip drawn from it)
also guarded by, chat-tabs.spec.ts (the whole app)
decision: new (#5035)
