file: `components/conversation-pin-read.test.tsx`
promise: A pinned Conversation sits in Pinned above the days; an unread one has the dot and its title in semibold, and the list's head and the page's title count them (#1479)
promise; the open Conversation is never unread, opening it reads it, and its own menu offers "Mark as unread" off with the reason; Pin, Mark as unread and Mark all as read change the list at once, each with Undo, which puts back exactly what changed; Mark all as read goes 500 at a time, and a part refused or changed only in part says how many changed.
runtime: 2.6 s
also guarded by: sidebar.test.mjs (the Pinned group, the unread rule, which Conversations the sidebar keeps)
also guarded by; supabase/tests/conversation_pin_read.sql (each person's own marks)
decision: new
