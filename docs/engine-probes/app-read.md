# Can gtmworks call a read tool of a connected App with no model? (#4198)

**Yes: through a route gtmworks's plugin adds to the gateway's own listener, which calls `ctx.call_mcp` in the process
that holds the App's connection. No Run, no session, no change to Hermes.** Measured on 2026-12-23 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with this folder's `plugin/` mounted as a bundled plugin and `server.py`
as the App.

Run it again with `sh docs/engine-probes/app-read/run.sh` (two to three minutes): it stands up the throwaway Engine of
`docs/engine-probes/engine-stack/`, prints the lines of sections 1 and 4 and removes everything it made. An answer other than the
recorded one exits non-zero.

# 1. What the Engine answered

Profiles `alpha` and `beta` each have the App `standin`, started with the profile's own name. `alpha` also has `other`,
which `plugins.entries.appread.mcp_allowlist` does not name. Nothing ran in either profile before the calls.

| Call | Answer |
| --- | --- |
| `whose` of `standin`, for `alpha` and for `beta` | each profile's own App answers: `{"owner": "alpha"}`, `{"owner": "beta"}` |
| `whose` of `other` | `PermissionError`: the server is not on the allowlist |
| `write` of `standin`, a tool that says it changes things | **it runs**: the allowlist names servers, not tools |
| `big`, 70 000 characters | cut, a text and no longer JSON, with `truncated: true` |
| `broken`, whose answer is an error | `{ok: false, error: "broken said no"}` |
| The Run API's address with a wrong key, and with none | 401 |
| The same tool handler called in the management process | `MCP server 'standin' is not connected` |
| Sessions in `alpha` afterwards | none |

An App just added answered after 121 s, with no Run made: until the gateway's own pass connects it, a call answers "not
connected".

# 2. The route

- `ctx.register_platform_handler("api_server", factory)` (`hermes_cli/plugins.py`) hands the factory the Run API's own
  `web.Application` before its router is frozen (`gateway/platforms/api_server.py`, `_wire_plugin_handlers`).
- The path carries no `/p/<profile>/`: the Engine's own catch-all under that prefix is registered first and would win. The
  profile is named in the body, and the handler enters its scope with the Engine's own
  (`gateway/run.py`: this probe's plugin the async `_async_profile_runtime_scope`, gtmworks's `_profile_runtime_scope`).
- Auth is the Engine's: the handler calls the adapter's `_check_auth`, the check every route of the listener makes.
- `call_mcp` blocks, so it runs on a worker thread, which keeps the profile's scope.
- The gateway connects each served profile's Apps at its start and on its own reconcile pass, a Run or not.

# 3. What was not used

- **The plugin's routes on the management listener** (`dashboard/plugin_api.py`): that process connects no App.
- **A plugin slash command** (`hermes_cli/gateway_plugin_commands.py`, `slash.exec`): it runs in the gateway too, but needs
  a session to run in, and any person who may type in a Conversation could type it.

# 4. gtmworks's own plugin on it

