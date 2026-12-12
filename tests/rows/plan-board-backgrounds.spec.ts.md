file: `plan-board-backgrounds.spec.ts`
promise: A board's background, its print and export, and the install's photo library (#1382, spec #1365 stories 19, 20 and 97)
promise, with the Add-on on each lane's database through its own role and a fake photo library on the lane's own address (tests/lane.mjs photosHostOf)
promise, the app given the install owner's key (playwright.config.ts).
promise: At the Add-on's HTTP interface through gtmworks's gate: a background is a colour or a gradient of the palette (another refused)
promise, an uploaded image kept in the install's storage under the Company and read by whoever reads the board (a Viewer, a visitor to a public board, not another Company)
promise, a second upload or a photo listing the one before for deletion, or a library photo, searched through the gate with the key (which no answer carries, and which a visitor cannot reach)
promise, chosen by its id, read from the library, kept with its photographer's credit and reported to the library as used; a copy of a board with an uploaded background gets a file of its own for it, written by gtmworks's worker, readable at once from the file it is copied from while it waits, so deleting either board deletes only its own file and the other keeps its image (#1774)
promise; a forged photo header is never believed, a non-image upload and a photo the library has not are refused, and a Viewer changes nothing and makes the library be asked nothing; each change is an activity entry.
promise: A Plan card's cover is a library photo, read from the library by the gate and kept with its credit on the open card, at half or full size, replaced by a colour and taken off, the same photo writing nothing and a page's own photo refused (#1775).
promise: A board is exported as JSON (its lists, cards and activity, nothing of the asker's own) and as CSV (a row a card, its link at the install's address, a formula-like name made harmless) by whoever reads it, a Viewer too, and another Company gets the missing page.
promise: In the browser, in English and in Arabic right to left: from the board menu a Member gives the board a colour and a gradient (reaching a second page as it happens)
promise, uploads an image, picks a library photo after a search, its credit at the board's foot for everyone and after a reload, sees each change in the Activity panel, copies the board's link with its QR code, downloads its JSON and CSV, prints the board alone, and takes the background off.
promise: A Viewer sees the background and its credit, has Print and export, and is offered no change.
promise: In the browser, in English and in Arabic right to left, a Member makes a board in Create new board with a library photo as its background, read from the library by the gate (#2458).
runtime: 80 s
also guarded by: plan-board-backgrounds.test.mjs (the library's calls, the photo kept, the CSV and JSON, with no database; the library not offered without the key)
decision: new (#1382)
decision, extended (#2458)

## Cases
| `plan-board-backgrounds.spec.ts` "through the gate, a board's background is a colour, an uploaded image or a library photo with its credit, changed by its Members alone (#1382)" | stays | The gate's key, its storage and its photo library calls are the real web server's; the background and its files are the Add-on's own schema on the real database. |
| `plan-board-backgrounds.spec.ts` "through the gate, a copied board's uploaded background is a file of its own, and deleting either board leaves the other's image (#1774)" | stays | The copy's file is written by gtmworks's worker from the Company's folder of the real stack's storage, and each board's deletion lists its own file there; only the running stack shows both. |
| `plan-board-backgrounds.spec.ts` "through the gate, a Plan card's cover is a photo of the install's library, read by the gate with its owner's key and kept with its credit (#1775)" | stays | The gate's photo library calls are the real web server's; the card's cover is the Add-on's own schema on the real database. |
| `plan-board-backgrounds.spec.ts` "through the gate, a board is exported as JSON and as CSV by whoever reads it, holding what they may see (#1382)" | stays | Who reads a board and the install's address come through the gate from the real database and the server's settings. |
| `plan-board-backgrounds.spec.ts` "a Member changes a board's background to a colour, a gradient, an upload and a library photo, prints it, exports it and shows its QR code, in English (#1382)" | stays | The board menu, a file chosen, a download, print media and a second page receiving a live change are the browser's. |
| `plan-board-backgrounds.spec.ts` "a Member changes a board's background to a colour, a gradient, an upload and a library photo, prints it, exports it and shows its QR code, in Arabic (#1382)" | stays | As above, right to left. |
| `plan-board-backgrounds.spec.ts` "a Member sets a Plan card's cover from the photo library, with its credit on the open card, in English (#1775)" | stays | The Cover popover, the library search and the photo credit are the browser's, and a reload reads the stored photo back. |
| `plan-board-backgrounds.spec.ts` "a Member sets a Plan card's cover from the photo library, with its credit on the open card, in Arabic (#1775)" | stays | As above, right to left. |
| `plan-board-backgrounds.spec.ts` "a Viewer reads a board's background and its credit, prints and exports it, and is offered no change of it (#1382)" | stays | A Viewer's Role comes through the gate from the real database. |
| `plan-board-backgrounds.spec.ts` "a Member makes a board in Create new board with a library photo as its background, in ${language} (#2458)" | stays | The photo library is the lane's fake behind the gate's key, and the popover is the browser's. |
