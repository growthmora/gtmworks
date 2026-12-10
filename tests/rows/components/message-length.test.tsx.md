file: `components/message-length.test.tsx`
promise: Words past 20,000 characters show the line with the limit under the Conversation's box, the Agent's empty chat and the Team chat, in English and Arabic; Send is off, Enter sends nothing and the words stay; a route's too-long refusal reads its own line; an edited message past the limit says it under the editor and its rerun stays off (#1585).
runtime: 28 s
also guarded by: —
decision: new
