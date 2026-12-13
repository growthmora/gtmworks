file: `components/rate-limit-reload.test.tsx`
promise: A Conversation's page opened after a provider's usage limit (#2520), in English and Egyptian Arabic: the limit the last Turn ended on, a reset three days away, is read again, shows its day and says the allowance ran out with no retry scheduled, and Retry at the reset is the one press that arms it, after which the page follows the retry and says when it is sent; a page opened while a retry today waits follows it with its time and count.
promise; the Engine's wait line clears as the Turn's end line is read, while the session's read after it is still on its way; a tab left idle while another tab's Turn ended on a far limit offers Retry from the sidebar's poll with no reload, and takes the offer back once the limit goes (#2669).
promise; a limit the poll tells while the page's live read is still open waits for that read, and is offered once the read ends with no Turn open, though later polls tell the same limit (#2669).
promise; a limit the poll tells while a Turn runs is offered once that Turn ends well, its end clearing nothing the poll told after it (#2669).
runtime: 4 s
also guarded by: conversation-turns-provider-wait.test.mjs (the Engine side: what is held and armed)
decision: new (#2520)
decision, extended (#2669): the wait line ends with the Turn, and a second tab sees a held limit.
decision, extended (#3028 review): a limit read from the session keeps Try again under the person's message.
