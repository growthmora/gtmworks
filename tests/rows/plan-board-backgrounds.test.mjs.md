file: `plan-board-backgrounds.test.mjs`
promise: A board's background, its export and the install's photo library (#1382)
promise, with no database: the gate tells the Add-on whether the library is set and the install's address, which nothing but the gate's key makes it believe; a background is uploaded only to its board's own path, a visitor reads its stylesheet and neither exports nor searches photos; the Add-on keeps a photo only with its id, its http(s) addresses and whom it is by, and a background as a colour, an image or such a photo; the library is offered only with the install owner's key (one line, no spaces)
promise, searched (landscape, safe, its newest when empty) and read with it, never naming it in an answer, every link carrying the referral, a photo described wrongly left out, and a photo's use reported at the library's own address alone; the CSV is a row a card with its header in the person's language, a byte order mark, quoted cells and a formula-like cell made harmless; the JSON holds the board and its activity and nothing of the page that asked; an export's file name is made of the board's; a copied board's background is served from the file it is copied from until the worker writes it, then from its own, and one no board of the Company names is the missing page (#1774).
promise: With Hide votes on, the CSV's vote count of a card the exporter has not voted on is left blank, withheld rather than none (#2825).
runtime: 0.2 s
also guarded by: plan-board-backgrounds.spec.ts (the same through the gate, with a fake library)
decision: new (#1382)
decision, extended (#1774)
decision, extended (#2825)
