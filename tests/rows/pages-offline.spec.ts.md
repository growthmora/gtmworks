file: `pages-offline.spec.ts`
promise: A page opened with no connection waits for it: the app and the words being written in it stay, never the browser's own error page in their place, the person is told, and the page opens once the server is reached, from a link, from the search box, and where one request alone was lost.
runtime: 10 s
also guarded by: navigation.spec.ts (pages opened with the server there)
decision: new (#4602)

## Cases

| `pages-offline.spec.ts` "a link pressed with no connection says so, keeps the app, and opens its page once the connection is back" | stays | New (#4602): the router's own fallback loads the address itself, which only a real browser with no network shows. |
| `pages-offline.spec.ts` "words being written stay on the page when another page is asked for with no connection" | stays | New (#4602): the search box opens a page with no link pressed, over a form being filled. |
| `pages-offline.spec.ts` "a page whose request the server never answered is asked for again, with the app in place" | stays | New (#4602): the browser has its network and one request is lost, as while a server restarts. |
