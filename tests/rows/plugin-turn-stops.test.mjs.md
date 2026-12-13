file: `plugin-turn-stops.test.mjs`
promise: #3194: a Turn its person stopped before it wrote anything is marked as theirs by gtmworks's plugin (stops.py), over the plugin's own Python with a stand-in profile list and state.db store (SQLite with the Engine's messages columns): the bare failed-turn boundary on the session's tail takes `{"interrupted": true}` once, and a second ask changes nothing; a boundary that names its error, a reply, a boundary with a newer person's message after it, a missing session, a profile with no state.db and one the Engine does not have are left alone; a profile that is no Agent's or a malformed session is refused; each store borrowed is given back.
promise: An ask names the stopped Turn's own message row: one that names no row marks nothing, though the session's newest row is a bare boundary, so a delayed ask never takes a later Turn's boundary for the stopped one.
promise: (#3225)
runtime: 0.2 s
also guarded by: tests/conversation-turns-stop.test.mjs (the route asked after a Stop, on the wire fake)
decision: new (#3194)
decision, extended (#3225)
