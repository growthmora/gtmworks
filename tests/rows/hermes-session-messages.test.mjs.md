file: `hermes-session-messages.test.mjs`
promise: A Conversation's messages read from its Hermes session on the fake Engine server (#875): the last messages a page at a time from the newest, compacted ones asked for and no image inlined (#880)
promise; a compacted session returns the Engine's summary alone unless its older words are asked for; a page that starts in the middle of a turn reads the page before it, so its first reply keeps the tool calls its turn made; the oldest page, short of a whole one, reads the newer page after it, so a turn that goes on past it is not taken as ended there (#1408)
promise; a page in the middle of a turn longer than two pages reads back to the turn's start (#1408)
promise; a session the Engine does not know, an odd id and a page past its size answer missing or unreachable; the session's token use is read from its detail on its own, cache tokens counted as input when it names them and left out when it does not (#2143)
promise, and its own row says the source it was made under and its start (#2009)
promise; a person's message is kept as the pinned release keeps it, its words then a line naming each image's file in the profile's native-inputs folder and a `[screenshot]` line each, the message is found from the newest back, and each image is read alone, its own bytes, from the file its line names: never a file of another profile, outside a digest folder, of a kind the page does not draw, whose bytes are not the ones its digest names or that the Engine no longer keeps (#880, #1316).
runtime: 0.2 s
also guarded by: conversation-read.spec.ts (the same read on the page, its steps and summary)
decision: new (#875)
decision, grown by #880
decision, the session's own row (#2009)
