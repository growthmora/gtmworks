file: `components/chat-names.test.tsx`
promise: A chat renamed in another tab is named by its new name, once the sidebar's poll reads it, by the parts that read its name once: the Agent panel's Conversations card, All conversations, the Library's "From" line and a branch's "Branched from" line; a chat the list does not hold, or one with no title of its session yet, keeps the name the part read.
runtime: 3 s
also guarded by: tab-name.test.tsx (the chat's head and the browser tab)
decision: new (#5418)
