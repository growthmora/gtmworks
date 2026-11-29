# Connect Meta Page

The company's [Facebook Page](https://www.facebook.com) holds its posts, comments and insights. gtmworks does not ship the
server: you connect the community [facebook-mcp](https://github.com/IvanBBaev/facebook-mcp) from the apps sheet. Its card
is the "A command in the work sandbox" card, already filled in, with a Page token that may only read.

This guide is written for **@ivanbaev/facebook-mcp 0.8.0** (MIT, Node ≥ 22), and the card runs exactly that version
(`@ivanbaev/facebook-mcp@0.8.0`). The by-hand check named on the pull request, on the install after the release, is what
confirms it against a live Page; it has not been run against one here.

## 1. Open a shell in the Company's work sandbox

On the server, as the user who runs gtmworks, find the Company's sandbox and open a shell in it as its work user:

```sh
docker ps --filter name=gtmworks-sandbox- --format '{{.Names}}'
docker exec -it --user pn gtmworks-sandbox-<name> sh
```

Every command after this runs in that shell.

## 2. Nothing to install

The sandbox image has Node, and Node's `npx` is what the card runs; nothing goes in the work user's home. Check it is there:

```sh
npx --version
```

The first Test downloads the pinned package from npm.

## 3. Make the read-only key

The server reads with a **Page access token that has read permissions only**:

1. In [Meta for Developers](https://developers.facebook.com/apps), use the app that owns the Page (type **Business**).
2. Grant only `pages_show_list`, `pages_read_engagement`, `pages_read_user_content` and `read_insights`. Add no
   `pages_manage_*` permission and nothing that publishes, comments, messages or changes the Page.
3. Get a Page access token for those permissions (in **Tools › Graph API Explorer**, choose the app and the Page, add the
   four permissions and ask for a Page token), then exchange it for the Page's long-lived token with
   `GET /<PAGE_ID>?fields=access_token`. A Business **System user** token for the Page with the same four permissions
   works too.

`FB_PAGE_ID` is the Page's id, from the Page's **About** page or from `GET /me/accounts`. `FB_PACKAGES_READONLY=all` in the
card's arguments keeps every write tool unregistered, so the Agent cannot post, comment or message even if the token could.

## 4. Connect it

In gtmworks, open Apps, pick **Meta Page**. The card is filled in:

| Field | Value |
| --- | --- |
| Name | `meta-page` |
| How it connects | A command in the work sandbox |
| Command | `env` |
| Arguments | `FB_TOOL_PACKAGES=reader,insights,moderation`, `FB_PACKAGES_READONLY=all`, `npx`, `--yes`, `@ivanbaev/facebook-mcp@0.8.0`, one per line |
| Keys | `FB_PAGE_TOKEN`, `FB_PAGE_ID` |

Paste the Page token beside `FB_PAGE_TOKEN` and the Page's id beside `FB_PAGE_ID`. Pick the Agents who get it and press
**Test**: it lists the server's tools (the reads of posts, comments and insights; no write tool). Press **Add**. Keys stay
in the Engine (ADR 0038, spec #1019). If Test lists nothing, the token lacks one of the four permissions or belongs to
another Page.
