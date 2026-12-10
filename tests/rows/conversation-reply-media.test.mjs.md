file: `conversation-reply-media.test.mjs`
promise: A reply's files as the thread reads them from the Engine's session (#2481): an image named by a bare path in the Company's shared folder is a file of the reply, an image, with its path nowhere in the message; a video and a sound, in the Agent's own folder or the shared one, are files of their own kind and any other file is a plain file; a path in another Agent's folder is still named as a file not attached, by its name alone.
runtime: 0.3 s
also guarded by: reply-files.test.mjs (the read)
also guarded by, components/reply-media.test.tsx (the drawing)
decision: new (#2481)
