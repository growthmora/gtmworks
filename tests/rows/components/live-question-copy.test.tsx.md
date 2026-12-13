file: `components/live-question-copy.test.tsx`
promise: #3225: one question is one card whichever reaches the page first: a session read that holds the live question settled before the socket's settle draws its copy and not the live card, known by how many question parts the Turn asked before the card; a live card already settled, a copy still open, a read that has not seen the question, an earlier question in the same words and an older Turn's copy leave the live card drawn, and a steer inside the Turn does not move where its questions are counted from; a card of several parts is ahead only once every part is settled; a card whose place is not known (a question recovered after gtmworks started again) is never hidden for a copy.
runtime: 0.1 s
also guarded by: conversation-steer.spec.ts (the question closed when the Engine stops waiting, under the Disorderly Engine)
decision: new (#3225)
