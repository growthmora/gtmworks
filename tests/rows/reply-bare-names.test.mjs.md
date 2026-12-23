file: `reply-bare-names.test.mjs`
promise: A line of an Agent's reply that is only a file's name, a list mark, bold or backticks round it allowed, is a file of the folder of the nearest full path above it when that folder holds it (#4445, ADR 0028); a name the folder does not hold stays exactly as written and is no file that could not be attached.
promise: A name with no full path in the reply or only one below it, in a sentence or in a code block is left alone; two folders in one reply are each looked in for the names under them.
promise: The numbers of the files named by a tag or a full path do not move, and those named alone come after them, whether or not their folder holds them.
promise: A folder is listed once, another Company's space never, and a listing that fails or never answers leaves the words and does not hold the chat back; a page with no such line lists nothing.
runtime: 2.8 s
also guarded by: reply-files.test.mjs (the tags and full paths)
also guarded by, conversation-engine-files.spec.ts and team-chat.spec.ts (in the browser)
decision: new (#4445)