The same run mounts `lib/engine/gtmworks-plugin` with `meta-ads` on its allowlist, and gives `alpha` a stand-in of Meta's
server (`meta.py`, the shapes read live on 2026-12-23, on #4198). `beta` has no such App.

| Call | Answer |
| --- | --- |
| `POST /gtmworks/ad-accounts` | the 30 accounts of both pages, none picked |
| `POST /gtmworks/ad-spend` before any is picked | `{"state": "pick"}` |
| after two are picked | `1234.56` EGP for the period and for the one before it |
| asked again | the same reading, and the App is not called |
| `POST /gtmworks/ad-spend/charts` (#4201) | the same reading by day and by channel, a day with no row a zero, the account's time zone named |
| `POST /gtmworks/ad-campaigns` (#4200) | the 31 campaigns of both pages with their ids, the archived one included, and the `34.56` EGP no campaign holds |
| `POST /gtmworks/ad-campaigns/ads` for one of them | its two ads |
| for `beta` | `{"state": "no_app"}` |
| with no key | 401 |

The stand-in's `next_actions` names a tool that changes ads. It was never called.

`alpha` also has a stand-in of `mcp-server-odoo` (`odoo.py`, the shapes section 6 read live), for the leads, sales and
revenue of #4199 (`gtmworks-plugin/sales.py`), whose routes stand on the same listener beside the spend's.

| Call | Answer |
| --- | --- |
| `POST /gtmworks/sales` | 253 sales, `2525.0` EGP and `22.5` USD, and 130 leads, for both periods |
| asked again | the same reading, and the App is not called |
| with a reader's `zone`, `alpha` having no time zone set (#4341) | the days are that zone's; with one set on `alpha`, `alpha`'s |
| `POST /gtmworks/sales/charts` (#4201) | the same sales and leads by day and by channel, `null` naming what has none |
| `POST /gtmworks/sales/campaigns` (#4200) | the same sales and leads by campaign, those with none in a row whose campaign is null |
| `POST /gtmworks/sales/rule` with a filter Odoo refuses | `{"state": "refused", "part": "sales", "why": "odoo", "said": "Invalid field 'sale.order.wrong' in request"}`, and the rule in use stays |
| with one it takes | `{"state": "saved", "days": 30, "sales": 253, "leads": 130}`, and it is the rule in use |
| for `beta` | `{"state": "no_app"}` |
| with no key | 401 |

Of Odoo's tools, `aggregate_records` and `get_fields` alone were called.

`alpha` also has a stand-in of `analytics-mcp` (`analytics.py`, the shapes of section 8), for the visits of #5160
(`gtmworks-plugin/visits.py`).

| Call | Answer |
| --- | --- |
| `POST /gtmworks/analytics/properties` | both properties, none in use |
| `POST /gtmworks/analytics/campaigns` before one is picked | `{"state": "pick"}` |
| after `POST /gtmworks/analytics/properties/pick` | 1101 visits and 16 started checkouts of campaign `1`, 40 and 7 with no campaign, the property's time zone named |
| asked again | the same reading, and the App is not called |
| for `beta` | `{"state": "no_app"}` |
| with no key | 401 |

Of Google Analytics' tools, `get_account_summaries` and `run_report` alone were called.

# 5. What it asks of gtmworks

- The list of tools that may be called is gtmworks's own code (`app_read.py`), checked before `call_mcp`.
- A result marked `truncated` is a failed read, never a partial figure.
- The route leans on two private names of the Engine (`_check_auth`, `_profile_runtime_scope`): each bump of the pin
  runs this probe again.
- A plugin's route factories are wired by their qualified name: a second module's needs a name of its own
  ([routine-look](routine-look.md), section 2).

# 6. Odoo's own totals (#4199)

`sh docs/engine-probes/app-read/odoo/run.sh` (about a minute) runs `sales.py` over the server the Odoo card runs,
`mcp-server-odoo==0.9.0`, and a throwaway Odoo 19 (`Odoo Server 19.0-20261215` on 2026-12-23) with 250 confirmed orders in
one week. What it settled:

- **`aggregate_records` counts and adds inside Odoo**, one row a currency: 253 orders and their sum in one answer, where
  `search_records` gives at most 100 rows. `currency_id` comes as `[id, "EGP"]`, the sum as a binary fraction.
- **A lost lead is archived**, and Odoo leaves archived records out unless asked: 110 of 130 without
  `context: {"active_test": false}`.
- **A date on a related record needs `any`.** Two dotted conditions may each hold on another payment, so the date and the
  filter's own conditions go into one `any`, and the orders with an earlier match are left out with `not any`: an order
  paid in two parts, one in each period, is one sale in the first. `any` needs Odoo 17.
- **`get_fields` says whether a field is a date or a time**, which decides how a day is asked: a time is in UTC, so it is
  asked from the Company's own midnight.
- **A refusal and an Odoo that is not there read differently.** The tool's own answer starts `Error executing tool
  aggregate_records:` and gives Odoo's reason (`Invalid field 'sale.order.wrong' in request`); with Odoo stopped it is
  `Cannot connect to Odoo server (next attempt in 1s)`.
- **It groups by day in the time zone `context` names** (#4201): `date_order:day` with `{"tz": "Africa/Cairo"}` gives each
  day's start in UTC, a second before midnight falling in the day before. A zone Odoo does not know is no error, it cuts at
  UTC's midnight, so the starts are checked. Before 19 (tried on 17) the start is in `__range`, beside a name in the
  user's language, and every group repeats the whole filter. A group with no `source_id` comes as `false`.
- **`groupby: ["campaign_id", "currency_id"]` gives one flat row a campaign and currency** (#4200): the campaign as `[id, name]`,
  or `false` for none. The name is the campaign's `title`; its `name` is Odoo's own and unlike any other (`Summer [2]`), so two
  campaigns shown by one name come as two rows. Grouping `utm.campaign` by `title`, with archived ones asked for, lists the
  names Odoo knows.
- An unknown state in a filter (`["state", "=", "sold"]`) is no error: Odoo finds nothing. The count shown when a rule is
  saved is what tells it.

# 7. Meta's campaigns and ads (#4200)

Read live by Hermes on 2026-12-23, on the issue, on two real accounts:

- `level: "campaign"` and `level: "ad"` answer in the account's shape, a row that spent nothing with no `amount_spent`.
- `filtering` by `campaign.id` with `IN` gives the ads of those campaigns, though the App's own field list does not name it.
- **An archived campaign or ad is left out unless its status is asked for**, whatever it spent, and nothing in the answer says
  so. Each list is therefore read twice, the second time with `effective_status IN ["ARCHIVED", "DELETED"]`. No deleted row was
  seen, so what an account or a campaign spent beyond the rows the App lists is shown as "Spend not listed by Meta Ads".

# 8. Google Analytics' visits (#5160)

Read on 2026-12-25 from `analytics-mcp==1.1.0`'s own code, its two tools run over made-up Google answers, and from Google's
documentation. No live property was read here.

- **An answer is one text of JSON**, with no structured content, and `get_account_summaries` gives a JSON list, not an object.
- `run_report` takes the fields in snake case (`start_date`, `dimension_filter`), gives each count as a text, the rows there are
  as `row_count`, and the property's time zone in `metadata.time_zone`, so no other tool is asked for it.
- `sessionCampaignId` is ["the marketing campaign ID for a session"](https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema),
  Google Ads', manual and others'. A link gives it as [`utm_id`](https://support.google.com/analytics/answer/10917952). A session with none
  reads `(not set)`.
- **`sessions` over one event's name is taken as the sessions that hold it.** Google
  [counts sessions by estimating the unique session ids](https://support.google.com/analytics/answer/9191807), and every event carries
  its session's; no page of its documentation says it of a filtered report in so many words.
- `metadata` says when a report [is not all there](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/ResponseMetaData):
  `data_loss_from_other_row`, `subject_to_thresholding` and `data_truncation_reasons`. Any of them makes the reading unread, though the
  second may be said of a report that lacks nothing.
