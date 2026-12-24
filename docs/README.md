# Documentation

Start with the [README](../README.md) for what gtmworks is, and the [install guide](install.md) for installing, updating, backing up and restoring it. The product's words are in [GLOSSARY.md](../GLOSSARY.md) and who it is for is in [PRODUCT.md](../PRODUCT.md).

## Install

- [`install.md`](install.md): the full guide to installing gtmworks, running one or many Companies on it, updating, backing up and restoring it, and how its releases are made.

## Pictures

- [`images/`](images/): screenshots and the short animation of the demo team in the real app, made again with `npm run docs:screenshots`.

## Decisions

- [`adr/`](adr/): the Architecture Decision Records, one numbered record per decision.

## Agents' working rules

- [`agents/`](agents/): the rules agents work by here: checks, cloud verify, code review, domain notes, the issue tracker, pull requests, vendored skills and triage labels.
- [`archive/`](archive/): superseded agent notes kept for reference.
- [`conversation-code.md`](conversation-code.md): where each part of the Conversation's code lives.

## The Engine and database

- [`engine-probes/`](engine-probes/): probe scripts and records of what the pinned Engine and its plugin answer.
- [`database-functions.md`](database-functions.md): the generated list of database functions that stay or leave with switched-off tables.
- [`database-functions/`](database-functions/): one page per switched-off table group.
- [`database-privileges.md`](database-privileges.md): the default database privileges local migrations start with.
- [`register.md`](register.md): the generated register of database tables and worker loops.
- [`threat-model.md`](threat-model.md): what a security reviewer protects and where.

## Connections and the Plan board

- [`connect-meta-ads.md`](connect-meta-ads.md): how the install owner makes a Meta app and connects Meta Ads.
- [`connect-github.md`](connect-github.md): making the token an Agent works with GitHub by, and how it reports a fault of gtmworks.
- [`google-analytics.md`](google-analytics.md): connecting Google Analytics through a command MCP server.
- [`meta-page.md`](meta-page.md): connecting a Facebook Page through a command MCP server.
- [`odoo.md`](odoo.md): connecting Odoo through a command MCP server.
- [`open-design.md`](open-design.md): installing and connecting Open Design in a work sandbox.
- [`plan-board-automation.md`](plan-board-automation.md): the Plan board's Automation rules, buttons, schedules and reports.
- [`plan-board-email.md`](plan-board-email.md): the Plan board's email sending and receiving.
- [`plan-board-map.md`](plan-board-map.md): the Plan board's Map and where it gets its places.
- [`plan-board-photo-library.md`](plan-board-photo-library.md): the Plan board's photo library and its Unsplash key.

## Measurements and operations

- [`measurements/`](measurements/): measurement runs and their acceptance notes.
- [`merge-queue-drill.md`](merge-queue-drill.md): the record of the merge queue drill on `main`.
- [`outside-assistant-metric.md`](outside-assistant-metric.md): how the Outside assistant's weekly act count is read.
- [`production-logs.md`](production-logs.md): reading redacted production logs and Sentry events.
- [`team-chat-day0.md`](team-chat-day0.md): the day-0 reading of the Team chat metric.

## API

- [`api/`](api/): the HTTP API's OpenAPI document and its README.

## Testing

- [`testing.md`](testing.md): how tests are structured, what runs when and how to write a test's row.
- [`testing/`](testing/): flaky-test rows, one file per issue.
