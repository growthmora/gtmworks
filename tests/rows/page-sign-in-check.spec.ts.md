file: `page-sign-in-check.spec.ts`
promise: A Company page asks the database whether the session's token is live (public.session_person, ADR 0069) and is drawn only when it is: against the real stack it refuses a token with a bad signature, a signed token past its expiry or for another audience, a session a sign-out everywhere ended while its token had not expired, and a closed (banned) account, and a Member taken off a private board loses it on their next read, and one taken off the Company its page and its page reads (public.company_page_reads, which runs as the reader) (#3672).
runtime: 95 s
also guarded by: session-token.test.mjs (the app's first look at the token), member-page-reads.spec.ts (one check, beside the first reads)
decision: new

## Cases

| `page-sign-in-check.spec.ts` "a page is drawn for a live session and refused for a token with a bad signature (#3672)" | stays | New (#3672): the app holds no JWT secret (#446), so the signature is refused by the database's API, which the page's check is asked through. The same claims signed again with the stack's secret are drawn, which proves the spec's secret is the stack's. |
| `page-sign-in-check.spec.ts` "a page refuses a signed token past its expiry and one for another audience (#3672)" | stays | New (#3672): a validly signed token changed in one claim. The audience is refused by the database's function as well as by the app's first look; with the function reduced to the signature alone (`auth.uid() is not null`) this case failed. |
| `page-sign-in-check.spec.ts` "a session ended by a sign-out everywhere is refused on the next page, its token not yet expired (#3672)" | stays | New (#3672): what the auth server's check refused and a check of the token alone would not; it failed with the function reduced to the signature alone. |
| `page-sign-in-check.spec.ts` "a closed account is refused on the next page, its session still open (#3672)" | stays | New (#3672): a closed account is banned (delete_my_account); it failed with the function reduced to the signature alone. |
| `page-sign-in-check.spec.ts` "a Member taken off a private board loses it on their next read (#3672)" | stays | New (#3672): access to a board stays row-level and read on every request, whatever checks the sign-in. |
| `page-sign-in-check.spec.ts` "a Member taken off the Company loses its page and its page reads on their next read (#3672)" | stays | New (#3672): the Company's page reads fold a dozen reads into one call that runs as the reader (security invoker), so row-level security decides each row as it did; with the function made `security definer` this case failed (the removed Member was still given the Company's reads). |
