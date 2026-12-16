file: `mentions.spec.ts`
promise: A Contributor's "@" in a Conversation offers the Agents they see, each with its face, name and the line under it, and a hidden Agent stays absent; each letter narrows the list, a query that matches nothing keeps it open with "No agent named …" and no line (#3238), and "/" opens nothing, since only an Administrator has Commands (#1202).
promise: (#154; the channel case left with Channels, #922)
runtime: —
also guarded by: composer-mentions.test.mjs (the token under the caret)
also guarded by, components/message-box.test.tsx (the list, its keys and the "+" menu)
also guarded by, components/card-sheet.test.tsx (the note field's list without Commands)
decision: new

## Cases

| `mentions.spec.ts` "a Contributor's "@" in a Conversation offers the Agents they see, with each line under its name, and a hidden Agent stays absent" | stays | Permissions and the list's source (#154): the Contributor's own list holds the Agent allowed to them with the line under its name, never the hidden one; letters narrow it, a query that matches nothing (the hidden Agent's own name included) says "No agent named …" and offers no line (#3238), and "/" offers a Contributor no Commands (#1202). |
| `mentions.spec.ts` "in the general channel "@" offers the other Members with their Role, a Viewer marked "reads only", before the Agents" | removed | Channels are switched off (#922): no composer calls a Member. Tab putting the marked entry in place is `components/message-box.test.tsx`'s. |
