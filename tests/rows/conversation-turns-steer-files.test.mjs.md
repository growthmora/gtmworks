file: `conversation-turns-steer-files.test.mjs`
promise: Images and files steered into the running Turn (#5168) on the Hermes wire fake: the words name an image by the path the Engine keeps it at and any other file by its copy in the Agent's work folder, with no `attachments` and nothing left staged for the next message; a file whose copy cannot be made is not steered; a refused steer's copies are taken back; a steer taken while the session is compacted is told as the next Turn, never as landed.
runtime: 0.4 s
also guarded by: conversation-steer-files.spec.ts (the same on a person's page)
decision: new (#5168)
