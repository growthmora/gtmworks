file: `engine-transport.test.mjs`
promise: The one transport to an Engine (ADR 0031): twenty calls at once never open more than the limit to one listener; a listener that timed out, or that nothing could connect to, is asked one call at a time by every caller until it answers, and the first answer restores it; every failure names its cause, logged once per change; an outcome that got no answer keeps its cause without changing its shape; a worker pass reads a Company's Engine record once; no module outside the transport makes a request to an Engine.
promise: (#781)
promise: Each request of the Engine's dashboard opens a connection of its own, so one the Engine closed is never reused and answered with a 503 (#2499).
runtime: 1.5 s
also guarded by: every driver test against `fake-hermes.mjs`
also guarded by, which now goes through the transport
decision: new
decision, extended (#2499)
