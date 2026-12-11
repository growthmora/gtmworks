file: `reply-files.spec.ts`
promise: On the fake engine, an Agent's reply names a PDF and a PNG in its own work folder and a path outside it: the reply shows the PDF's chip and the image's thumbnail under its text, the chip downloads the same bytes and the image opens inline, the outside path shows only "couldn't be attached" and no path reaches the page, and the Agent's details list the folder that holds the delivered files.
promise: (#708)
promise: The Conversation is its Agent's Engine session (#883): the reply and its files are read from the session and the work sandbox, so the Run carries no gtmworks instructions on handing a file over and nothing is kept of the files.
runtime: 10 s
also guarded by: tests/reply-files.test.mjs (the tags read and resolved)
also guarded by; conversation-engine-files.spec.ts (the reply's files on the Engine)
decision: new
| `reply-files.spec.ts` "an Agent's reply hands over a PDF and an image from its work folder, and names a file it could not attach" | stays | Added with #708. A file the Agent made in the work sandbox reaches the person through the whole path: the reply read from the Conversation's Engine session (#883), the page draws its files, the file route serves the same bytes from the work sandbox, and the Agent's details list its work folder. |
