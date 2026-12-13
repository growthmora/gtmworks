file: `conversation-turns-team-watch.test.mjs`
promise: The Team chat's watch held by gtmworks's server process (lib/engine/turns/watch.mjs, #2081, ADR 0041) on the Hermes wire fake: a reader on the chat is told a Turn's Steps as they happen with Hermes's own label, its reply and its end, and a failed Step reads as failed.
promise: Two Members on one chat are two readers of one watch, the watch is let go a moment after the last reader leaves, and with nobody on the chat no watch is held and the Engine holds no viewer.
promise: A Member who joins mid-Turn is told the Steps already taken and the later ones, a Turn whose stream the Engine let go of is followed from the attach, a dropped watch reattaches with each Step told once, and a Turn that ended while it was away is told ended.
promise: A Turn of the watched chat is an open Turn of its Agent, marked as the Team chat's, so the Agent's face works and the details' lookup of a Member's own Conversations skips its key.
promise: A profile with no Bot Chat is refused by the Engine's route and nothing is followed.
promise: A watch whose attach the Engine refused asks again, a reattach that finds another Turn running tells the one followed ended before the next is followed, a Turn the reconnect limit let go is followed again from its replayed start, and a watched Turn that ends on a rate limit is told failed with its reset and schedules no retry (#2691).
promise: A reattach that finds another Turn running whose start the stream no longer holds follows that Turn from the attach, and records which Turn it is, so a second replacement is told too (#2724).
promise: A Stop (#2082, ADR 0041 item 5) is the watch's `interrupt` on the plugin's route with the generation of the Turn it follows, never a Run's stop: a Turn whose model is slow ends stopped and its reply never comes, a Stop with no Turn open or no watch asks the Engine nothing, and the Engine's refusal of a stale generation is told as over.
promise: A Stop that reaches the Engine after the Turn ended, answered idle, is told over and names no Member; a Stop waiting for the Engine's answer keeps the watch past the last reader and lets it go when answered (#2725).
promise: A Stop with no watch attached is told unreachable, never none, and one reaches a Turn that replaced the followed one and was followed from the attach without its start (#2745).
promise: A Stop asked while the watch is still attaching waits for the attach and is told the chat is idle, and one whose attach fails is told unreachable, never left waiting (#2838).
promise: An Agent moved to another profile while its chat is open has its watch opened again where it is now, its readers carried over and let go with the last of them; a Stop after the move reaches the chat the Agent has now, never the old one (#2844).
promise: A move hands its readers over: a page waiting on the old chat is told the old Turn's end and then the new chat's next Turn; a Stop that read the Agent's place before the move never moves the watch back; a Stop on its way when the Agent moves is told as the Engine answered it, the old connection held only for that answer (#2957).
runtime: 3 s
also guarded by: plugin-team-watch.test.mjs (the Engine's route itself)
also guarded by, team-chat.spec.ts (the same watch on a Member's page)
decision: new (#2081)
decision, extended (#2082)
decision, extended (#2724)
decision, extended (#2725)
decision, extended (#2745)
decision, extended (#2838)
decision, extended (#2844)
decision, extended (#2957)
