file: `drawn-for.spec.ts`
promise: A tab left open for one person, on a browser where another has signed in since, writes nothing: the change is refused, the page says another account is signed in, nothing is written in the other's name, and the other's own page writes as them.
runtime: 15 s
also guarded by: drawn-for.test.mjs (which writes are named and refused)
decision: new

## Cases
| `drawn-for.spec.ts` "a tab left open for one person writes nothing once another signs in on the browser, and says so" | stays | One browser's session shared by two tabs, a server action and the request proxy meet only in a browser. |
| `drawn-for.spec.ts` "a password typed in a tab left open for one person never becomes the password of whoever signed in since" | stays | The password goes from the browser straight to the sign-in service, past the request proxy, so only a browser shows whose it becomes. |
