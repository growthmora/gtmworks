file: `roster.test.mjs`
promise: What each page's sidebar shows of the Agents is read from the Engine once for all of them (#4510), on the fake Engine: the projects are one read whatever the number of Agents, and only an Agent with a project shown is asked for the sessions in it; the Abouts are one read of the Company's own Agents and never the Engine's whole list; an Agent the read does not tell is asked by itself, and an Engine whose plugin lacks the read is asked as before, with the same answer. The plugin's own part (roster.py), over its Python: it makes no store, opens one again only when its file or its write-ahead log changed since it was read, and leaves out a profile the Engine lacks or whose projects cannot be read.
runtime: 0.5 s
also guarded by: project-marks.test.mjs (the poll's marks from the same read); projects.spec.ts (the sidebar in the browser); plugin-walk (the reads on the pinned Engine)
decision: new (#4510)
