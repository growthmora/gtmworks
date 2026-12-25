file: `team-chat-told.test.mjs`
promise: In a Team chat only the Member whose message was answered is told, once (#5081), that its Run ended or waits for them; a Run that was stopped or lost tells nothing; a follower handed to another web process goes on there and tells once.
runtime: 1 s
also guarded by: plugin-waiting.test.mjs (the prompts the plugin keeps)
decision: new (#5081)
