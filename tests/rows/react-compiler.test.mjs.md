file: `react-compiler.test.mjs`
promise: The React Compiler is on in Next's build and in the component tests' build, and no file of the app holds the two forms it rewrites wrongly: a layout read nothing uses (the animation restart) and a postfix update of a member used as a value (#2751).
promise: Nor a hook called inside an object's or a class's member not named as a hook, nor a call of a member named `use` (`store.use()`), which the compiler takes for plain calls (#2829).
promise: Next 16 reads the switch at the config's top level, `reactCompiler` (#2886).
runtime: 0.1 s
also guarded by: —
decision: new
decision, extended (#2829)
decision, extended (#2886): the switch moved out of `experimental` with Next 16.
