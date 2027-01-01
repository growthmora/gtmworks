file: `pages-switch.test.mjs`
promise: The pages' switch step by step (#4495), the real `scripts/pages-switch.sh` on containers played by `pages-switch-docker.mjs`: private start, checks, takeover, visitors, worker, timers in that order, with never two workers, two owners of the timers or two holders at any command; whatever fails before it serves, nothing changed; a run killed at each step is undone by the next, and an undoing cut off too; a fault moves the visitors back and leaves the data; the version before goes only once nobody is connected to it; a fault is judged only in the first minutes and never as the server starts again; a check whose session is spent signs in anew between its tries and leaves none behind (#5896); and each rule's broken example is seen.
runtime: 45 s
also guarded by: install proof by hand (`pages-switch`)
decision: new (#4495)
