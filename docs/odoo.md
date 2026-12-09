# Connect Odoo

[Odoo](https://www.odoo.com) keeps a company's sales, invoices and contacts. gtmworks does not ship its server: you put
[mcp-server-odoo](https://github.com/ivnvxd/mcp-server-odoo) in your Company's work sandbox and connect it from the apps
sheet. Its card is the "A command in the work sandbox" card, already filled in, talking to Odoo 19 through its JSON-2 API
in the server's read-only YOLO mode, which needs no module in Odoo.

This guide is written for **mcp-server-odoo 0.9.0**, and the card runs exactly that version (`mcp-server-odoo==0.9.0`).
The by-hand check named on the pull request was run on 2026-12-09 against a live Odoo 19 server: the card's own command,
in a work sandbox built from the sandbox image, read one `res.partner` record over HTTPS through an HTTP CONNECT proxy at
the sandbox's `exit:3128`. The company's own server is the same check once the release is on the install.

## 1. Open a shell in the Company's work sandbox

On the server, as the user who runs gtmworks, find the Company's sandbox and open a shell in it as its work user:

```sh
docker ps --filter name=gtmworks-sandbox- --format '{{.Names}}'
docker exec -it --user pn gtmworks-sandbox-<name> sh
```

Every command after this runs in that shell.

## 2. Put uv in the sandbox's home

The card runs `/home/pn/.local/bin/uvx`. If the sandbox image does not have it, put **uv 0.13.10**, which carries `uvx`, in
the work user's home. The home is on the Company work disk and kept across a sandbox restart and an update, out of the
Library; it is not in a backup, so after restoring one run this step again.

The sandbox has no curl guarantee, so fetch the release with Node and extract the two programs. The sandbox runs on amd64
or arm64; the commands pick the release with `uname -m`:

```sh
mkdir -p /home/pn/.local/bin
case "$(uname -m)" in
  x86_64) uv_name=uv-x86_64-unknown-linux-gnu ;;
  aarch64) uv_name=uv-aarch64-unknown-linux-gnu ;;
  *) echo "unsupported machine $(uname -m): the sandbox runs on amd64 or arm64" >&2; exit 1 ;;
esac
node -e 'fetch(process.argv[1]).then(r=>{if(!r.ok)throw new Error(r.status);return r.arrayBuffer()}).then(b=>require("fs").writeFileSync("/tmp/uv.tar.gz",Buffer.from(b)))' "https://github.com/astral-sh/uv/releases/download/0.13.10/$uv_name.tar.gz"
tar -xzf /tmp/uv.tar.gz -C /tmp
cp "/tmp/$uv_name/uv" "/tmp/$uv_name/uvx" /home/pn/.local/bin/
rm -rf /tmp/uv.tar.gz "/tmp/$uv_name"
/home/pn/.local/bin/uvx --version
```

It prints `uvx 0.13.10`. The first Test downloads `mcp-server-odoo 0.9.0` into the same home, so it needs the Company's
work disk and answers more slowly once.

## 3. Make the read-only key

The server reads with an Odoo API key, made for a user that may only read. In Odoo 19:

1. Open **Settings › Users & Companies › Users** and make a dedicated internal user for gtmworks (for example
   `Analyst MCP`). Give it read access to what the Analyst reads: Sales, Invoicing and Contacts. Add no Administrator, no
   Settings and no group that writes.
2. Sign in as that user, open **Preferences › Account Security › New API Key**, name the key `gtmworks`, and copy it once;
   Odoo does not show it again.

`ODOO_YOLO=read` in the card's arguments also keeps the server from writing, even if the user it signs in as could.

Change `ODOO_URL` in the arguments to the company's own address. If the Odoo server holds more than one database, add
`ODOO_DB=<database>` as another argument before the `/home/pn/.local/bin/uvx` line.

## 4. Connect it

In gtmworks, open Apps, pick **Odoo**. The card is filled in:

| Field | Value |
| --- | --- |
| Name | `odoo` |
| How it connects | A command in the work sandbox |
| Command | `env` |
| Arguments | `ODOO_URL=https://your-company.odoo.com`, `ODOO_YOLO=read`, `ODOO_RPC_TRANSPORT=json2`, `/home/pn/.local/bin/uvx`, `mcp-server-odoo==0.9.0`, one per line |
| Keys | `ODOO_API_KEY` |

Paste the API key beside `ODOO_API_KEY`. Pick the Agents who get it and press **Test**: it lists the server's tools. Press
**Add**. Keys stay in the Engine (ADR 0038, spec #1019). If Test lists nothing, `uvx` is not where the card says (step 2),
`ODOO_URL` is not the company's address, or Odoo refused the key.

The server builds its own HTTPS connection to Odoo, and the sandbox image makes that connection go through the Company's
exit: it tunnels Python's own `http.client` HTTPS connections through `HTTPS_PROXY` (the `sitecustomize` the image ships),
so the card names no proxy anywhere.
