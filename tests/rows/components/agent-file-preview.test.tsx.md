file: `components/agent-file-preview.test.tsx`
promise: A file's read-only preview (#195, design-reference: openPreview, previewBodyHTML, the #preview close handler, closeDlg, toast): a file's row opens the dialog with the keyboard on Download and its head over the Agent, the time and the size; the close button, Escape and a press on the backdrop each close it after the leave and give the row the keyboard back; a PNG is drawn from its download route in the dialog and in its head while an SVG is only its icon and Download; text and Markdown are plain text in their own direction and a Markdown script tag stays text; a CSV is a table of its first rows, running in its header's own direction whatever the interface's: an Arabic CSV right to left in English, its first column at the right, and an English CSV left to right in Arabic (#1605)
promise; an Excel workbook's first sheet is the same table, its head row and rows, saying how many of how many rows and of how many sheets, in English and Arabic (#1641)
promise; a file over the limit ends by saying it is the first part with the whole size; Download is the row's same file with the reference's toast; the Arabic words; a file whose work sandbox is stopped says so in English and Arabic (`workSandboxNotRunning`, #395) and still offers Download.
runtime: 1 s
also guarded by: file-preview.test.mjs (the route's answer)
also guarded by, agent-file-preview.spec.ts (the whole app)
decision: new
