file: `whole-answer.test.mjs`
promise: A page process sends each answer whole (`lib/whole-answer.mjs`, #3687): a streamed page's status, headers and body go out together once it ends, with its length, so one that dies part-way has sent nothing and the gateway may ask A; a head written by hand keeps its status and headers, every form of write and end is taken, and an answer with no body names no length of one.
runtime: 0.5 s
also guarded by: pair-gateway.test.mjs, `./ci.sh install pair-handoff`
decision: new
