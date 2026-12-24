file: `plugin-app-sign-ins.test.mjs`
promise: #4449: one sign-in of an App is shared by the Agents an Administrator picked and by nobody else, its token is moved and never copied, and turning the App off, deleting an Agent or disconnecting leaves the others connected and no file behind the last one.
promise: Over the plugin's own Python and real files: a renewal written in one profile is read in every other; an Agent picked later and one signed in on its own before the update are given the same sign-in; a sign-in made again, one that did not finish and one made in a Conversation are shared again; two addresses under one name stay two sign-ins; a wrong name or profile is refused.
promise: #4551: a renewed token found in the Engine's own home goes back to the one sign-in it can be of, an Agent's own or a shared one, and is left alone when two could be it, when none ended just before it, when the App is off there or from another vendor, or when the Engine has the App itself.
promise: An Agent that lost an App has an empty sign-in in its place until the Engine starts again, so a process that still holds the App has nothing to renew; it is no Agent's sign-in and is never shared.
runtime: 1 s
also guarded by: docs/engine-probes/app-life/run.sh (an App turned off for one Agent leaves the others theirs and no token behind, on the pinned Engine); docs/engine-probes/shared-app-sign-in/run.sh (the same on the pinned Engine, with a vendor whose refresh token works once and two renewals at one moment; `idle` for an App no turn uses)
decision: new (#4449)
