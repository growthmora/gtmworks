file: `components/sent-images.test.tsx`
promise: An image a person sends is drawn in its message from the press of Send, before any answer, in a Team chat and in a private Conversation, and is the same image in the same place once the stored message takes its place, opening the stored file; one that cannot be read is its name, which still opens it; a Team chat's file that is no image keeps its name and opens by its key once stored; two images of one name are each drawn in their own message, by the names the Engine kept them under (#4534).
runtime: 4 s
also guarded by: team-chat.spec.ts (the image on a second Member's screen)
also guarded by, message-drawn.spec.ts (the time from the press)
decision: new (#4534)
