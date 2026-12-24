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
**Add**. Keys stay in the Engine (ADR 0061, spec #1019). If Test lists nothing, `uvx` is not where the card says (step 2),
`ODOO_URL` is not the company's address, or Odoo refused the key.

The server builds its own HTTPS connection to Odoo, and the sandbox image makes that connection go through the Company's
exit: it tunnels Python's own `http.client` HTTPS connections through `HTTPS_PROXY` (the `sitecustomize` the image ships),
so the card names no proxy anywhere.

## 5. See leads and sales on Numbers

**Numbers** shows the Company's leads, sales and revenue from Odoo for the last 7 or 30 whole days, today left out, and for
as many days before. With the Meta Ads app connected too ([connect-meta-ads.md](connect-meta-ads.md)), it also shows what
one sale and one lead cost, when the spend and the orders are in one currency. Odoo does the counting and the adding, so
no order is missed however many there are. Days are the Company's main Agent's own, from the time zone in its
settings: a new Company starts with the one of the browser that made it, and while none is set the days are those of the
browser the page is read in. An ad account counts its spend by days in its own. Revenue is the orders' totals, tax
included. The user of step 3 needs read access to **CRM** for the leads; with no CRM app in Odoo the
leads say **Could not be read** and the sales still show.

A Company starts with every confirmed order, on its order date, and every lead, a lost one included, on the day it came
in. An Administrator changes that with **What counts as a sale** or **What counts as a lead**: an Odoo filter, and the
field whose date an order counts on. Odoo counts by the rule before it is saved, so a rule it refuses is not saved and its
reason is shown, and a rule it takes shows at once how many sales and leads it gives for the last 30 days.

### Leads and sales by campaign

**Campaigns** on the same page joins the two apps by the campaign's name, letter for letter: the name on Odoo's lead or order
(its **Campaign** field) and the campaign's name in Meta Ads. Forms and links carry it there as `utm_campaign`, so set that to
the campaign's name. A name only one app has keeps its own row, which says **Not in Odoo** or **Not in Meta Ads**, and leads and sales with no
campaign, such as referrals and returning customers, are in **No campaign in Odoo**. Odoo does not know which ad brought a sale, so
sales stop at the campaign.

### Filters to copy

A filter is written as Odoo writes it (in Odoo's developer mode, the **Code editor** line of a custom filter). A dotted
name reaches a related record. Several conditions side by side all have to hold. These run as they are on Odoo 19:

| What counts | Filter | Date field |
| --- | --- | --- |
| Orders invoiced and paid in full, on the day of their first payment | `[["invoice_status", "=", "invoiced"], ["invoice_ids.move_type", "=", "out_invoice"], ["invoice_ids.payment_state", "in", ["paid", "in_payment"]], ["invoice_ids", "not any", [["state", "=", "posted"], ["payment_state", "not in", ["paid", "in_payment"]]]]]` | `invoice_ids.matched_payment_ids.date` |
| Confirmed orders of one legal company | `[["state", "=", "sale"], ["company_id.name", "=", "My Company"]]` | `date_order` |
| Leads of one legal company | `[["company_id.name", "=", "My Company"]]` | |
| Leads that are not archived or lost | `[["active", "=", true]]` | |

When the date is on a record an order may have several of, such as its payments, the filter's conditions on that record
and the date hold on the same one, and the order counts once, on the first such date. That needs Odoo 17 or later, and each `|` in the filter to be about
that record alone or not about it at all.

The page only reads: it calls the server's `aggregate_records` and `get_fields` and nothing else. When two Agents have
their own Odoo sign-ins, the figures come through the one the rule was saved with.
