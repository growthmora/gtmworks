file: `plugin-profile-reads.test.mjs`
promise: #2478: gtmworks's plugin answers many of the Engine's own read routes in one call.
promise: Over the plugin's own Python (with a stand-in for the dashboard's application): only the read routes it lists are answered, each with its own query forms (a path with another query, a route that writes or reveals, one of the plugin's own, or a profile name out of shape is refused)
promise, each path once and in order, at most LIMIT (two) at a time across every batch asked together, and a route that raises, runs out of time or is refused is its own 502, 504 or status while the others are answered.
promise: The one reveal a batch carries is the key and the address of a provider that lists its own models, the two names gtmworks reads them by, and no other variable (#2499).
promise: A reveal is answered from the profile's .env as the Engine's own load_env reads it, never through the reveal route, which admits five per 30 seconds: every key and address of 19 profiles is answered, the value or the route's own 404, and another variable is refused (#2478).
promise: Over the Hermes wire fake through the driver: answers are kept for the read they were asked for, each read gets its own copy, a write drops them, outside a read nothing is asked, and an Engine without the route, a wrong key, one nothing answers, or a profile whose route fails leaves the read as it was.
promise: A revealed answer is kept for the read as an ordinary one, a variable a profile lacks is the Engine's own 404, and a reveal the Engine fails is asked again alone (#2499).
promise: On a fake Engine whose reveal route admits five reveals per 30 seconds, as v0.23.0's does, every one of 19 profiles' keys and addresses is revealed in the one call, and asked of the route itself the sixth is refused 429 (#2478).
promise: An answer asked before a write, in this read or another, is not used by a read after it; a call a write overlapped keeps nothing; showing a key's value is no write.
promise, nor is asking a board's socket ticket, which every open board does (#3216).
promise, a read takes the answer of a route another read asked of the Engine since its page was drawn and asks only the rest, says what it asked and took, and says it is only as new as the oldest answer it took (#3216); a read with no page, one whose page was drawn after the answer, one after a write and one past `landedFor` ask the Engine.
promise, a revealed key never lands for another read, which asks it of the Engine again (#3216).
promise, an app's connection test, started and ended while a batch is in flight, drops neither the batch's answers nor the landed ones; batches asked together take turns, so one of two routes asked behind one of forty is answered after a few of its routes; a read counts its own Engine calls, names the slowest by its route alone with its time, and counts a batch a write dropped (#3266).
promise, a route that waits gives its place back: twenty routes asked behind eleven model lists that do not answer are all answered while the lists wait, no third list begun; a route past its time is a 504 though its thread runs on, and its path is not asked again until it has ended; each answer is given as it lands, to every read that waits for it, so a stalled route holds only the reads that need it (#4215).
promise, a call a write overtook is asked again in one more call, its answers from after the write (#4215).
promise, a usage answer is counted once while the profile's store is not written, for ten minutes at most; a failed one, another route and a profile with no store are asked every time (#4237).
promise: A toolset picker's read (image, video and web backends) starts only while no batch waits for another route, whichever was asked first, and all of them are answered (#4443).
runtime: 9 s
also guarded by: scripts/check-install-main-agent.mjs (each answer equals the route's own, on the pinned Engine)
decision: new
decision, extended (#2499)
decision, extended (#2478, the production reading)
decision, extended (#3216)
decision, extended (#3266)
decision, extended (#4215)
decision, extended (#4237)
decision, extended (#4443)
