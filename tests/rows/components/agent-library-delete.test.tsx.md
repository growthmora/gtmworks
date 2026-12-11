file: `components/agent-library-delete.test.tsx`
promise: The Library's Delete (#1260, #1263): a file of the work folder draws one and the generated folders at its top none; in the generated images folder a row's Delete asks above the list, naming the file and the Agent, with the focus on Cancel; Cancel sends nothing and gives the focus back to the row's Delete; the yes sends DELETE /api/agent-files with the root and the name, the folder is read again, the reference's toast says it was deleted and the focus goes to the way back to the Library; a folder that still holds files and a failure each say so, in English and in Egyptian Arabic; a file already gone reads the folder again with no retry offered.
runtime: 2 s
also guarded by: agent-library.spec.ts (the delete on the app)
decision: new
