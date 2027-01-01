file: `screen-in-lines.test.mjs`
promise: The Device app draws a chat before its slow parts: a screen's read asked for in lines says the screen first and each part as it lands, whichever lands first, and one answer to whoever asks without lines (#5791).
promise: A part that failed, or that never came, fails alone: the screen and the other parts are drawn (#5791).
runtime: 1 s
also guarded by: device-app-chats.spec.ts and conversations.spec.ts through the Device app's door (a chat whose messages are slow)
decision: new (#5791)
