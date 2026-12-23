file: `company-work-alerts.spec.ts`
promise: An App that lost its connection, a Routine whose run failed and a request from outside that failed, all with nobody on a page, are each one alert within five minutes, raised by the lane's own worker; the Administrator opens from the bell that App, that Routine and that webhook's row, and a request marked handled leaves the bell and is not raised again (#4440).
runtime: 330 s
also guarded by: company-work-alerts.test.mjs (what ends each, and a stopped account's alert in their place)
also guarded by: supabase/tests/company_alerts.sql (each Role and another Company's Administrator, in the database)
decision: new (#4440)

## Cases

| `company-work-alerts.spec.ts` "an App that lost its connection is in the bell within five minutes and opens in Settings › Apps" | stays | Bell: the Administrator learns that the Agents lost an App, and gets to it. |
| `company-work-alerts.spec.ts` "a Routine that failed is in the bell within five minutes and opens that Routine" | stays | Bell: the Administrator learns that a Routine failed, and gets to it. |
| `company-work-alerts.spec.ts` "a request from outside that failed is in the bell within five minutes, opens its webhook, and goes once marked handled" | stays | Bell: a failed request nobody sends again has an end, by an Administrator's hand. |
