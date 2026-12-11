file: `live-voice-turns.test.mjs`
promise: A live voice conversation's ear (#1496)
promise, as Hermes Desktop's voice loop hears turns: a turn starts on speech held about 300 ms and ends one pause (the person's end of turn) after the last speech; a click is no turn and a dip between words does not end one; the room's quiet is learnt first and never from speech, loud or soft, so a person talking as it opens is heard, even a soft voice that runs on with no pause or follows an opening as loud as a quiet room allows (the trigger never rises above a soft voice)
promise, while steady room noise is still no turn; while the Agent's voice plays only speech louder than it counts, so the reply can be talked over; a stop phrase is the whole utterance (Hermes Desktop's English list while the profile keeps the default `["stop"]`, a custom list in its place, none with an empty list)
promise, with the words a person may put before it.
runtime: 0.1 s
also guarded by: conversation-live-voice.spec.ts (the panel on the app)
decision: new
