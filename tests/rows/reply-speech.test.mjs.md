file: `reply-speech.test.mjs`
promise: A reply read aloud is cut into the parts the Engine speaks in turn: one part when short, cut where a sentence or paragraph ends (English and Arabic marks) and between words past the limit, every part within one speak request, nothing lost; code blocks (an empty one too) and addresses are left out (a reply with CRLF or CR line ends too) and a link keeps its words; a reply with nothing to say has no part.
promise: (#1482)
runtime: 0.1 s
also guarded by: conversation-read-aloud.spec.ts (the page)
decision: new
