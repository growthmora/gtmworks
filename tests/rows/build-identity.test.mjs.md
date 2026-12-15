file: `build-identity.test.mjs`
promise: Each build gets an identity of its own, fresh every time even for one source, and a production start reads back the identity its build was made with, none from a folder with no build (#3525).
runtime: 0.1 s
decision: new
