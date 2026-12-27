file: `components/whiteboard-permissions.test.tsx`
promise: The whiteboards an Agent's Routines may use, in its Standing permissions (#5427): a row's board, words, Routines and dates; a Routine that changed, is deleted or could not be read, each said; allowed again by who gave it alone and taken back by any Administrator; a private board not named to another reader; the form with no Routine, no board or no Engine; offered to an Administrator alone, and not for an Agent with no profile of its own or in the details panel.
runtime: 3 s
also guarded by: whiteboard-permissions.spec.ts (giving one with the server, phone width), supabase/tests/whiteboard_permissions.sql (who may)
decision: new (#5427)
