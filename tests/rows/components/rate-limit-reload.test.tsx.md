file: `components/rate-limit-reload.test.tsx`
promise: A Conversation's page opened after a provider's usage limit (#2520), in English and Egyptian Arabic: the limit the last Turn ended on, a reset three days away, is read again, shows its day and says the allowance ran out with no retry scheduled, and Retry at the reset is the one press that arms it, after which the page follows the retry and says when it is sent; a page opened while a retry today waits follows it with its time and count.
runtime: 4 s
also guarded by: conversation-turns-provider-wait.test.mjs (the Engine side: what is held and armed)
decision: new (#2520)
