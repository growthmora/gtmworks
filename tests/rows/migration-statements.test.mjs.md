file: `migration-statements.test.mjs`
promise: Both migration runners split statements alike, escape strings, nested comments and names holding `$` included (#259)
promise, and no migration controls its own transaction; #228's migration only replaces functions, so the previous app version runs against it; every migration has a version and a name of its own, so two copies of one migration never both reach a lane (#1250).
runtime: 0.4 s
also guarded by: 20270103000000_hidden_card_readers.verify.sql (each replaced function keeps its arguments, result, security and grants)
decision: keep
decision, extended
