file: `file-preview.test.mjs`
promise: A file of an Agent's Library opens in a read-only preview (#195): what the dialog may draw is decided from the Engine's own type for the file — a raster is a picture, text and Markdown are text, a CSV is a table, an Excel workbook is its first sheet (#1641)
promise, and a vector image, a page and a JSON are `none` — and a CSV is cut into its first rows with quoted fields and doubled quotes kept whole, and a byte-order mark at the text's start dropped (#1605).
promise: A workbook's first sheet is read from its own bytes (a zip of XML) through the download's guard: its first rows of how many, its sheet count, its shared, inline and numeric cells, a date cell as the day its style stands for, an elapsed-hour format kept as its number, a date-only cell keeping its own day, a cell past XFD dropped before it can grow the row, its own quoted format words or bytes that are no workbook no sheet, and a part or a table over the preview's size limits no sheet rather than half of one.
promise: The Engine's `/api/fs/read-text`, in the work sandbox at the Agent's own folder of the work folder (#395)
promise, is read through #194's same guard: a file's first part with its type, its whole size and whether more follows, a binary with no text, a folder inside the work folder by its relative name, and a name that could leave the folder or is a folder refused before the Engine is asked, and a read the Engine answers for a path other than the one asked for is missing rather than its text handed on.
promise: The preview service and its route: the Owner and a Manager read a text, a picture, a CSV, a workbook, an SVG and a page, with no inline content for the last two, while a Contributor and a Viewer are refused before the Agent list is read, and a hidden Agent, another Company's Agent and a name or folder that could leave the work folder get no content.
promise: A generated image is previewed by the Library's images root, as a picture with no read of its bytes, and its text from the Engine's own disk, cut to the same first part and never asked of the sandbox, and a root that is neither of the Library's is refused before the Engine is asked (#353).
promise: A stopped work sandbox answers the preview route `workSandboxNotRunning` (503)
promise, apart from an Engine whose folder cannot be read (`agentLibraryUnreadable`)
promise: (#395).
runtime: 0.6 s
also guarded by: agent-file-preview.spec.ts (the whole app)
also guarded by; components/agent-file-preview.test.tsx (the drawing)
decision: new
