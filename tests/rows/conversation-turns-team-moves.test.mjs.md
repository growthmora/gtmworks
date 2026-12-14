file: `conversation-turns-team-moves.test.mjs`
promise: An Agent moved to another profile while its chat is open has its watch opened again where it is now, its readers carried over and let go with the last of them; a Stop after the move reaches the chat the Agent has now, never the old one (#2844).
promise: A move hands its readers over: a page waiting on the old chat is told the old Turn's end and then the new chat's next Turn; a Stop or an answer whose place read overlaps the watch's own latest read, and is another place, is declined and reaches no chat, and the live route's next check then moves the watch (#3156); a Stop on its way when the Agent moves is told as the Engine answered it, in the old chat's session, the old connection held only for that answer (#2957, #3122).
runtime: 1 s
also guarded by: conversation-turns-team-watch.test.mjs (the watch itself, and a Stop read between a move and a move back, #3122)
decision: split out of conversation-turns-team-watch.test.mjs when it passed 600 lines (#3122), unchanged
decision, extended (#3156): the Stop that read the Agent's place before the move is declined rather than asking the chat the Agent has now, as #2957 chose, and the declined answer is proved here too
