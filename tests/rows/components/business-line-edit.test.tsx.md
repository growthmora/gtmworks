file: `components/business-line-edit.test.tsx`
promise: Editing a Business line over a line another Administrator changed (#1437): the save sends the name and description its form opened; refused as changed, the person's words stay in the fields, the refusal says so and the line as it is now shows under the form, with no toast; the next save is sent over the line as it is now and lands; the refusal and the line as it is now read in Egyptian Arabic.
promise: A save the Engine refuses for size (#2182) says whether the whole list or the line's own details are too long, keeps the words with no toast, and any other failure still says to try again.
runtime: 2 s
also guarded by: business-lines.spec.ts (the refusal through the server)
also guarded by; business-lines.test.mjs (the server's check)
decision: new
