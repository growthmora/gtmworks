file: `components/chat-names.test.tsx`
promise: A chat renamed in another tab is named by its new name, once the sidebar's poll reads it, by the parts that read its name once: the Agent panel's Conversations card, All conversations, the Library's "From" line and a branch's "Branched from" line; a chat the list does not hold, or one with no title of its session yet, keeps the name the part read. All conversations asks about deleting it by the name shown. A rename made in this tab is not taken back by the sidebar’s older row, nor by a read of it still out. A page drawn again keeps the list’s name while it waits for the list, whether the part’s read landed before the list’s or after.
runtime: 3 s
also guarded by: tab-name.test.tsx (the chat's head, its Rename dialog and the browser tab, by the same rule)
decision: new (#5418)
