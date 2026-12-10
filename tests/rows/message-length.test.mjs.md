file: `message-length.test.mjs`
promise: A message past 20,000 characters is answered `conversationTooLong`, never `conversationFailed`, by the Conversation's route (its steer, typed answer, edit and a body past the JSON allowance too)
promise, the Team chat's and the typed-command route, and nothing is sent; 20,000 characters of line breaks and quotes are taken, so escaping never refuses words within the limit (#1585).
runtime: 0.8 s
also guarded by: —
decision: new
