# Connect Odoo

[Odoo](https://www.odoo.com) keeps a company's sales, invoices and contacts. gtmworks does not ship its server: you make
a key in Odoo and connect [mcp-server-odoo](https://github.com/ivnvxd/mcp-server-odoo) from the apps sheet, and it runs
in your Company's work sandbox, where there is nothing to set up. Its card is the "A command in the work sandbox" card,
already filled in, talking to Odoo 19 through its JSON-2 API in the server's read-only YOLO mode, which needs no module
in Odoo.

This guide is written for **mcp-server-odoo 0.9.0**, and the card runs exactly that version (`mcp-server-odoo==0.9.0`).
The by-hand check named on the pull request was run on 2026-12-09 against a live Odoo 19 server: the card's own command,
in a work sandbox built from the sandbox image, read one `res.partner` record over HTTPS through an HTTP CONNECT proxy at
the sandbox's `exit:3128`. The company's own server is the same check once the release is on the install.

## 1. Make the read-only key

The server reads with an Odoo API key, made for a user that may only read. In Odoo 19:

1. Open **Settings › Users & Companies › Users** and make a dedicated internal user for gtmworks (for example
   `Analyst MCP`). Give it read access to what the Analyst reads: Sales, Invoicing and Contacts. Add no Administrator, no
   Settings and no group that writes.
2. Sign in as that user, open **Preferences › Account Security › New API Key**, name the key `gtmworks`, and copy it once;
   Odoo does not show it again.

`ODOO_YOLO=read` in the card's arguments also keeps the server from writing, even if the user it signs in as could.

Change `ODOO_URL` in the arguments to the company's own address. If the Odoo server holds more than one database, add
`ODOO_DB=<database>` as another argument before the `/usr/local/bin/uvx` line. Leave `UV_PYTHON_PREFERENCE=only-system` as it is: it keeps the server on
the sandbox's own Python, the one that can reach Odoo, whatever Python an Agent's work downloads there later.

## 2. Connect it

In gtmworks, open Apps, pick **Odoo**. The card is filled in:

| Field | Value |
| --- | --- |
| Name | `odoo` |
| How it connects | A command in the work sandbox |
| Command | `env` |
| Arguments | `ODOO_URL=https://your-company.odoo.com`, `ODOO_YOLO=read`, `ODOO_RPC_TRANSPORT=json2`, `UV_PYTHON_PREFERENCE=only-system`, `/usr/local/bin/uvx`, `mcp-server-odoo==0.9.0`, one per line |
| Keys | `ODOO_API_KEY` |

Paste the API key beside `ODOO_API_KEY`. Pick the Agents who get it and press **Test**: it lists the server's tools.
Test also reads once from Odoo, and says so with the server's own reason when the server runs but cannot reach Odoo. Press
**Add**. Keys stay in the Engine (ADR 0061, spec #1019). The first Test downloads `mcp-server-odoo 0.9.0` with the
sandbox's own `uvx`, so it answers more slowly once. If Test lists nothing, `ODOO_URL` is not the company's address, or
Odoo refused the key.

An Odoo added before this card started the sandbox's own `uvx` starts `/home/pn/.local/bin/uvx`, and goes on working
while that file is there. A backup does not hold it: if the App stops answering after a restore, remove it and add it
again.

An Odoo added before the card had `UV_PYTHON_PREFERENCE=only-system` stops reading once an Agent's work downloads a Python
in the sandbox: it still lists its tools, and Numbers says **Could not be read**. Remove it and add it again.

The server builds its own HTTPS connection to Odoo, and the sandbox image makes that connection go through the Company's
exit: it tunnels Python's own `http.client` HTTPS connections through `HTTPS_PROXY` (the `sitecustomize` the image ships),
so the card names no proxy anywhere.

## 3. See leads and sales on Numbers

**Numbers** shows the Company's leads, sales and revenue from Odoo for the last 7 or 30 whole days, today left out, and for
as many days before. With the Meta Ads app connected too ([connect-meta-ads.md](connect-meta-ads.md)), it also shows what
one sale and one lead cost, when the spend and the orders are in one currency. Odoo does the counting and the adding, so
no order is missed however many there are. Days are the Company's main Agent's own, from the time zone in its
settings: a new Company starts with the one of the browser that made it, and while none is set the days are those of the
browser the page is read in. An ad account counts its spend by days in its own. Revenue is the orders' totals, tax
included. The user of step 1 needs read access to **CRM** for the leads; with no CRM app in Odoo the
leads say **Could not be read** and the sales still show.

A Company starts with every confirmed order, on its order date, and every lead, a lost one included, on the day it came
in. An Administrator changes that with **What counts as a sale** or **What counts as a lead**: an Odoo filter, and the
field whose date an order counts on. Odoo counts by the rule before it is saved, so a rule it refuses is not saved and its
reason is shown, and a rule it takes shows at once how many sales and leads it gives for the last 30 days.

### A figure of your own, and a Target

What the tiles do not count, an Agent can: ask it in a chat for the number you want, such as the invoices paid this week. It
proposes a **Saved figure**, a question to Odoo that gtmworks asks again by itself, the main Agent checks it, and an Administrator
switches it on under **Saved figures** on **Numbers**, from its sentence, its last eight weeks or months and the check. It works
with every App an Agent has that reads, Odoo or another. An Administrator sets a **Target** on it, or on a tile, for each week or
each month; the verdict is given when the week or the month closes.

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
