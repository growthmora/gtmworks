file: `conversation-turns-team-watch.test.mjs`
promise: The Team chat's watch held by gtmworks's server process (lib/engine/turns/watch.mjs, #2081, ADR 0041) on the Hermes wire fake: a reader on the chat is told a Turn's Steps as they happen with Hermes's own label, its reply and its end, and a failed Step reads as failed.
promise: Two Members on one chat are two readers of one watch, the watch is let go a moment after the last reader leaves, and with nobody on the chat no watch is held and the Engine holds no viewer.
promise: A Member who joins mid-Turn is told the Steps already taken and the later ones, a Turn whose stream the Engine let go of is followed from the attach, a dropped watch reattaches with each Step told once, and a Turn that ended while it was away is told ended.
promise: A Turn of the watched chat is an open Turn of its Agent, marked as the Team chat's, so the Agent's face works and the details' lookup of a Member's own Conversations skips its key.
promise: A profile with no Bot Chat is refused by the Engine's route and nothing is followed.
promise: A watch whose attach the Engine refused asks again, a reattach that finds another Turn running tells the one followed ended before the next is followed, a Turn the reconnect limit let go is followed again from its replayed start, and a watched Turn that ends on a rate limit is told failed with its reset and schedules no retry (#2691).
promise: A reattach that finds another Turn running whose start the stream no longer holds follows that Turn from the attach, and records which Turn it is, so a second replacement is told too (#2724).
promise: A Stop (#2082, ADR 0041 item 5) is the watch's `interrupt` on the plugin's route with the generation of the Turn it follows, never a Run's stop: a Turn whose model is slow ends stopped and its reply never comes, a Stop with no Turn open or no watch asks the Engine nothing, and the Engine's refusal of a stale generation is told as over.
promise: The stop's mark it asks for names the Engine's row of the stopped Turn's own message, read as the Stop was sent (#3225).
promise: A Stop whose Turn ends while its row is read is told over: the Engine is asked nothing and nothing is marked, so a later Turn's Stop record is never replaced (#3225).
promise: A Stop whose row the Engine is slow to read is sent without it, and its Turn is marked once the row lands, though the last reader left; a row that lands once a later Member's Turn began marks nothing, so that Turn's own boundary stays bare (#4595).
promise: A Stop that reaches the Engine after the Turn ended, answered idle, is told over and names no Member; a Stop waiting for the Engine's answer keeps the watch past the last reader and lets it go when answered (#2725).
promise: A Stop with no watch attached is told unreachable, never none, and one reaches a Turn that replaced the followed one and was followed from the attach without its start (#2745).
promise: A Stop asked while the watch is still attaching waits for the attach and is told the chat is idle, and one whose attach fails is told unreachable, never left waiting (#2838).
promise: A read that confirms the watch's place is recorded, so a Stop that read the place the Agent left between a move and a move back never moves the watch there nor stops that chat's Turn, and a slow read that began before an answered one never widens the watch's read back over a Stop older than that one (#3122, #3156); a Stop names the Bot Chat session the Engine answered from (#3122).
runtime: 9 s
also guarded by: plugin-team-watch.test.mjs (the Engine's route itself)
also guarded by, conversation-turns-team-moves.test.mjs (the watch when its Agent moves, #2844, #2957)
also guarded by, team-chat.spec.ts (the same watch on a Member's page)
decision: new (#2081)
decision, extended (#2082)
decision, extended (#2724)
decision, extended (#2725)
decision, extended (#2745)
decision, extended (#2838)
decision, extended (#2844)
decision, extended (#2957)
decision, extended (#3122)
decision, extended (#3156): a slow read of the watch's own place that began before an answered one never widens it back, so a Stop older than the answered read is not declined
decision, extended (#3225)
decision, extended (#4595)
