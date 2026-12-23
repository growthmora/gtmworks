file: `company-alerts.spec.ts`
promise: An account signed out in the Engine with nobody on a page is one alert within five minutes, raised by the lane's own worker; the Administrator finds it in the one bell of a Company whose Plan board is off, it names the account and opens Settings › Providers, and read it is still there; a Manager, a Contributor and a Viewer have no bell there and are refused by the route, both ways (#4438).
runtime: 170 s
also guarded by: company-alerts.test.mjs (what is a fault, and how an alert ends and comes back)
also guarded by: supabase/tests/company_alerts.sql (each Role and another Company's Administrator, in the database)
decision: new (#4438)

## Cases

| `company-alerts.spec.ts` "an account signed out with nobody on a page is one alert within five minutes, for the Administrator alone" | stays | Bell: the Administrator learns that the Agents stopped, and nobody else is told. |
