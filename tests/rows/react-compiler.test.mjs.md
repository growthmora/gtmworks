file: `react-compiler.test.mjs`
promise: The React Compiler is on in Next's build and in the component tests' build, and no file of the app holds the two forms it rewrites wrongly: a layout read nothing uses (the animation restart) and a postfix update of a member used as a value (#2751).
runtime: 0.1 s
also guarded by: —
decision: new
