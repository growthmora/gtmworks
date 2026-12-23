file: `another-person-tab.spec.ts`
promise: A tab left open for one person, on a browser where another has signed in since, writes nothing: the change is refused, the page says another account is signed in, nothing is written in the other's name, and the other's own page writes as them.
runtime: 15 s
also guarded by: drawn-for.test.mjs (which writes are named and refused)
decision: new

## Cases
| `another-person-tab.spec.ts` "a tab left open for one person writes nothing once another signs in on the browser, and says so" | stays | One browser's session shared by two tabs, a server action and the request proxy meet only in a browser. |
