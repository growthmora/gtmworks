file: `conversation-turns-attachments.test.mjs`
promise: The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake, what goes with a message (split from conversation-turns.test.mjs, #1753).
promise: A message's files and link go with its Turn the Engine's own way, staged as "@" stages its references (sendStaged): any file but an image with file.attach and its reference at the head of the words, the link by its own, an image with image.attach_bytes, last; images alone or a file alone go; an image the Engine refuses sends nothing and the images staged for it are let go; an image whose answer comes after the wait is let go when it comes, and a message sent meanwhile goes after, without it; a message queued behind a Turn keeps its own images; a file written for a message that was not sent is named again, not written twice, when it is sent again (#1494).
promise: A linked Conversation's `@session:` line heads the message before its link (#1505).
promise: A file, a folder and an image referenced with "@" are read from the sandbox and staged with the Engine's own file.attach and image.attach_bytes, a link is fetched by the Engine, the reply reads them, the session's toolsets are read, and an image let go with image.detach, or one whose answer comes late on an open socket, does not go with the next Turn; a rate-limited Turn that carried an image is retried with the image staged again by its path, and images staged while a queued Turn begins stay the later message's; a retry whose submit is refused after it staged its images again lets them go, and a message sent while the retry stages them again lets the retry go and waits for it to let them go (#1501).
runtime: 25 s
also guarded by: conversation-attachments.spec.ts
also guarded by, conversation-references.spec.ts (each on a person's page)
decision: attachments (#1494)
decision, references (#1501)
decision; split by concern (#1753)
