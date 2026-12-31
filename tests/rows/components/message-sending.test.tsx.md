file: `components/message-sending.test.tsx`
promise: A sent message is drawn the moment its person presses Send (#756)
promise, in English and Arabic: with a send never answered, its words and its file are in the transcript after everything already said, marked as sending (`aria-busy`)
promise, the box is empty and the line under the transcript reads "Thinking…", not "is working on a reply"; a refused send takes the message out, puts its words and its file back in the box, says why, and nothing works; once the send is answered and its Run ends, the read of the Engine's session holds the message, which takes the drawn one's place, drawn once, in the same place, without rising in again; with reduced motion its rise lasts no time, as every message's does.
promise: A Run that fails for want of a model and whose end reaches the page, still following the Conversation after a reply, before its send is answered ends its message all the same: the message is kept beside an older one of the same words, the Agent is not drawn working, and the line says why it could not reply (#1101, met in #1717's merge queue).
promise: So does one whose send is answered while the read that finds its failed end is still open: the read the answer asked for names the sent Turn and is told its end again, so the line comes back; the end of an earlier Turn told on that read is let go, so no line is drawn under the send's own reply (#1944)
promise; and a first message handed from the empty chat whose Turn failed keeps that line when a second follow was asked while its end was read: the read after it asks for that Turn by its name again, and the message is not drawn as one with no reply (#1944).
promise: A first read that fails while the page follows the Turn its person just started draws the message sent and the live Turn, with no line that the Conversation could not be read, and reads the session again on its own until a read lands (#1921)
promise; one that never will answer asks no second read.
promise: Words ending in an image marker are refused with their own line, in English and Arabic, and stay in the box with no message drawn (#1632).
promise: A lost send whose message the session holds is drawn once from the session, as sent, with no "Send again" (#1940)
promise; a lost end offers "Send again" only after a read landed and holds no row of its words, and a read that failed offers nothing (CodeRabbit on #2033).
promise: A message with files or links queued behind a running Turn and lost with its page closed is drawn "Not sent" when the Conversation is opened again, with what to add again, and nothing is sent by itself; one that ran (merged, summed up, undone after it ran on an open page), one still waiting and one a Stop let go are never drawn so; "Put it in the box" keeps what is typed there (#5733).
promise: A channel's two cases left with the Channel page (#922).
runtime: 3 s
also guarded by: live-steps.test.tsx (the live line)
also guarded by, message-sending.spec.ts (the whole path on a slow Engine)
decision: new (#756)
