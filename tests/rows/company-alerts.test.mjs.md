file: `company-alerts.test.mjs`
promise: An AI account that is out of quota, signed out or whose key is refused is a fault only while an Agent on it has no other account and no Fallback model to answer with; it is named as Settings names it, a sign-in the Engine dropped included (#4438).
promise: One alert per fault: raised after two passes that find it, never a second one while it lasts, kept when the Engine drops the dead account or does not answer, ended when the account works again, and a new one when the fault comes back; no key, token, email or word of the Engine is written, and one Company's fault is written to that Company.
promise: A key that runs out raises its alert though it is switched off, as its Agents still answer on it.
runtime: 4 s
also guarded by: supabase/tests/company_alerts.sql (who reads an alert, and one open row per fault)
also guarded by: company-alerts.spec.ts (the lane's own worker, and the bell)
decision: new (#4438)
