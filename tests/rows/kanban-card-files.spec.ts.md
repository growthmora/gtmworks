file: `kanban-card-files.spec.ts`
promise: A Card's files in the Card window over the fake Engine (spec #831, #843): every file of a Card is listed in its details, a person's (a Kanban attachment on the Engine) and those its Agent named in its summary or a comment by a MEDIA line, each under its summary or comment too, an image as a thumbnail drawn from gtmworks's own address, and each downloads through gtmworks with a person's file's headers, the Agent's read from its own work folder in the sandbox, with no path or profile in the window; a person adds a file and it is on the Engine under their name, and one past the Engine's 25 MB cap is refused with the cap named before anything is sent; with the work sandbox stopped the Agent's files say they cannot be read now while the person's still download; a Viewer downloads and is offered no way to add, and the route refuses them; outside the Company, and for a file the Card does not hold, the address is the missing page.
promise: A file a worker handed in with kanban_complete from the work sandbox, a path on the Engine's `completed` event, is in the Card's files and downloads for whoever may read the Card, read where it lies, and one outside the work folder is named and cannot be opened (#2984).
promise; a Card's text file opens at 390 in the Library's read-only preview, its text read there and Download one press away, while a file the preview does not draw still downloads from its chip (#2984)
promise; the files an Agent's comment names by their paths in the Company's shared folder are chips under it that open, their names in the sentence, and one that is not there stays as written, at 1440 and 390 (#5772)
runtime: 28 s
also guarded by: company-card.test.mjs and company-card-files.test.mjs (the files read and added through the handle)
decision: new (#843)
decision, extended (#2984, #5772)

## Cases

| `kanban-card-files.spec.ts` "every file of the Card is listed and downloads: a person's, an image as a thumbnail, and the ones the Agent named" | stays | Added with #843. The files as drawn and each download's bytes and headers, through the page and the file route. |
| `kanban-card-files.spec.ts` "a person adds a file to the Card and it is listed; one past the Engine's cap is refused before it is sent" | stays | Added with #843. The add through the page's own file field, the Engine's attachment under the person's name, and no request for a file past the cap. |
| `kanban-card-files.spec.ts` "with the work sandbox stopped the Agent's files say they cannot be read now, and the person's still download" | stays | Added with #843. The wire fake's stopped sandbox, on the page and on the file route. |
| `kanban-card-files.spec.ts` "a Viewer sees and downloads the Card's files and cannot add one; outside the Company a file's address is the missing page" | stays | Added with #843. Each Role's limit and the Company's separation through the server. |
| `kanban-card-files.spec.ts` "a file a worker handed in from the work sandbox shows in the Card's files and downloads for whoever may read the Card" | stays | Added with #2984. The handed-in file as drawn and its bytes through the file route, for an Administrator and a Viewer, with nothing copied into the Engine's attachments. |
| `kanban-card-files.spec.ts` "at 390 a Card's .txt file opens in the Library's preview and reads its text, with Download one press away" | stays | Added with #2984. The chip, the preview's read through its route and the download behind it, at a phone's width with no sideways scroll. |
| `kanban-card-files.spec.ts` "at 1440 the files an Agent's comment names by their paths in the shared folder open from under it" | stays | Added with #5772. The comment's words, its chips, the download's bytes and the preview, for a Viewer. |
| `kanban-card-files.spec.ts` "at 390 the files an Agent's comment names by their paths in the shared folder open from under it" | stays | Added with #5772. The same on a phone. |
