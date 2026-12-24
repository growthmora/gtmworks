# Connect GitHub

An Agent works with GitHub through [GitHub's own MCP server](https://github.com/github/github-mcp-server), with a token of
yours. It can do what the token allows and nothing more. The Agent may ask for it in a chat, in a box you press there; the same
App is on the Apps screen.

## Make the token

1. Open [a new fine-grained token](https://github.com/settings/personal-access-tokens/new?name=gtmworks&expires_in=90&contents=read&issues=write),
   already filled in: named gtmworks, 90 days, code to read and issues to write.
2. Under **Resource owner**, choose the account or the organization the repositories belong to. An organization may have to
   approve the token before it works.
3. Under **Repository access**, choose **Only select repositories** and pick them.
4. Add a permission only for what you want done: **Pull requests** to open them, **Contents** set to write to change code.
5. Press **Generate token**, copy it and paste it into the box. It goes to this gtmworks and the Agent's own settings, never into
   the chat.

When the token ends, the Agent says GitHub needs connecting again: make a new one the same way.

## Reporting a fault of gtmworks

Tell an Agent that something in gtmworks is broken, and it opens an issue on gtmworks's repository, which is public. gtmworks
checks what it wrote first, and refuses names, contact details, keys and your address. It can do so only if your account may
write there; otherwise the Agent gives you the new-issue page already filled in.

## Why not a GitHub sign-in?

The Engine cannot finish GitHub's sign-in yet ([what was measured](engine-probes/app-box.md)).
