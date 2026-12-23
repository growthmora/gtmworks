file: `plugin-account-states.test.mjs`
promise: #4438: the plugin's route says what each AI account of a profile's pool can do now: a used-up quota apart from a refused sign-in or key, a mark whose reset passed as working, the models an account is cooled for but not those its plan lacks, a pool that could not be read as unknown, and a sign-in the Engine took out of the pool as signed out; never a token, a label or an error's text.
runtime: 1 s
also guarded by: company-alerts.test.mjs (the driver reads it, and what follows)
decision: new (#4438)
