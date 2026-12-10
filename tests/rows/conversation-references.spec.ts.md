file: `conversation-references.spec.ts`
promise: "@" in a private Conversation (#1501): a Contributor's "@" lists the files and folders of the Agent's own work folder, narrowed as they type and inside a folder after its "/"; one picked is a chip; sent with a link chip, the Agent reads the file's words and the page the Engine fetched and its reply uses the file; the person's message draws its references as chips, also after a reload; @git, @diff and @staged are never offered; a path outside the Agent's folder is not listed, and typed by hand comes back refused, as @diff does, with nothing reaching the Engine.
runtime: 20 s
also guarded by: conversation-references.test.mjs (the parsing, the refusals and the staging without a browser)
decision: new (#1501)

## Cases

| `conversation-references.spec.ts` "typing @ lists the work folder and narrows; a file picked is a chip, and the Agent's reply uses it; a link is fetched by the Engine" | stays | New (#1501): "@" lists brief.md and plans under Files and Folders, never git, diff or staged; "@bri" leaves brief.md alone; "@plans/" lists q3.md; Enter makes the "File brief.md" chip; a typed link is the one choice and its chip; the send's reply is the file's, the prompt held the file's words and the fetched page, and the message's chips read brief.md and example.com/launch after a reload. |
| `conversation-references.spec.ts` "a path outside the Agent's own work folder is not offered nor accepted, and @diff typed by hand is refused" | stays | New (#1501): "@../" lists nothing above the folder; "@file:../other/MEMORY.md read this" comes back with the outside line and stays in the box, as "@file:/etc/passwd" does; "@diff please" comes back with the not-open line; the Engine got no prompt. |
