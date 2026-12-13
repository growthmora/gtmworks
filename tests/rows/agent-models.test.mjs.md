file: `agent-models.test.mjs`
promise: Each Agent's own model (#29): the driver reads a profile's model from the Engine's profile list and writes one through the profile's model route and reads it back; the listed `model` setting is refused by the config writer and the reader answers provider/model; the section reads each Agent's model as its profile holds it whatever the database's old stored choice says, and reads no Company model (#938)
promise; a Company-wide model through the setting writer writes nothing, and one Agent's model is written to its own profile alone, logged, and remembered nowhere, with no following the default; every Agent has sub-agents (#1055)
promise, so its Engine settings are read for each and written for one Agent alone; only the Owner changes either; no key, its preview or its last six characters reaches the models payload, a request body or a log line.
promise: Each Agent's thinking level is read beside its model, absent as medium (#179).
promise: An Agent's own model chosen while an apply of the default model waits on the Engine ends with the Engine holding that choice (#436).
promise, the Company's screen reads no Agent's own model list, each Agent's page reads its own; an Owner whose choices are unread still reads each Agent's model, thinking level, sub-agent settings and Fallback, the choices null (#2997, #3020).
runtime: 0.4 s
also guarded by: company-profiles.test.mjs (the sub-agent variant and the read-back)
also guarded by, agent-models.spec.ts (the section through the server)
decision: extended (#2997)
