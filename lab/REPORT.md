# What a stranger, a page or a person with little standing can reach

A security review of gtmworks on a local copy with its demo data, begun on 24 December 2026. It starts where `lab/access-bugs-report` stopped. This is its first version and it is being kept current.

A fault is written here only as what is now checked. Update an install to have the checks.

## Fixed

| What is now checked | State |
|---|---|
| The answers of Auth, REST and Storage, which the gateway serves at gtmworks's own address, carry the same headers as the app's own files | #4859, open |

## Checked so far

- **Server actions:** all of them read; being called one by one as each Role.

## Private reports

None sent yet.
