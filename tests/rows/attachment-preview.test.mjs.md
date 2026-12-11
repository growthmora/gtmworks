file: `attachment-preview.test.mjs`
promise: A file chosen in a Conversation's box is previewed from its own bytes before it is sent (#1494, lib/attachment-preview.mjs): each kind is named by its kind on its tile; an Excel workbook and a CSV show their first rows, of how many, from the first of how many sheets; a Word document and a text file their first lines; a PDF its pages and its first page's words, its content stream packed or not, and one locked with a password says so; an image is drawn whole; a file this cannot read says it cannot be previewed.
promise: The Office files and the PDF are the probe's own (`docs/engine-probes/conversation-socket/attach-files.mjs`).
runtime: 0.3 s
also guarded by: components/composer-attachments.test.tsx (the box draws them)
also guarded by, conversation-attachments.spec.ts (the app)
decision: new (#1494)
