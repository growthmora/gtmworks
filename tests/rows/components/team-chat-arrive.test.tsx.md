file: `components/team-chat-arrive.test.tsx`
promise: A Team chat opened at a message by its address (#5082) reads back to it, goes to the words searched for, lights them and the message for a moment, and takes the message off the address, so the same result pressed again is another arrival; another message asked for while the chat is open is gone to.
promise: A message that is gone, or an address that names none, says so with the chat open; an earlier page that cannot be read is said, and Try again goes on from there; one said since the page last read the chat is found without reading back; a cite pressed meanwhile ends the search.
runtime: 4 s
also guarded by: components/cites.test.tsx (the same way to a cite's words), team-chat-search.spec.ts (from the search box on a whole stack)
decision: new (#5082)
