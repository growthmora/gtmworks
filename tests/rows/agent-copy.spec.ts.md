file: `agent-copy.spec.ts`
promise: Copying an Agent between Companies through a file (#3998)
promise: An Administrator exports an Agent from its page after the dialog says what travels and what does not, and imports the file from another Company's Agents page as a new Agent whose Tools and Routines links say what to connect; a Manager, a Contributor and a Viewer see neither control and the route refuses them; the dialogs hold their width at 1440 and 390.
runtime: 20 s
also guarded by: agent-copy.test.mjs (the file's sanitizing and temporary files)
also guarded by; components/agent-copy.test.tsx (the dialogs and their refusals)
decision: new (#3998)

## Cases

| `agent-copy.spec.ts` "an Administrator exports an Agent, after the page says what travels and what does not, and imports it in another Company with the links to connect its Apps and Routines" | stays | Added with #3998. The whole journey over the fake Engine and the real database: the dialog's words before export, the downloaded file, the second Company's import, the new Agent's profile and logs, and the no-side-scroll check at 1440 and 390. |
| `agent-copy.spec.ts` "a Manager, a Contributor and a Viewer see neither control and are refused by the route" | stays | Added with #3998. The controls absent from the Agents list and the Agent's page for each Role, and each direct route answering 403. |
