file: `plan-board-email.test.mjs`
promise: The Plan board's email without a database (#1396): the sending service is off until its address and sender are set; an email goes over SMTP to a local catcher, signed in, in the person's language and direction, and reads back as written; a password never goes without TLS to a host that is not this machine; a message received is read for its sender, addresses, subject and own text (multipart, base64, quoted-printable, charsets, HTML, quoted text and signatures cut)
promise, and its key is its Message-ID, with angle brackets, spaces and control characters trimmed and at most 998 long, or else the SHA-256 of its bytes, the same bytes the same key and one byte more another (#1840)
promise; its files are each named part but its text, inline images too, and a subject's `@` and `#` name a person and labels (#1834)
promise; a header of 75,000 repeated continuation parameters is read in bounded time (#1834 review)
promise; a message reaches the Add-on only through the gate's key, at a board's or a person's card address of the receiving domain with the install key's mark, and one from a sender it does not take is dropped (202)
promise; a message's files are stored in the Company it would be written in and handed over by their places at the one address the ask accepted, deleted at once on a refusal, one of 9 MiB passes and one over the largest message is 413 (#1834)
promise; each person's due notifications are one email grouped by board with links, and one the service refuses for good is not sent again.
promise: A message emailed in is handed to no Add-on built with another contract (#3429): the mail service is answered 503 `planBoardUpdating`, so it sends the message again later, and none of its files is stored.
runtime: 1 s
also guarded by: plan-board-email.spec.ts (the same through the gate and in the browser)
decision: new (#1396)
decision, extended (#3429)
