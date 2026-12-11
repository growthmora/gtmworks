file: `components/reply-media.test.tsx`
promise: An image, a video or a sound an Agent made is drawn in its reply itself (app/reply-media.tsx, #2481): an image whole (no crop, no thumbnail) at up to 480 px and at the reply's width where that is narrower, its name under it, several wrapping as a row, and pressed it opens large in the preview dialog and gives the press back on closing; a video is a `<video controls preload="metadata">` and a sound an `<audio controls>`, both from the Conversation's file route; any other file stays a chip, a file the sandbox cannot give now stays the quiet line, and a file not attached is named, in English and in Arabic; an image, video or sound whose route will not give it (over 25 MB, gone) is the quiet chip with its name, not a dead player.
runtime: 8 s
also guarded by: conversation-engine-files.spec.ts (the same drawing in the real thread)
decision: new (#2481)
