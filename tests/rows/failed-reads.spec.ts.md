file: `failed-reads.spec.ts`
promise: Spec #760's failed reads: the sidebar's poll answers only its own reader (#776; the Channel's cases left with Channels, #922)
promise; a Company or membership that cannot be read is the error page with Try again and an error status, never "not found" (#777).
runtime: —
also guarded by: audit-defects.test.mjs (the file routes' 404 and 503)
also guarded by; components/sidebar-live.test.tsx and components/recent-chats.test.tsx (the kept lists)
decision: new

## Cases

| `failed-reads.spec.ts` "a Channel whose reads fail keeps its messages and its composer, says it could not be read, and comes back with Try again" | removed | Channels are switched off (#922): no Channel page or Channels group is drawn. |
| `failed-reads.spec.ts` "a Channel that cannot be read when it opens shows could not be read with Try again, not an empty channel" | removed | Channels are switched off (#922): no Channel page or Channels group is drawn. |
| `failed-reads.spec.ts` "the sidebar keeps its channels when their read fails, on the next page and on its poll" | removed | Channels are switched off (#922): no Channel page or Channels group is drawn. |
| `failed-reads.spec.ts` "a Company that cannot be read shows could not be read on every page, never not found" | stays | Company pages through the server and the database (#777): the board, All conversations, New, Numbers and the Log each answer 500 with could not load and Try again, never not found. |
| `failed-reads.spec.ts` "an Owner whose membership cannot be read is not shown the page without their controls" | stays | Permissions through the server (#777): an Owner whose membership read fails gets the error page, not a members page without their controls, and Try again brings them back. |
| `failed-reads.spec.ts` "a person who is not a Member of a Company still gets not found, with nothing that tells them it exists" | stays | Company isolation through the server (#777): a person outside a Company gets 404 for its page and its file route. |
| `failed-reads.spec.ts` "a sidebar poll for another reader than the one signed in gets nothing" | stays | The sidebar route through the server (#776): a poll naming the signed-in reader is answered; one naming another reader (an account changed in another tab) gets 409 and no channels. |
