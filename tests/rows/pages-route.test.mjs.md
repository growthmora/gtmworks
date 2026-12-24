file: `pages-route.test.mjs`
promise: The gateway's file while two versions of the pages run (#4495): with one serving, only the container's name changes; with two, everything is the serving one's but a page's own files, reads and socket, each backs the other, no sent write is sent again and no header rule changes; a route that would mix them is refused.
runtime: 0.2 s
also guarded by: install proof by hand (`pages-switch`)
decision: new (#4495)
