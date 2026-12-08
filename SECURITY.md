# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Use GitHub's private reporting: go to the **Security** tab of this repository and choose
**Report a vulnerability**. Include what you found, how to reproduce it, and which version you tested.

You can expect a first reply within 3 working days. We will tell you when it is fixed and, if you want,
credit you in the release notes.

## Supported versions

Only the latest stable release gets security fixes. Update with `gtmworks update`; an install that follows
`main` moves to the latest stable release with `gtmworks update --channel stable`.

## Scope

gtmworks, its install scripts and the images it ships. Problems in Hermes itself should go to the Hermes
project, and we will help route them if you are unsure. See `docs/threat-model.md` for what the project
defends against.
